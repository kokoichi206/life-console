import {
  goalForMonth,
  goalSeries,
  metricSeries,
  netIncome,
  seriesKey,
  type Business,
  type BusinessGoal,
  type BusinessWorkspace,
} from "@life-console/contracts";

export const quantity = (value: number, unit: string) =>
  value.toLocaleString("ja-JP", { maximumFractionDigits: 8 }) + " " + unit;

export const goalGap = (total: number, target: number, unit: string) => {
  const gap = Number((target - total).toFixed(8));
  if (gap === 0) return "目標どおり";
  const amount = quantity(Math.abs(gap), unit === "%" || unit === "％" ? "ポイント" : unit);
  return gap > 0 ? "あと " + amount : amount + "超過";
};

const displayable = (row: BusinessWorkspace["observations"][number]) =>
  row.value !== null && ["確認済み", "途中", "暫定"].includes(row.state);

export const goalReading = (goal: BusinessGoal, rows: BusinessWorkspace["observations"]) => {
  const result = goalSeries(goal, rows);
  const { match, series, total } = result;
  const latest = match?.latest;
  const daily = goal.basis !== "最新値" && latest?.period === "日別";
  // 参考値は表示専用。達成率・前回差・週次の判断には使わない。
  const related = goal.basis !== "最新値" && !match
    ? metricSeries(rows.filter((row) => {
        if (row.end.slice(0, 10) > result.end!) return false;
        if (goal.referenceKey) return seriesKey(row) === goal.referenceKey;
        return row.metric === goal.metric && row.unit === goal.unit;
      }))
    : [];
  const sample = latest ?? (related.length === 1 ? related[0]!.latest : undefined);
  const reference = total === null && sample && displayable(sample) ? sample : undefined;
  const state = !latest
    ? series.length || related.length > 1 ? "複数の集計" : reference ? "参考" : "未取得"
    : daily && latest.state === "確認済み" && total === null ? "日別集計待ち" : latest.state;
  return { ...result, daily, state, latest, reference };
};

export const portfolioEntry = (business: Business, workspace: BusinessWorkspace, month: string, now: number) => {
  const rows = workspace.observations.filter((row) => row.businessId === business.id);
  const goal = goalForMonth(business.goals[0]!, month);
  const { match, total, progress, end, latest, daily, state, reference } = goalReading(goal, rows);
  // 日別の合計は最終日以外の訂正でも変わる。別の指標の取得では更新しない。
  const relevant = reference ? [reference] : daily ? match!.history : latest ? [latest] : [];
  const changedAt = (total === null && !reference) || relevant.some((row) => row.valueChangedAt === null)
    ? undefined
    : relevant.map((row) => row.valueChangedAt!).sort().at(-1);
  const fetchedAt = relevant.map((row) => row.fetchedAt).sort().at(-1);
  const canSelect = !reference && !latest && rows.some((row) => displayable(row) && (!end || row.end.slice(0, 10) <= end));
  const previous = match?.delta != null && !daily ? match.previous : undefined;
  const comparisons = () => {
    if (!previous || !latest) return [];
    return business.goals.slice(1).flatMap((target) => {
      const other = goalForMonth(target, month);
      const { match: pair, total: otherTotal } = goalSeries(other, rows);
      // 前回と今回の双方で対象と期間が一致する場合だけ並べる。
      if (!pair || otherTotal === null || pair.delta === null || (other.basis !== "最新値" && pair.latest.period === "日別")
        || pair.latest.provider !== latest.provider || pair.latest.subject !== latest.subject
        || pair.latest.period !== latest.period || pair.latest.start !== latest.start || pair.latest.end !== latest.end
        || pair.previous!.start !== previous.start || pair.previous!.end !== previous.end) return [];
      return [{ goal: other, total: otherTotal, previous: pair.previous }];
    });
  };
  const source = workspace.sources.find((item) => item.businessId === business.id && item.id === goal.sourceId);
  const actions = workspace.experiments
    .filter((entry) => entry.businessId === business.id && (entry.pending || entry.checkAt))
    .sort((a, b) => (a.checkAt ?? "").localeCompare(b.checkAt ?? ""));
  const decisions = actions.filter((entry) => entry.pending || (entry.checkAt && Date.parse(entry.checkAt) <= now));
  const next = actions.find((entry) => entry.checkAt && Date.parse(entry.checkAt) > now);
  const closing = workspace.closings.find((item) => item.businessId === business.id && item.month === month);
  return {
    business, goal, end, total, progress, state, latest, reference, canSelect, previous, comparisons, changedAt, fetchedAt, source, decisions, next,
    net: closing && netIncome(closing.closing),
  };
};
export type PortfolioEntry = ReturnType<typeof portfolioEntry>;
