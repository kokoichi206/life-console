import { mealEstimateSchema } from "@life-console/contracts";
import { z } from "zod";

export const scopes = {
  mutual: "相互フォロー",
  following: "自分がフォロー中の人",
  followers: "自分のフォロワー",
  all: "承認済みの全員",
};
export const policySchema = z.strictObject({
  profile: z.boolean(),
  feed: z.boolean(),
  scope: z.enum(["mutual", "following", "followers", "all"]),
  meal: z.boolean(),
  photo: z.boolean(),
  memo: z.boolean(),
  calories: z.boolean(),
  weight: z.boolean(),
  kg: z.boolean(),
  bodyFat: z.boolean(),
});
export type Policy = z.infer<typeof policySchema>;
export const privatePolicy: Policy = {
  profile: false,
  feed: false,
  scope: "mutual",
  meal: true,
  photo: true,
  memo: false,
  calories: false,
  weight: false,
  kg: false,
  bodyFat: false,
};
export const statuses = ["new", "pending", "approved", "paused", "denied"] as const;
export type Status = (typeof statuses)[number];
export const profileSchema = z.object({ name: z.string().trim().min(1).max(20), bio: z.string().trim().max(80) });
export const entrySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("meal"),
    title: z.string().trim().min(1).max(64),
    memo: z.string().trim().max(500),
    manual: z.number().int().min(0).max(50000).nullable(),
    removePhoto: z.boolean(),
    consent: z.boolean(),
  }),
  z.object({
    kind: z.literal("weight"),
    kg: z.number().positive().max(600),
    bodyFat: z.number().min(0).max(100).nullable(),
  }),
]);
export type Estimate = z.infer<typeof mealEstimateSchema>;
export type Entry = {
  id: string;
  author: string;
  date: string;
  kind: "meal" | "weight";
  title: string;
  photos: string[];
  memo: string | null;
  calories: number | null;
  kg: number | null;
  bodyFat: number | null;
  hearts: number;
  liked: boolean;
};
export type Personal = Entry & { manual: number | null; estimate: Estimate | null; archived: boolean; revision: string };
export type Member = { id: string; name: string; bio: string; following: boolean; follower: boolean };
export type Session = {
  id: string;
  name: string;
  bio: string;
  status: Status;
  admin: boolean;
  linked: boolean;
  auto: boolean;
  consent: boolean;
  baseline: number | null;
  policy: Policy;
  strava: boolean;
};
export type Auth = { local: boolean; google: boolean; user: Session | null; ai: boolean; stravaAvailable: boolean };
export type View = {
  members: Member[];
  feed: Entry[];
  profiles: Entry[];
  own: Personal[];
  baseline: number | null;
  sourceFailed: boolean;
};
export type Applicant = { id: string; name: string; email: string; status: Status };
export type Activity = { name: string; start_date: string; distance: number; moving_time: number };
export const localDay = (date: string) => new Date(Date.parse(date) + 9 * 3600000).toISOString().slice(0, 10);
export const canSee = (policy: Policy, following: boolean, follower: boolean) =>
  policy.scope === "all"
  || (policy.scope === "mutual" && following && follower)
  || (policy.scope === "following" && following)
  || (policy.scope === "followers" && follower);
export const visibleFields = (entry: Entry, policy: Policy): Entry => ({
  id: entry.id,
  author: entry.author,
  date: entry.date,
  kind: entry.kind,
  title: entry.title,
  photos: policy.photo ? entry.photos : [],
  memo: policy.memo ? entry.memo : null,
  calories: policy.calories ? entry.calories : null,
  kg: policy.kg ? entry.kg : null,
  bodyFat: policy.bodyFat ? entry.bodyFat : null,
  hearts: entry.hearts,
  liked: entry.liked,
});
export const summarize = (meals: Personal[], baseline: number | null) => {
  const computed = meals.filter((m) => m.calories !== null);
  const calories = computed.reduce((sum, m) => sum + Number(m.calories), 0);
  const estimates = meals.flatMap((m) => (m.estimate ? [m.estimate] : []));
  const macros = (["protein", "fat", "carbs"] as const).map((k) => estimates.reduce((s, e) => s + e[k], 0));
  return {
    calories: computed.length ? calories : null,
    recorded: computed.length,
    total: meals.length,
    analyzed: estimates.length,
    macros,
    balance: baseline !== null && computed.length > 0 && computed.length === meals.length ? baseline - calories : null,
  };
};
