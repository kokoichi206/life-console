import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { validCallback } from "./access";
import type { Bindings, RequestContext } from "./environment";
import { strava } from "./schema";

const credentials = z.object({ access_token: z.string(), refresh_token: z.string(), expires_at: z.number() });
type Credentials = z.infer<typeof credentials>;
const activity = z.object({ name: z.string(), start_date: z.string(), distance: z.number(), moving_time: z.number() });
const encoder = new TextEncoder();
const key = (env: Bindings) =>
  crypto.subtle.importKey(
    "raw",
    Uint8Array.from(env.STRAVA_TOKEN_KEY!.match(/../gu)!, (p) => parseInt(p, 16)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
const encrypt = async (env: Bindings, user: string, token: Credentials) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(user) },
    await key(env),
    encoder.encode(JSON.stringify(token)),
  );
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(bytes)));
};
const decrypt = async (env: Bindings, user: string, cipher: string) => {
  const bytes = Uint8Array.from(atob(cipher), (c) => c.charCodeAt(0));
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: encoder.encode(user) },
    await key(env),
    bytes.slice(12),
  );
  return credentials.parse(JSON.parse(new TextDecoder().decode(data)));
};
const exchange = (env: Bindings, params: Record<string, string>) =>
  fetch("https://www.strava.com/oauth/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: env.STRAVA_CLIENT_ID!, client_secret: env.STRAVA_CLIENT_SECRET!, ...params }),
  });
export const stravaCallback = async (c: RequestContext) => {
  const user = c.var.user.id;
  if (
    !c.env.STRAVA_CLIENT_ID
    || !(await validCallback(c, "strava"))
    || !c.req.query("scope")?.split(",").includes("activity:read")
  )
    return c.redirect("/?error=strava#sport");
  const response = await exchange(c.env, { grant_type: "authorization_code", code: c.req.query("code")! });
  if (!response.ok) return c.redirect("/?error=strava#sport");
  const body = credentials.extend({ athlete: z.object({ id: z.number() }) }).parse(await response.json());
  const encrypted = await encrypt(c.env, user, credentials.parse(body));
  const saved = await c.var.db
    .insert(strava)
    .values({ user, athlete: body.athlete.id, encrypted })
    .onConflictDoNothing()
    .run();
  return c.redirect(saved.meta.changes ? "/#sport" : "/?error=strava#sport");
};
export const activities = async (c: RequestContext) => {
  const user = c.var.user.id;
  const stored = await c.var.db.select().from(strava).where(eq(strava.user, user)).get();
  if (!stored || !c.env.STRAVA_CLIENT_ID) return c.notFound();
  let token = await decrypt(c.env, user, stored.encrypted);
  const current = and(eq(strava.user, user), eq(strava.encrypted, stored.encrypted));
  if (token.expires_at <= Date.now() / 1000 + 90) {
    const refreshed = await exchange(c.env, { grant_type: "refresh_token", refresh_token: token.refresh_token });
    if (!refreshed.ok) return c.json({ error: "Strava との接続を確認してください。" }, 502);
    token = credentials.parse(await refreshed.json());
    const update = await c.var.db
      .update(strava)
      .set({ encrypted: await encrypt(c.env, user, token) })
      .where(current)
      .run();
    if (!update.meta.changes) return c.json({ error: "接続が更新されました。もう一度お試しください。" }, 409);
  }
  const response = await fetch("https://www.strava.com/api/v3/athlete/activities?per_page=20", {
    headers: { Authorization: "Bearer " + token.access_token },
  });
  if (!response.ok) return c.json({ error: "Strava から取得できませんでした。" }, 502);
  return c.json(z.array(activity).parse(await response.json()));
};
