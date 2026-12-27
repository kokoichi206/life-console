import {
  businessDecisions,
  businessFormats,
  businessOperations,
  metricPeriods,
  metricStates,
  scheduleIntervals,
  type BusinessGoal,
  type MonthlyClosing,
} from "@life-console/domain";
import { z } from "zod";

import type { Job, Task } from "./models";

export { businessDecisions, businessFormats, businessOperations, metricPeriods, metricStates };
export type { BusinessGoal, MonthlyClosing };

const label = z.string().trim().min(1).max(160);
const note = z.string().trim().min(1).max(2000);
const month = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/u);
const amount = z.number().int().nonnegative();
const timestamp = z.iso.datetime({ offset: true }).transform((value) => new Date(value).toISOString());
const seriesIdentifier = z.string().min(1).max(4000);
const goalFields = {
  metric: label,
  unit: label,
  value: z.number().positive(),
  sourceId: z.uuid().optional(),
};
const goal = z.discriminatedUnion("basis", [
  z.object({ ...goalFields, basis: z.literal("最新値"), seriesKey: seriesIdentifier.optional() }),
  z.object({
    ...goalFields,
    basis: z.enum(["暦月", "公開後"]),
    start: z.iso.date(),
    days: z.number().int().positive().max(3650),
    comparison: label,
    repeatMonthly: z.boolean().optional(),
    referenceKey: seriesIdentifier.optional(),
  }),
])
  .refine(
    (g) => g.basis !== "暦月" || g.start.endsWith("-01"),
    "暦月は月初を指定してください。",
  ) satisfies z.ZodType<BusinessGoal>;
export const businessSchema = z.object({
  name: label,
  repositoryId: label.nullable(),
  policy: z.string().trim().max(2000),
  goals: z.array(goal).min(1).max(40),
  delegateReview: z.boolean(),
});
export type BusinessProfile = z.infer<typeof businessSchema>;
export type Business = BusinessProfile & { id: string; createdAt: string; updatedAt: string };
export const portfolioGoalSchema = z.object({ month, yen: amount.positive() });
export const closingSchema = z.object({
  received: amount.nullable(),
  transfer: amount.nullable(),
  listing: amount.nullable(),
  advertising: amount.nullable(),
  production: amount.nullable(),
  minutes: amount.nullable(),
  unattended: amount.nullable(),
  source: note,
}) satisfies z.ZodType<MonthlyClosing>;
// 動画の時刻窓は日付だけの集計と区別し、日付順と時刻順が一致する日本時間で保存する。
const windowBoundary = z.union([z.iso.date(), timestamp.transform((iso) =>
  new Date(Date.parse(iso) + 9 * 3600000).toISOString().slice(0, -1) + "+09:00")]);
export const observationSchema = z
  .strictObject({
    format: z.enum(businessFormats),
    provider: label,
    subject: label,
    start: windowBoundary,
    end: windowBoundary,
    period: z.enum(metricPeriods),
    metric: label,
    unit: label,
    value: z.number().nullable(),
    state: z.enum(metricStates),
    observedAt: timestamp.nullable(),
    fetchedAt: timestamp,
    source: note,
  })
  .refine(
    (r) =>
      r.start <= r.end
      && ((r.start.length === 10 && r.end.length === 10) || (r.format === "動画" && r.period === "期間" && r.start.length === r.end.length))
      && (r.period !== "日別" || r.start === r.end)
      && (r.period !== "月初来" || (r.start.endsWith("-01") && r.start.slice(0, 7) === r.end.slice(0, 7))),
    "集計区分と期間を確認してください。",
  )
  .refine((r) => r.value !== null || ["未確認", "未集計", "対象外"].includes(r.state), "値を入力してください。");
export type Observation = z.infer<typeof observationSchema>;
export const observationBatch = z.array(observationSchema).min(1).max(5000);
const experiment = z
  .object({
    hypothesis: note,
    change: note,
    baseline: note,
    metric: label,
    seriesKey: seriesIdentifier.nullable().optional(),
    stop: note,
    performedAt: timestamp.nullable(),
    checkAt: timestamp.nullable(),
  })
  .refine(
    (a) => a.performedAt === null || (a.checkAt !== null && a.checkAt > a.performedAt),
    "確認日時は実施後にしてください。",
  );
