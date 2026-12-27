import { businessCommandSchema, type Business, type BusinessCommand, type BusinessWorkspace, type Experiment } from "@life-console/contracts";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../api";
import { activeJobStatuses } from "../../features/jobs/JobProgress";

export const businessQuery = (history: "all" | "summary") => queryOptions({
  queryKey: ["businesses", "workspace", history],
  queryFn: () => api.businesses(history),
  refetchInterval: (query) => {
    const state = query.state.data;
    const running = state && (state.attempts.some((j) => activeJobStatuses.has(j.status))
      || state.reviews.some(({ job }) => activeJobStatuses.has(job.status))
      || state.sources.some(({ lastJob }) => lastJob && activeJobStatuses.has(lastJob.status)));
    return running ? 15_000 : false;
  },
});
export const views = {
  overview: "概要",
  metrics: "実績",
  actions: "施策・判断",
  tasks: "AI 依頼",
  sync: "定期取得",
  edit: "編集",
} as const;
type Search = {
  id?: string | undefined;
  focus?: string | undefined;
  month?: string | undefined;
  view?: keyof typeof views | "register" | "review" | undefined;
  action?: string | undefined;
  scope?: string[] | undefined;
};
export const isWeeklyReview = (workspace: BusinessWorkspace, experimentId: string) =>
  workspace.decisions.some((decision) => decision.experimentId === experimentId && decision.minutes !== null);

export const decisionSearch = (workspace: BusinessWorkspace, entry: Experiment, month: string | undefined): Search =>
  isWeeklyReview(workspace, entry.id)
    ? { id: entry.businessId, view: "review", month }
    : { id: entry.businessId, view: "actions", action: entry.id, month };

export const parseBusinessSearch = (search: Record<string, unknown>): Search => {
  const id = (input: unknown) => (typeof input === "string" && /^[a-f0-9-]{36}$/u.test(input) ? input : undefined);
  const view = search.view;
  const month = typeof search.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/u.test(search.month) ? search.month : undefined;
  if (view === "register") return { view, month };
  return {
    id: id(search.id),
    focus: !id(search.id) && view !== "review" ? id(search.focus) : undefined,
    month,
    action: id(search.action),
    scope:
      view === "review" && Array.isArray(search.scope)
        ? search.scope.filter((item): item is string => id(item) !== undefined)
        : undefined,
    view:
      view === "review" || (typeof view === "string" && Object.hasOwn(views, view)) ? (view as Search["view"]) : undefined,
  };
};
export type Detail = { business: Business; workspace: BusinessWorkspace };
export const useBusinessCommand = (done?: (id?: string) => void) => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (command: BusinessCommand) => {
      const result = businessCommandSchema.safeParse(command);
      if (!result.success) {
        const issue = result.error.issues[0]!;
        throw new Error(issue.code === "custom" ? issue.message : "必須項目・日付・文字数・数値の範囲を確認してください。");
      }
      return api.businessCommand(result.data);
    },
    onSuccess: async (result) => {
      await client.invalidateQueries({ queryKey: ["businesses"] });
      done?.(result?.id);
    },
  });
};
export const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
export const timeValue = (form: FormData, name: string) =>
  field(form, name) ? new Date(field(form, name) + "+09:00").toISOString() : null;
export const jstInput = (date: Date) => new Date(date.getTime() + 9 * 3600000).toISOString().slice(0, 16);
export const displayTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("ja-JP", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Tokyo" }) : "—";
export const money = (n: number | null | undefined) => (n == null ? "未確認" : n.toLocaleString("ja-JP") + " 円");
