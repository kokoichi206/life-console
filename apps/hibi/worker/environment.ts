import { baseEnvSchema } from "@life-console/env";
import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import { z } from "zod";

import type { members } from "./schema";

export const settings = baseEnvSchema
  .extend({
    ADMIN_SUB: z.string().min(1),
    OWNER_SUB: z.string().min(1).optional(),
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    OPENAI_API_KEY: z.string().min(1).optional(),
    STRAVA_CLIENT_ID: z.string().regex(/^\d+$/u).optional(),
    STRAVA_CLIENT_SECRET: z.string().min(1).optional(),
    STRAVA_TOKEN_KEY: z
      .string()
      .regex(/^[a-f0-9]{64}$/iu)
      .optional(),
  })
  .refine((s) => s.APP_ENV === "local" || Boolean(s.GOOGLE_CLIENT_ID && s.GOOGLE_CLIENT_SECRET))
  .refine((s) => [s.STRAVA_CLIENT_ID, s.STRAVA_CLIENT_SECRET, s.STRAVA_TOKEN_KEY].every(Boolean) || (!s.STRAVA_CLIENT_ID && !s.STRAVA_CLIENT_SECRET && !s.STRAVA_TOKEN_KEY));
export type User = typeof members.$inferSelect;
export type Bindings = z.infer<typeof settings> & { DB: D1Database; PHOTOS: R2Bucket; HEALTH?: Fetcher };
export const database = (binding: D1Database) => drizzle(binding);
export type Platform = { Bindings: Bindings; Variables: { db: ReturnType<typeof database>; user: User; local: boolean } };
export type RequestContext = Context<Platform>;
export const localAccess = (env: Bindings, url: URL) =>
  env.APP_ENV === "local" && ["localhost", "127.0.0.1"].includes(url.hostname);
export const random = () => crypto.randomUUID();
export const digest = async (input: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input))))
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