const decision = z.object({
  choice: z.enum(businessDecisions),
  reason: note,
  result: note,
  nextAt: timestamp.nullable(),
  minutes: amount.nullable(),
});
export type ExperimentInput = z.infer<typeof experiment>;
export type DecisionInput = z.infer<typeof decision>;
export type Experiment = ExperimentInput & {
  id: string;
  businessId: string;
  createdAt: string;
  pending: boolean;
  evidenceKey: string | null;
};
export type Decision = DecisionInput & { evidence: string | null; reviewedFor: string | null; id: string; experimentId: string; createdAt: string };
export const businessBriefSchema = z.strictObject({
  businessId: z.uuid(),
  requestId: z.uuid(),
  request: note,
  materials: z.string().trim().max(2000),
  operation: z.enum(businessOperations),
});
export const businessSyncSchema = z.object({ businessId: z.uuid(), sourceId: z.uuid() });
const sourceSettings = z.object({
  interval: z.enum(scheduleIntervals),
  enabled: z.boolean(),
  nextRunAt: timestamp,
  graceHours: z.number().int().min(1).max(720),
  notify: z.boolean(),
});
export type SourceSettings = z.infer<typeof sourceSettings>;
export type BusinessSource = SourceSettings & {
  id: string;
  businessId: string;
  name: string;
  recoveredAt: string | null;
  lastSuccess: string | null;
  firstDay: string | null;
  lastDay: string | null;
  gaps: string;
  waiting: boolean;
  incident: boolean;
  lastJob: Job | null;
};
export const businessQuerySchema = z.object({ history: z.enum(["all", "summary"]).optional() });
export const businessCommandSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("register"), profile: businessSchema }),
  z.object({ kind: z.literal("edit"), businessId: z.uuid(), profile: businessSchema }),
  z.object({ kind: z.literal("goal"), ...portfolioGoalSchema.shape }),
  z.object({ kind: z.literal("close"), businessId: z.uuid(), month, closing: closingSchema }),
  z.object({ kind: z.literal("observe"), businessId: z.uuid(), rows: observationBatch }),
  z.object({ kind: z.literal("experiment"), businessId: z.uuid(), experiment, fromReview: z.literal(true).optional() }),
  z.object({
    kind: z.literal("decide"), businessId: z.uuid(), experimentId: z.uuid(),
    evidence: z.string().trim().min(1).max(100000),
    previousId: z.uuid().nullable(),
    reviewedFor: timestamp.nullable(),
    decision: decision.extend({ minutes: z.null() }),
  }),
  z.object({
    kind: z.literal("publish"),
    businessId: z.uuid(),
    experimentId: z.uuid(),
    performedAt: timestamp,
    checkAt: timestamp,
  }),
  z.object({
    kind: z.literal("link"),
    businessId: z.uuid(),
    experimentId: z.uuid().nullable(),
    taskId: label,
    assignee: label,
  }),
  z.object({
    kind: z.literal("unlink"),
    businessId: z.uuid(),
    taskId: label,
  }),
  z.object({
    kind: z.literal("source"),
    businessId: z.uuid(),
    sourceId: z.uuid().nullable(),
    name: label,
    settings: sourceSettings,
  }),
  z.object({ kind: z.literal("sync"), ...businessSyncSchema.shape }),
  z.object({
    kind: z.literal("weekly"), businessId: z.uuid(),
    decision: decision.extend({ minutes: amount, nextAt: timestamp }),
    baseline: z.string().min(1).max(100000),
  }),
  z.object({ kind: z.literal("ask"), ids: z.array(z.uuid()).min(1).max(40), question: note, requestId: z.uuid() }),
]);
export type BusinessCommand = z.infer<typeof businessCommandSchema>;
export const businessReviewSchema = z.object({
  question: note,
  automatic: z.boolean(),
  scope: z.array(z.object({
    id: z.uuid(), name: label, evidence: z.string(),
    series: z.array(z.object({ metric: label, key: seriesIdentifier })),
  })).min(1),
  previous: z.array(z.object({ question: note, answer: z.string() })),
});
export type ReviewRequest = z.infer<typeof businessReviewSchema>;
export const businessAnswerSchema = z.object({
  answer: z.string().trim().min(1).max(6000),
  proposals: z
    .array(z.object({ businessId: z.uuid(), change: note, hypothesis: note, baseline: note, metric: label, seriesKey: seriesIdentifier.optional(), stop: note }))
    .max(12),
});
export type BusinessAnswer = z.infer<typeof businessAnswerSchema>;
export const businessReportSchema = z
  .object({ jobId: label, leaseToken: z.uuid() })
  .and(
    z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("business_sync"), rows: observationBatch }),
      z.object({ kind: z.literal("business_review"), response: businessAnswerSchema }),
    ]),
  );
export type BusinessReport = z.infer<typeof businessReportSchema>;
export type BusinessLink = {
  businessId: string;
  experimentId: string | null;
  taskId: string;
  assignee: string;
  title: string;
  status: Task["status"];
  dueAt: string | null;
};
export type BusinessWorkspace = {
  businesses: Business[];
  goals: { month: string; yen: number }[];
  observations: (Observation & { businessId: string; valueChangedAt: string | null })[];
  closings: { businessId: string; month: string; closing: MonthlyClosing }[];
  experiments: Experiment[];
  decisions: Decision[];
  links: BusinessLink[];
  sources: BusinessSource[];
  attempts: Job[];
  reviews: { job: Job; request: ReviewRequest; response: BusinessAnswer | null }[];
};
export type BusinessAttention = {
  id: string;
  name: string;
  pending: number;
  overdue: number;
  failures: number;
  running: number;
  changedAt: string | null;
  highlights: {
    metric: string;
    subject: string;
    end: string;
    unit: string;
    value: number | null;
    state: Observation["state"];
    delta: number | null;
  }[];
  decisionTitle: string | null;
  blocked: number;
};
