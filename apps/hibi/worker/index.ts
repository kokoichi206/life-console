import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

import { localDay, policySchema, privatePolicy, profileSchema } from "../shared";

import { getAuth, googleCallback, listApplicants, login, logout, resolveUser, startOAuth } from "./access";
import { database, localAccess, settings, type Platform } from "./environment";
import { saveEntry } from "./meals";
import { approvals, follows, hearts, members, records, sessions, strava } from "./schema";
import { activities, stravaCallback } from "./strava";
import { loadView, readPhoto } from "./timeline";

const app = new Hono<Platform>();
app.onError((error, c) => {
  if (error instanceof SyntaxError || error instanceof z.ZodError)
    return c.json({ error: "入力または接続先の応答を確認してください。" }, 400);
  return c.json({ error: "処理に失敗しました。時間をおいて再度お試しください。" }, 500);
});
app.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Content-Type-Options", "nosniff");
  const url = new URL(c.req.url);
  if (c.req.method !== "GET" && c.req.header("Origin") !== url.origin)
    return c.json({ error: "送信元が異なります。" }, 403);
  const env = settings.parse(c.env);
  const local = localAccess(c.env, url);
  if (env.APP_ENV === "local" && !local) return c.notFound();
  c.set("local", local);
  c.set("db", database(c.env.DB));
  return next();
});
app.use("*", bodyLimit({ maxSize: 3000000, onError: (c) => c.json({ error: "画像が大きすぎます。" }, 413) }));
app.get("/api/session", async (c) => c.json(await getAuth(c)));
app.post("/api/local", async (c) => {
  if (!c.var.local) return c.notFound();
  const identity = z.enum(["owner", "aoi", "yuu", "natsu"]).parse((await c.req.formData()).get("id"));
  return login(c, "local:" + identity, identity + "@example.invalid", "はる");
});
app.get("/api/google", (c) => startOAuth(c, "google"));
app.get("/api/google/callback", googleCallback);
app.post("/api/logout", logout);
app.use("/api/*", async (c, next) => {
  const user = await resolveUser(c);
  if (!user) return c.json({ error: "ログインしてください。" }, 401);
  c.set("user", user);
  if (user.status !== "approved" && c.req.path !== "/api/apply")
    return c.json({ error: "管理者の承認が必要です。" }, 403);
  return next();
});
app.post("/api/apply", async (c) => {
  const profile = profileSchema.parse(await c.req.json());
  const result = await c.var.db
    .update(members)
    .set({ ...profile, status: "pending" })
    .where(and(eq(members.id, c.var.user.id), eq(members.status, "new")))
    .run();
  return result.meta.changes ? c.json({ ok: true }) : c.json({ error: "申請済みです。" }, 409);
});
app.use("/api/admin/*", async (c, next) => {
  if (c.var.user.sub !== c.env.ADMIN_SUB) return c.notFound();
  return next();
});
app.get("/api/admin/members", async (c) => c.json(await listApplicants(c)));
app.post("/api/admin/members/:id", async (c) => {
  const { db, user } = c.var,
    target = c.req.param("id");
  const { status } = z.object({ status: z.enum(["approved", "denied", "paused"]) }).parse(await c.req.json());
  const condition = and(
    eq(members.id, target),
    ne(members.id, user.id),
    status === "approved"
      ? inArray(members.status, ["pending", "denied", "paused"])
      : eq(members.status, status === "paused" ? "approved" : "pending"),
  );
  const [, updated] = await db.batch([
    db.insert(approvals).select(
      db
        .select({
          id: sql<number>`null`.as("id"),
          admin: sql<string>`${user.id}`.as("admin"),
          target: members.id,
          at: sql<number>`${Date.now()}`.as("at"),
          before: members.status,
          after: sql<string>`${status}`.as("after"),
        })
        .from(members)
        .where(condition),
    ),
    db
      .update(members)
      .set({ status, ...(status === "paused" ? { policy: privatePolicy } : {}) })
      .where(condition),
    db
      .delete(sessions)
      .where(
        and(
          eq(sessions.user, target),
          inArray(sessions.user, db.select({ id: members.id }).from(members).where(eq(members.status, "paused"))),
        ),
      ),
  ]);
  return updated.meta.changes ? c.json({ ok: true }) : c.json({ error: "会員の状態を確認してください。" }, 409);
});
app.post("/api/profile", async (c) => {
  await c.var.db
    .update(members)
    .set(profileSchema.parse(await c.req.json()))
    .where(eq(members.id, c.var.user.id));
  return c.json({ ok: true });
});
app.post("/api/policy", async (c) => {
  const policy = policySchema.parse(await c.req.json());
  await c.var.db
    .update(members)
    .set({ policy })
    .where(and(eq(members.id, c.var.user.id), eq(members.status, "approved")));
  return c.json({ ok: true });
});
app.post("/api/nutrition", async (c) => {
  if (c.var.user.sub === c.env.OWNER_SUB) return c.notFound();
  const config = z
    .strictObject({ auto: z.boolean(), baseline: z.number().int().positive().max(10000).nullable() })
    .parse(await c.req.json());
  await c.var.db.update(members).set(config.auto ? config : { ...config, consent: false }).where(eq(members.id, c.var.user.id));
  return c.json({ ok: true });
});
app.post("/api/follow/:id", async (c) => {
  const target = c.req.param("id"),
    {
      db,
      user: { id: user },
    } = c.var;
  if (
    target === user
    || !(await db
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.id, target), eq(members.status, "approved")))
      .get())
  )
    return c.notFound();
  const { enabled } = z.object({ enabled: z.boolean() }).parse(await c.req.json());
  if (enabled) await db.insert(follows).values({ user, target }).onConflictDoNothing();
  else await db.delete(follows).where(and(eq(follows.user, user), eq(follows.target, target)));
  return c.json({ ok: true });
});
const day = (value?: string) => z.iso.date().parse(value ?? localDay(new Date().toISOString()));
app.get("/api/view", async (c) => {
  const snapshot = await loadView(c, day(c.req.query("to")), c.req.query("preview"));
  return snapshot ? c.json(snapshot.view) : c.notFound();
});
app.get("/api/photos/:id/:index", (c) =>
  readPhoto(
    c,
    day(c.req.query("to")),
    c.req.param("id"),
    z.coerce.number().int().nonnegative().parse(c.req.param("index")),
  ),
);
app.post("/api/heart/:id", async (c) => {
  const entry = c.req.param("id"),
    user = c.var.user.id;
  const { enabled, to } = z.object({ enabled: z.boolean(), to: z.iso.date() }).parse(await c.req.json());
  const snapshot = await loadView(c, to);
  if (!snapshot?.view.feed.some((r) => r.id === entry)) return c.notFound();
  if (enabled) await c.var.db.insert(hearts).values({ entry, user }).onConflictDoNothing();
  else await c.var.db.delete(hearts).where(and(eq(hearts.user, user), eq(hearts.entry, entry)));
  return c.json({ ok: true });
});
app.post("/api/entries", (c) => saveEntry(c));
app.post("/api/entries/:id", (c) => saveEntry(c, c.req.param("id")));
app.delete("/api/entries/:id", async (c) => {
  const { user, db } = c.var;
  if (user.sub === c.env.OWNER_SUB) return c.notFound();
  const id = c.req.param("id");
  const row = await db
    .delete(records)
    .where(and(eq(records.id, id), eq(records.author, user.id), eq(records.revision, c.req.header("If-Match") ?? "")))
    .returning()
    .get();
  if (!row) return c.notFound();
  if (row.photo) await c.env.PHOTOS.delete(row.photo);
  await db.delete(hearts).where(eq(hearts.entry, id));
  return c.json({ ok: true });
});
app.get("/api/strava", (c) => startOAuth(c, "strava"));
app.get("/api/strava/callback", stravaCallback);
app.get("/api/strava/activities", activities);
app.delete("/api/strava", async (c) => {
  await c.var.db.delete(strava).where(eq(strava.user, c.var.user.id));
  return c.json({ ok: true });
});
export default app;
