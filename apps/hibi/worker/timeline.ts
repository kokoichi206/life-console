import { hibiSourceSchema } from "@life-console/contracts";
import { safeTry } from "@life-console/core";
import { and, eq, gte, lt } from "drizzle-orm";

import { canSee, localDay, visibleFields, type View, type Personal } from "../shared";

import type { RequestContext, User } from "./environment";
import { members, follows, records, hearts } from "./schema";

const period = (to: string) => {
  const end = Date.parse(to + "T00:00:00+09:00") + 86400000;
  const start = new Date(end - 31 * 86400000).toISOString();
  return { start, end: new Date(end).toISOString(), from: localDay(start), to };
};
const sourceRecords = async (c: RequestContext, owner: Pick<User, "id" | "joined">, from: string, to: string) => {
  const response = await c.env.HEALTH!.fetch("https://health/records?" + new URLSearchParams({ from, to }).toString());
  if (!response.ok) throw new Error("Life Console の読み取りに失敗しました。");
  const raw = hibiSourceSchema.parse(await response.json());
  return {
    baseline: raw.baseline,
    rows: raw.records.map((r) => ({
      ...r,
      author: owner.id,
      title: r.kind === "meal" ? "食事の記録" : "体重の記録",
      revision: r.recorded,
      archived: r.privateOnly || Date.parse(r.recorded) < owner.joined || Date.parse(r.date) < owner.joined,
    })),
  };
};
export const loadView = async (c: RequestContext, to: string, preview?: string) => {
  const db = c.var.db,
    actor = c.var.user;
  const range = period(to);
  const [people, edges, entries, reactions] = await db.batch([
    db.select({ id: members.id, sub: members.sub, name: members.name, bio: members.bio, joined: members.joined, policy: members.policy }).from(members).where(eq(members.status, "approved")),
    db.select().from(follows),
    db
      .select()
      .from(records)
      .where(and(gte(records.date, range.start), lt(records.date, range.end))),
    db.select().from(hearts),
  ]);
  const active = new Map(people.map((p) => [p.id, p]));
  const reader = preview ?? actor.id;
  if (!active.has(reader) || !active.has(actor.id) || preview === actor.id) return null;
  const followsUser = (a: string, b: string) => edges.some((e) => e.user === a && e.target === b);
  const allowed = (m: Pick<User, "id" | "policy">) => m.id === reader || canSee(m.policy, followsUser(m.id, reader), followsUser(reader, m.id));
  const view: View = {
    feed: [],
    profiles: [],
    own: [],
    sourceFailed: false,
    baseline: actor.baseline,
    members: people.map((m) => ({
      id: m.id,
      name: m.name,
      bio: m.bio,
      following: followsUser(actor.id, m.id),
      follower: followsUser(m.id, actor.id),
    })),
  };
  const owner = people.find((m) => m.sub === c.env.OWNER_SUB);
  const assets = new Map<string, { source: boolean; keys: string[] }>();
  const include = (
    r: Pick<
      Personal,
      | "id"
      | "author"
      | "kind"
      | "title"
      | "date"
      | "memo"
      | "manual"
      | "estimate"
      | "kg"
      | "bodyFat"
      | "revision"
      | "archived"
      | "photos"
    >,
  ) => {
    const m = active.get(r.author);
    if (!m || (preview && m.id !== actor.id) || !allowed(m)) return;
    const mine = m.id === reader;
    const policy = m.policy;
    const publicEntry = !r.archived && policy[r.kind] && (policy.profile || policy.feed);
    if (!mine && !publicEntry) return;
    const likes = reactions.filter((l) => l.entry === r.id && active.has(l.user));
    const item: Personal = {
      id: r.id,
      kind: r.kind,
      author: m.id,
      title: r.title,
      date: r.date,
      kg: r.kg,
      bodyFat: r.bodyFat,
      memo: r.memo,
      photos: r.photos.map((_, i) => `/api/photos/${encodeURIComponent(r.id)}/${i}?to=${to}`),
      calories: r.manual ?? r.estimate?.calories ?? null,
      hearts: likes.length,
      liked: likes.some((l) => l.user === reader),
      manual: r.manual,
      estimate: r.estimate,
      revision: r.revision,
      archived: r.archived,
    };
    if (mine) view.own.push(item);
    if (mine || policy.photo) assets.set(r.id, { source: m.id === owner?.id, keys: r.photos });
    if (!publicEntry) return;
    const visible = visibleFields(item, policy);
    if (policy.feed) view.feed.push(visible);
    if (policy.profile) view.profiles.push(visible);
  };
  for (const r of entries) include({ ...r, archived: false, photos: r.photo ? [r.photo] : [] });
  if (
    owner
    && (!preview || owner.id === actor.id)
    && allowed(owner)
    && (reader === owner.id || owner.policy.feed || owner.policy.profile)
  ) {
    const result = await safeTry(() => sourceRecords(c, owner, range.from, to));
    if (result.ok) {
      if (reader === owner.id) view.baseline = result.value.baseline;
      for (const r of result.value.rows) include(r);
    } else view.sourceFailed = true;
  }
  for (const list of [view.own, view.feed, view.profiles])
    list.sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id));
  return { view, assets };
};
export const readPhoto = async (c: RequestContext, to: string, id: string, index: number) => {
  const snapshot = await loadView(c, to);
  const asset = snapshot?.assets.get(id);
  const key = asset?.keys[index];
  if (!key || !asset) return c.notFound();
  if (asset.source) {
    const response = await c.env.HEALTH!.fetch("https://health" + key);
    if (!response.ok) return new Response(null, { status: response.status });
    return new Response(response.body, {
      headers: { "Content-Type": response.headers.get("Content-Type")!, "Cache-Control": "private, no-store" },
    });
  }
  const photo = await c.env.PHOTOS.get(key);
  if (!photo) return c.notFound();
  return new Response(photo.body, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" } });
};
