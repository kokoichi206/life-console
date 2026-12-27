import type { Business, BusinessWorkspace, Experiment, Observation } from "./business";
import { confirmed, dayAfter, goalForMonth, goalSeries, japanDate, metricSeries, netIncome, observationKey, seriesKey } from "./business-metrics";

export const blockedBusinessAttempts = ["failed", "lost", "waiting_for_user", "skipped_precondition"] as const;

export const proposalKey = (p: Pick<Experiment, "metric" | "baseline" | "change" | "seriesKey">) =>
  JSON.stringify([p.metric, p.baseline, p.change, ...(p.seriesKey ? [p.seriesKey] : [])]);

export const describeMetric = ({ latest: r, delta, previous }: ReturnType<typeof metricSeries>[number]) =>
  `${r.start}〜${r.end}（${r.period}）${r.provider} / ${r.subject} ${r.metric} ${r.value ?? "—"} ${r.unit}（${r.state}）`
  + (delta === null
    ? " 前回差は未確認"
    : ` 前回差 ${delta > 0 ? "+" : ""}${delta} ${r.unit}（前回 ${previous!.start}〜${previous!.end}、終了日の間隔 ${(Date.parse(r.end) - Date.parse(previous!.end)) / 86400000} 日）`)
  + ` 出典 ${r.source}`;

// 対応する利用者を追跡できない集計値から購入率や因果関係を推定しない。
export const comparisonSuggestions = (rows: Observation[], changed?: Set<string>) => {
  const series = metricSeries(rows);
  const downloads = series.filter(
    (s) => /無料.*取得|ファイルダウンロード/u.test(s.latest.metric) && s.delta !== null && s.delta > 0,
  );
  const views = series.filter((s) => /有料.*閲覧|view_item/u.test(s.latest.metric) && s.delta === 0);
  const suggestions = [];
  for (const view of views) {
    const download = downloads.find(
      (d) =>
        view.latest.provider === d.latest.provider
        && view.latest.subject === d.latest.subject
        && view.latest.period === d.latest.period
        && view.latest.start === d.latest.start
        && view.latest.end === d.latest.end
        && view.previous!.start === d.previous!.start
        && view.previous!.end === d.previous!.end,
    );
    if (!download) continue;
    if (changed && !changed.has(seriesKey(download.latest)) && !changed.has(seriesKey(view.latest))) continue;
    const baseline = [download, view].map(describeMetric).join("\n");
    suggestions.push({
      change: "無料見本に有料版との比較見本を追加する",
      hypothesis: "違いが伝われば有料商品の閲覧が増える。購入率は未確認。",
      metric: view.latest.metric,
      seriesKey: seriesKey(view.latest),
      stop: "公開後 72 時間で閲覧が増えない場合は追加制作を見送る。",
      baseline,
      evidenceKey: JSON.stringify(
        [download, view].map(({ latest, previous }) => [
          observationKey(previous!),
          previous!.value,
          observationKey(latest),
          latest.value,
        ]),
      ),
    });
  }
  return suggestions;
};

export const experimentSeries = (action: Pick<Experiment, "metric" | "seriesKey">, rows: Observation[]) =>
  metricSeries(rows.filter((r) => r.metric === action.metric && (!action.seriesKey || seriesKey(r) === action.seriesKey)));

// 日付だけの区間は日中で分けられない。累計と時点は観測日時の値として照合する。
const isWholeDayWindow = (r: Observation) => r.period === "日別" || (r.period === "期間" && r.start.length === 10);
const measuredBefore = (r: Observation, start: string) => {
  if (isWholeDayWindow(r)) return r.end < japanDate(new Date(start));
  return r.period === "期間" ? Date.parse(r.end) <= Date.parse(start) : r.end <= japanDate(new Date(start));
};
const measuredAfter = (r: Observation, start: string, deadline: string) => {
  if (isWholeDayWindow(r)) return Date.parse(r.start + "T00:00:00+09:00") >= Date.parse(deadline);
  if (r.period === "期間") return Date.parse(r.start) >= Date.parse(start) && Date.parse(r.end) >= Date.parse(deadline);
  return r.end >= japanDate(new Date(deadline));
};

export const experimentEffect = (action: Pick<Experiment, "performedAt" | "checkAt" | "metric" | "seriesKey">, rows: Observation[]) => {
  if (!action.performedAt || !action.checkAt) return [];
  const start = action.performedAt;
  const end = action.checkAt;
  const effects: string[] = [];
  const series = experimentSeries(action, rows);
  if (series.length !== 1) return [];
  for (const { history } of series) {
    const before = history.find(
      (r) => confirmed(r) && r.observedAt && r.observedAt <= start && measuredBefore(r, start),
    );
    const after = history.findLast(
      (r) => confirmed(r) && r.observedAt && r.observedAt >= end && measuredAfter(r, start, end),
    );
    if (!before || !after || before.end >= after.end) continue;
    const pair = metricSeries([before, after])[0]!;
    // 施策の前後は隣接日でなくても、明示した 2 日の確定値を比較できる。
    if (before.period === "日別") pair.delta = after.value! - before.value!;
    if (pair.delta !== null) effects.push(describeMetric(pair));
  }
  return effects;
};

