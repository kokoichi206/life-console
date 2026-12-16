import { generateKeyPairSync, sign } from "node:crypto";
import { URL } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import { canSee, privatePolicy, summarize, type View } from "../apps/hibi/shared";
import app from "../apps/hibi/worker";

import { createStorage } from "./support/d1-storage";

const origin = "https://hibi.example.invalid";
const storage = () => {
  const { binding, database } = createStorage(new URL("../apps/hibi/migrations/", import.meta.url));
  const env = {
    DB: binding,
    APP_ENV: "production",
    ADMIN_SUB: "subject-owner",
    GOOGLE_CLIENT_ID: "hibi",
    GOOGLE_CLIENT_SECRET: "test",
    OPENAI_API_KEY: "test",
    STRAVA_CLIENT_ID: "1234",
    STRAVA_CLIENT_SECRET: "test",
    STRAVA_TOKEN_KEY: "42".repeat(32),
  };
  const read = async (path: string, cookie = "") => app.request(origin + "/api/" + path, { headers: { cookie } }, env);
  const write = (path: string, cookie: string, body: FormData | string) =>
    app.request(origin + "/api/" + path, { method: "POST", headers: { cookie, origin }, body }, env);
  return { database, read, write };
};
type Storage = ReturnType<typeof storage>;
const cookies = (r: Response) =>
  r.headers
    .getSetCookie()
    .map((item) => item.split(";")[0])
    .join("; ");
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const login = async (db: Storage, sub: string, badNonce = false) => {
  const google = await db.read("google");
  const params = new URL(google.headers.get("location")!).searchParams;
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const head = encode({ alg: "RS256", kid: "test" });
  const payload = encode({
    nonce: badNonce ? "wrong" : params.get("nonce"),
    iss: "https://accounts.google.com",
    sub,
    aud: "hibi",
    email: sub + "@example.invalid",
    email_verified: true,
    exp: now + 60,
    iat: now,
  });
  const input = head + "." + payload;
  const jwt = input + "." + sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL | string) => {
      if (String(url) === "https://oauth2.googleapis.com/token") return Response.json({ id_token: jwt });
      if (String(url) === "https://www.googleapis.com/oauth2/v3/certs")
        return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "test" }] });
      throw new Error("想定外の外部送信");
    }),
  );
  const callback = await db.read("google/callback?code=sample&state=" + params.get("state"), cookies(google));
  expect(callback.headers.get("location")).toBe(badNonce ? "/?error=google" : "/");
  return cookies(callback);
};
afterEach(() => vi.unstubAllGlobals());
describe("hibi の会員境界", () => {
  it("本番ではローカルログインを拒否し Google の署名と nonce を確認する", async () => {
    const db = storage();
    try {
      expect((await db.write("local", "", new FormData())).status).toBe(404);
      const invalid = await login(db, "subject-owner", true);
      expect((await db.read("view", invalid)).status).toBe(401);
      const cookie = await login(db, "subject-owner");
      expect((await db.read("session", cookie)).status).toBe(200);
      expect(await (await db.read("session", cookie)).json()).toMatchObject({
        user: { admin: true, linked: false, status: "approved", auto: true },
      });
      const other = await login(db, "different-sub");
      expect((await db.read("view", other)).status).toBe(403);
      expect((await db.read("admin/members", other)).status).toBe(403);
    } finally {
      db.database.close();
    }
  });
  it("手入力と同意前の食事を送らず初回の同意後は自動推定し失敗時にも食事を残す", async () => {
    const db = storage();
    try {
      const cookie = await login(db, "subject-owner");
      const estimate = { calories: 410, protein: 21, fat: 14, carbs: 50 };
      const provider = vi.fn(async () =>
        Response.json({ choices: [{ message: { content: JSON.stringify(estimate) } }] }),
      );
      vi.stubGlobal("fetch", provider);
      const add = async (manual: number | null, consent: boolean) => {
        const form = new FormData();
        form.set(
          "entry",
          JSON.stringify({ kind: "meal", title: "昼食", memo: "ごはん", manual, removePhoto: false, consent }),
        );
        const r = await db.write("entries", cookie, form);
        expect(r.status).toBe(200);
        return r.json();
      };
      await add(310, false);
      await add(null, false);
      expect(provider).not.toHaveBeenCalled();
      await add(null, true);
      await add(null, false);
      expect(provider).toHaveBeenCalledTimes(2);
      provider.mockRejectedValueOnce(new Error("offline"));
      expect(await add(null, false)).toMatchObject({ warning: expect.stringContaining("推定できなかった") });
      const view = (await (await db.read("view", cookie)).json()) as View;
      expect(view.own).toHaveLength(5);
      expect(summarize(view.own, 2000)).toMatchObject({
        calories: 1130,
        macros: [42, 28, 100],
        recorded: 3,
        analyzed: 2,
        balance: null,
      });
      expect(
        summarize(
          view.own.filter((m) => m.calories !== null),
          2000,
        ).balance,
      ).toBe(870);
      await db.write("nutrition", cookie, JSON.stringify({ auto: false, baseline: 2000 }));
      await add(null, true);
      expect(provider).toHaveBeenCalledTimes(3);
    } finally {
      db.database.close();
    }
  });
  it("Strava の接続をセッションに紐付けて暗号化し更新後も他の会員に配信しない", async () => {
    const db = storage();
    try {
      const cookie = await login(db, "subject-owner");
      const other = await login(db, "member");
      await db.write("apply", other, JSON.stringify({ name: "会員", bio: "" }));
      const user = (await (await db.read("session", other)).json()) as { user: { id: string } };
      expect(
        (await db.write("admin/members/" + user.user.id, cookie, JSON.stringify({ status: "approved" }))).status,
      ).toBe(200);
      const start = await db.read("strava", cookie);
      const state = new URL(start.headers.get("location")!).searchParams.get("state");
      const callback = "strava/callback?code=test&scope=activity:read&state=" + state;
      const exchange = vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            athlete: { id: 123 },
            access_token: "test-access",
            refresh_token: "test-refresh",
            expires_at: 1,
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            access_token: "renewed",
            refresh_token: "test-refresh-2",
            expires_at: Date.now() / 1000 + 7200,
          }),
        )
        .mockResolvedValueOnce(
          Response.json([
            { name: "運動", start_date: "2026-12-12", distance: 1000, moving_time: 340, private: "hidden" },
          ]),
        );
      vi.stubGlobal("fetch", exchange);
      const stateCookie = cookies(start);
      expect((await db.read(callback, other + "; " + stateCookie)).headers.get("location")).toContain("error");
      expect(exchange).not.toHaveBeenCalled();
      expect((await db.read(callback, cookie + "; " + stateCookie)).headers.get("location")).toBe("/#sport");
      expect((await db.read("strava/activities", other)).status).toBe(404);
      expect(await (await db.read("strava/activities", cookie)).json()).toEqual([
        { name: "運動", start_date: "2026-12-12", distance: 1000, moving_time: 340 },
      ]);
      expect(exchange.mock.calls[2]?.[1]).toEqual({ headers: { Authorization: "Bearer renewed" } });
      expect(JSON.stringify(db.database.prepare("SELECT * FROM strava").all())).not.toContain("test-refresh");
      expect(await (await db.read("view", other)).text()).not.toContain("運動");
    } finally {
      db.database.close();
    }
  });
  it("片方向と相互フォローを別々に判定する", () => {
    const sample = (scope: typeof privatePolicy.scope) =>
      [
        [true, false],
        [false, true],
        [true, true],
        [false, false],
      ].map(([a, b]) => canSee({ ...privatePolicy, scope }, a!, b!));
    expect(sample("mutual")).toEqual([false, false, true, false]);
    expect(sample("following")).toEqual([true, false, true, false]);
    expect(sample("followers")).toEqual([false, true, true, false]);
    expect(sample("all")).toEqual([true, true, true, true]);
  });
});
