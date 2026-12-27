import type { BusinessGoal, BusinessSource, MonthlyClosing, Observation } from "./business";

export const dayAfter = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
export const japanDate = (date: Date) => new Date(date.getTime() + 9 * 3600000).toISOString().slice(0, 10);
export const seriesKey = (r: Observation) => JSON.stringify([r.provider, r.subject, r.metric, r.unit, r.period]);
export const observationKey = (r: Observation) => JSON.stringify([seriesKey(r), r.start, r.end]);
export const planImport = (existing: Observation[], incoming: Observation[]) => {
  const current = new Map(existing.map((r) => [observationKey(r), r]));
  const changes = new Map<string, Observation>();
  let conflicts = 0,
    older = 0;
  for (const row of incoming) {
    const key = observationKey(row);
    const before = changes.get(key) ?? current.get(key);
    if (before) {
      if (before.format !== row.format) {
        conflicts++;
        continue;
      }
      if (
        row.fetchedAt < before.fetchedAt
        || (before.observedAt && (!row.observedAt || row.observedAt < before.observedAt))
      ) {
        older++;
        continue;
      }
      if (row.fetchedAt === before.fetchedAt && row.observedAt === before.observedAt) {
        if (before.value !== row.value || before.state !== row.state || before.source !== row.source) conflicts++;
        continue;
      }
    }
    changes.set(key, row);
  }
  const added = [...changes.keys()].filter((key) => !current.has(key)).length;
  return { rows: [...changes.values()], added, updated: changes.size - added, conflicts, older };
};

export const netIncome = (closing: MonthlyClosing) => {
  const { received, transfer, listing, advertising, production } = closing;
  if (received === null || transfer === null || listing === null || advertising === null || production === null) return null;
  return received - transfer - listing - advertising - production;
};
export const hourlyIncome = (closing: MonthlyClosing) => {
  const net = netIncome(closing);
  return net === null || !closing.minutes ? null : Math.round((net * 60) / closing.minutes);
};

// 売上は販売日ごとの支払済み有料分だけを使い、反応や累計の行を加算しない。
export const saleRevenue = (paid: number, self: number, refunded: number) => paid - self - refunded;
export const confirmed = (r: Observation) => r.state === "確認済み" && r.value !== null;
export const metricSeries = <T extends Observation>(rows: T[]) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = seriesKey(row);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => {
    const history = group.sort((a, b) => b.end.localeCompare(a.end) || b.start.localeCompare(a.start));
    const latest = history[0]!,
      previous = history[1];
    const comparable
      = previous
        && (latest.period === "期間"
          ? previous.start.length === latest.start.length
          // 日付の最終日は集計に含める。時刻で区切る窓は終了と次の開始が一致しても重ならない。
          && (latest.start.length === 10 ? previous.end < latest.start : latest.start < latest.end && previous.end <= latest.start)
          && Date.parse(latest.end) - Date.parse(latest.start) === Date.parse(previous.end) - Date.parse(previous.start)
          : latest.period === "日別"
            ? dayAfter(previous.end, 1) === latest.start
            : latest.period === "時点" || latest.start === previous.start);
    const delta
      = previous && comparable && confirmed(latest) && confirmed(previous) ? latest.value! - previous.value! : null;
    return { latest, previous, history, delta };
  });
};

export const goalForMonth = (goal: BusinessGoal, month: string) =>
  goal.basis === "暦月" && goal.repeatMonthly && month > goal.start.slice(0, 7)
    ? { ...goal, start: month + "-01" }
    : goal;

export const goalSeries = <T extends Observation>(goal: BusinessGoal, rows: T[]) => {
  const end = goal.basis === "最新値"
    ? null
    : goal.basis === "暦月"
      ? new Date(Date.UTC(Number(goal.start.slice(0, 4)), Number(goal.start.slice(5, 7)), 0)).toISOString().slice(0, 10)
      : dayAfter(goal.start, goal.days - 1);
  const series = metricSeries(rows.filter((r) => {
    if (r.metric !== goal.metric || r.unit !== goal.unit) return false;
    if (goal.basis === "最新値") return !goal.seriesKey || seriesKey(r) === goal.seriesKey;
    const period = goal.basis === "暦月" ? "月初来" : "公開後累計";
    return r.end <= end! && (r.period === "日別" ? r.start >= goal.start : r.period === period && r.start === goal.start);
  }));
  // 表示・達成率・週次の判断で、店全体と商品別などの異なる系列を選び分けない。
  const match = series.length === 1 ? series[0] : undefined;
  let total: number | null = null;
  if (match) {
    const { history, latest } = match;
    if (goal.basis !== "最新値" && latest.period === "日別") {
      const days = (Date.parse(end!) - Date.parse(goal.start)) / 86400000 + 1;
      if (history.length === days && history.every(confirmed))
        total = history.reduce((sum, r) => sum + r.value!, 0);
    } else if (confirmed(latest)) total = latest.value;
  }
  const progress = total === null ? null : Math.round((total / goal.value) * 1000) / 10;
  return { end, series, match, total, progress };
};

export const lastSyncFailure = (job: BusinessSource["lastJob"]) => {
  if (job?.status === "expired") return "期限超過";
  if (job && ["failed", "lost", "skipped_precondition"].includes(job.status)) return "取得失敗";
  return null;
};

export const sourceHealth = (source: BusinessSource, now: Date) => {
  const job = source.lastJob;
  if (!source.enabled && (!job || !["queued", "claimed", "running"].includes(job.status))) return "停止中";
  const failure = lastSyncFailure(job);
  if (failure) return failure;
  if (job && ["queued", "claimed", "running"].includes(job.status)
    && Date.parse(job.createdAt) + source.graceHours * 3600000 < now.getTime()) return "期限超過";
  // 取得処理自体が成功しても、取得時点で最終集計日が許容範囲外なら復旧とはしない。
  if (
    job?.status === "succeeded"
    && source.lastDay
    && source.lastSuccess
    && Date.parse(source.lastDay + "T15:00:00Z") + source.graceHours * 3600000 < Date.parse(source.lastSuccess)
  )
    return "期限超過";
  if (source.enabled && Date.parse(source.nextRunAt) + source.graceHours * 3600000 < now.getTime()) return "期限超過";
  if (source.waiting) return "配信元の集計待ち";
  if (job?.status === "succeeded" && source.incident) return "復旧";
  return job && ["queued", "claimed", "running"].includes(job.status) ? "取得中" : "期限前";
};

export const sourceIncident = (source: BusinessSource, now: Date) => {
  const health = sourceHealth(source, now);
  return health === "取得失敗" || health === "期限超過";
};
