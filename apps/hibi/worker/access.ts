import { and, eq, gt, lt, ne } from "drizzle-orm";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";

import { privatePolicy, type Auth } from "../shared";

import { digest, random, type RequestContext } from "./environment";
import { members, sessions, strava } from "./schema";

const keys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const cookie = (c: RequestContext, maxAge: number) => ({
  path: "/",
  httpOnly: true,
  secure: !c.var.local,
  sameSite: "Lax" as const,
  maxAge,
});
const sessionKey = (c: RequestContext) => (c.var.local ? "hibi" : "__Host-hibi");
const sessionHash = async (c: RequestContext) => digest(getCookie(c, sessionKey(c)) ?? "");
export const resolveUser = async (c: RequestContext) => {
  if (!getCookie(c, sessionKey(c))) return;
  const result = await c.var.db
    .select({ user: members })
    .from(sessions)
    .innerJoin(members, eq(members.id, sessions.user))
    .where(and(eq(sessions.digest, await sessionHash(c)), gt(sessions.expires, Date.now())))
    .get();
  return result?.user;
};
export const getAuth = async (c: RequestContext): Promise<Auth> => {
  const m = await resolveUser(c);
  const linked = m?.sub !== undefined && m.sub === c.env.OWNER_SUB;
  return {
    local: c.var.local,
    google: Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET),
    ai: Boolean(c.env.OPENAI_API_KEY),
    stravaAvailable: Boolean(c.env.STRAVA_CLIENT_ID),
    user: m
      ? {
          id: m.id,
          name: m.name,
          bio: m.bio,
          status: m.status,
          policy: m.policy,
          admin: m.sub === c.env.ADMIN_SUB,
          linked,
          auto: m.auto,
          consent: m.consent,
          baseline: m.baseline,
          strava: Boolean(await c.var.db.select({ id: strava.user }).from(strava).where(eq(strava.user, m.id)).get()),
        }
      : null,
  };
};
export const login = async (c: RequestContext, sub: string, email: string, name: string) => {
  const db = c.var.db,
    admin = sub === c.env.ADMIN_SUB;
  const user = await db
    .insert(members)
    .values({
      id: random(),
      email,
      sub,
      name: admin ? name : "",
      joined: Date.now(),
      policy: privatePolicy,
      status: admin ? "approved" : "new",
    })
    .onConflictDoUpdate({ target: members.sub, set: { email } })
    .returning({ id: members.id })
    .get();
  const token = random(),
    ttl = 30 * 86400;
  await db.batch([
    db.delete(sessions).where(lt(sessions.expires, Date.now())),
    db.insert(sessions).values({ user: user.id, digest: await digest(token), expires: Date.now() + ttl * 1000 }),
  ]);
  setCookie(c, sessionKey(c), token, cookie(c, ttl));
  return c.redirect("/", 303);
};
export const logout = async (c: RequestContext) => {
  await c.var.db.delete(sessions).where(eq(sessions.digest, await sessionHash(c)));
  deleteCookie(c, sessionKey(c), cookie(c, 0));
  return c.json({ ok: true });
};
export const startOAuth = async (c: RequestContext, provider: "google" | "strava") => {
  const google = provider === "google";
  const id = google ? c.env.GOOGLE_CLIENT_ID : c.env.STRAVA_CLIENT_ID;
  if (!id) return c.notFound();
  const state = random(),
    nonce = random();
  setCookie(c, sessionKey(c) + "-" + provider + "-state", await digest(state + (google ? "" : await sessionHash(c))), cookie(c, 600));
  const query = new URLSearchParams({
    client_id: id,
    response_type: "code",
    redirect_uri: new URL("/api/" + provider + "/callback", c.req.url).href,
    state,
    scope: google ? "openid email" : "activity:read",
  });
  if (google) {
    query.set("nonce", nonce);
    setCookie(c, sessionKey(c) + "-google-nonce", nonce, cookie(c, 600));
  }
  return c.redirect(
    (google ? "https://accounts.google.com/o/oauth2/v2/auth?" : "https://www.strava.com/oauth/authorize?")
    + query.toString(),
  );
};
export const validCallback = async (c: RequestContext, provider: "google" | "strava") => {
  const state = c.req.query("state"),
    key = sessionKey(c) + "-" + provider + "-state";
  const expected = getCookie(c, key);
  deleteCookie(c, key, cookie(c, 0));
  return Boolean(
    state
    && c.req.query("code")
    && expected === (await digest(state + (provider === "google" ? "" : await sessionHash(c)))),
  );
};
export const googleCallback = async (c: RequestContext) => {
  const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret } = c.env;
  const nonce = getCookie(c, sessionKey(c) + "-google-nonce");
  deleteCookie(c, sessionKey(c) + "-google-nonce", cookie(c, 0));
  if (!nonce || !id || !secret || !(await validCallback(c, "google"))) return c.redirect("/?error=google");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code: c.req.query("code")!,
      client_id: id,
      client_secret: secret,
      redirect_uri: new URL("/api/google/callback", c.req.url).href,
      grant_type: "authorization_code",
    }),
  });
  if (!response.ok) return c.redirect("/?error=google");
  const token = z.object({ id_token: z.string() }).parse(await response.json());
  const { payload } = await jwtVerify(token.id_token, keys, {
    issuer: ["accounts.google.com", "https://accounts.google.com"],
    audience: id,
    algorithms: ["RS256"],
    requiredClaims: ["sub", "exp", "iat"],
  });
  const account = z
    .object({ nonce: z.literal(nonce), sub: z.string().min(1), email: z.email(), email_verified: z.literal(true) })
    .safeParse(payload);
  if (!account.success) return c.redirect("/?error=google");
  return login(c, account.data.sub, account.data.email, "管理者");
};

export const listApplicants = (c: RequestContext) =>
  c.var.db
    .select({ id: members.id, name: members.name, status: members.status, email: members.email })
    .from(members)
    .where(and(ne(members.status, "new"), ne(members.id, c.var.user.id)))
    .all();