export const describeGoals = (business: Business, month: string, rows: Observation[]) =>
  business.goals.map((g) => goalForMonth(g, month)).map((g) => {
    if (g.basis === "最新値") {
      const { match, series } = goalSeries(g, rows);
      const label = match
        ? match.latest.provider + " " + match.latest.subject + "（" + match.latest.period + "）"
        : series.length ? "複数の集計" : "未取得";
      return `目標 最新値 ${g.metric} ${g.value} ${g.unit} ${label}`;
    }
    return `目標 ${g.start} から ${g.basis === "暦月" ? "暦月" : g.days + " 日間"} ${g.metric} ${g.value} ${g.unit} / 基準 ${g.comparison}`;
  });

export const weeklyReview = (workspace: BusinessWorkspace, business: Business, now: Date) => {
  const today = japanDate(now);
  const start = dayAfter(today, -6);
  const id = business.id;
  const rows = workspace.observations.filter((row) => row.businessId === id && row.end.slice(0, 10) <= today);
  const series = metricSeries(rows).filter((s) => s.latest.end >= start);
  const actions = workspace.experiments.filter((a) => a.businessId === id);
  const tasks = workspace.links.filter((t) => t.businessId === id && t.status !== "done" && t.status !== "canceled");
  const decisions = workspace.decisions.filter((d) => actions.some((a) => a.id === d.experimentId));
  const previous = decisions.find((d) => d.minutes !== null) ?? decisions[0];
  const closing = workspace.closings.find((c) => c.businessId === id && c.month === today.slice(0, 7))?.closing;
  const unknown = series.filter((s) => s.delta === null);
  const comparableGoals = business.goals
    .flatMap((goal) => {
      const { match } = goalSeries(goalForMonth(goal, today.slice(0, 7)), rows);
      return match ? [match] : [];
    })
    .filter(({ latest, delta }) => latest.end >= start && delta !== null);
  const increasing = comparableGoals.some((s) => s.delta! > 0) && !comparableGoals.some((s) => s.delta! < 0);
  const due = tasks.filter((t) => t.dueAt && japanDate(new Date(t.dueAt)) <= dayAfter(today, 7));
  const minutes = closing?.minutes;
  const context = [
    `集計終了日が ${start}〜${today} の最新値（登録 ${japanDate(new Date(business.createdAt))}）`,
    "比較は各系列の直前の集計との差です。週合計や前週比を表すものではありません。",
    ...describeGoals(business, today.slice(0, 7), rows),
    ...series.map(describeMetric),
    series.length === 0 ? "期間内の実績なし" : `比較未確認 ${unknown.length} 件`,
    `今月の手取り ${closing ? (netIncome(closing) ?? "未確認") : "未確認"} 円、本人 ${minutes ?? "未確認"} 分、無人 ${closing?.unattended ?? "未確認"} 分`
    + (closing ? ` 出典 ${closing.source}` : ""),
    ...tasks.map((t) => `作業 ${t.assignee} / ${t.status} / 期限 ${t.dueAt ?? "なし"}`),
    ...actions
      .filter((a, i) => i < 6 || a.pending || a.checkAt)
      .flatMap((a) => [
        `施策 ${a.change} / 実施 ${a.performedAt ?? "未実施"} / 確認 ${a.checkAt ?? "未定"} / ${a.metric}`,
        ...experimentEffect(a, rows),
      ]),
    ...(previous
      ? [
          `前回 ${previous.choice}（${previous.reason}）結果 ${previous.result} / 配分 ${previous.minutes ?? "未定"} 分 / 次回 ${previous.nextAt ?? "未定"}`,
        ]
      : []),
  ];
  const suggestion = comparisonSuggestions(rows.filter((r) => r.end >= start)).length > 0;
  const comparable = comparableGoals.length > 0 || suggestion;
  const plan = !comparable ? "保留" : suggestion || !increasing ? "改善" : "継続";
  const reason = !comparable
    ? "目標の指標に前回と比較できる確定値がありません。"
    : suggestion
      ? "無料取得は増加し、有料商品の閲覧は横ばいです。"
      : increasing
        ? "増えた指標を再確認します。"
        : "横ばいまたは減少している指標を確認し、追加制作の前に改善を検討します。";
  const allocation = due.length
    ? 60
    : !comparable
        ? 15
        : minutes === undefined || minutes === null
          ? 30
          : Math.max(15, Math.round(minutes / 4 / 15) * 15);
  return {
    evidence: context.join("\n"),
    plan,
    reason,
    allocation,
    due: due.length,
    unknown: unknown.length,
    series,
    previous,
  };
};
