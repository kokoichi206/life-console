import { describe, expect, it } from "vitest";

import { businessSchema, type BusinessGoal, type Observation } from "./business";
import { parseBusinessCsv } from "./business-csv";
import { goalForMonth, goalSeries, hourlyIncome, metricSeries, netIncome, planImport, saleRevenue, seriesKey } from "./business-metrics";
import { comparisonSuggestions, experimentEffect } from "./business-review";

const time = "2026-02-20T00:00:00.000Z";
const goal: BusinessGoal = {
  metric: "売上",
  value: 1000,
  unit: "円",
  basis: "暦月",
  days: 28,
  start: "2026-02-01",
  comparison: "前回",
};
const row: Observation = {
  metric: "売上",
  unit: "円",
  value: 100,
  provider: "販売",
  subject: "店全体",
  format: "販売",
  period: "月初来",
  source: "明細画面",
  observedAt: time,
  fetchedAt: time,
  start: "2026-02-01",
  end: "2026-02-19",
  state: "確認済み",
};
const progressFor = (target: BusinessGoal, rows: Observation[]) => goalSeries(target, rows).progress;
describe("事業の集計", () => {
  it("最新値の目標は開始日も初回の値も不要で、記録した総数をそのまま使う", () => {
    const target = { basis: "最新値", metric: "読者数", value: 100, unit: "人" } as const;
    expect(businessSchema.safeParse({
      name: "読書会", policy: "", repositoryId: null, delegateReview: false, goals: [target],
    }).success).toBe(true);
    const latest = { ...row, period: "時点" as const, start: row.end, metric: target.metric, unit: "人", value: 35 };
    const older = { ...latest, start: row.start, end: row.start, value: 10, fetchedAt: "2026-02-28T00:00:00.000Z" };
    expect(goalSeries(target, [latest])).toMatchObject({ total: 35, progress: 35 });
    expect(goalSeries(target, [latest, older])).toMatchObject({ total: 35, progress: 35, match: { delta: 25 } });
    expect(progressFor(target, [older, { ...latest, value: 0 }])).toBe(0);
    expect(progressFor(target, [older, { ...latest, state: "暫定" }])).toBeNull();
    expect(progressFor(target, [{ ...latest, unit: "件" }])).toBeNull();
    expect(progressFor(target, [{ ...latest, period: "日別" }])).toBe(35);
    const other = { ...latest, subject: "別の会", value: 60 };
    expect(progressFor(target, [latest, other])).toBeNull();
    const selected = { ...target, seriesKey: seriesKey(other) };
    expect(progressFor(selected, [latest, other])).toBe(60);
    expect(progressFor(selected, [latest])).toBeNull();
  });
  it("販売の備考を捨て、集計と取得の日時を分け、異常行を元の行番号で返す", () => {
    const header = "販売先,対象,開始日,終了日,集計区分,指標,値,単位,状態,画面の集計日時,取得時間帯,出典,備考";
    const sale
      = "店舗,\"a,b\",2026-02-01,2026-02-19,月初来,売上,0,円,確認済み,2026-02-19 20:00 JST,2026-02-19 21:00〜21:30 JST,集計画面,送信禁止";
    const parsed = parseBusinessCsv(
      [header, sale, sale.replace(",0,", ",abc,"), sale.replace(",0,", ",,").replace("確認済み", "未集計")].join("\r\n"),
      time,
    );
    expect(parsed.errors).toEqual(["3 行目 数値が不正です。"]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({
      subject: "a,b",
      observedAt: "2026-02-19T11:00:00.000Z",
      fetchedAt: "2026-02-19T12:00:00.000Z",
      value: 0,
    });
    expect(parsed.rows[1]?.value).toBeNull();
    const rough = parseBusinessCsv([header, sale.replace("21:00〜21:30", "21 時台").replace(",0,", ",3,")].join("\n"), time);
    expect(planImport([parsed.rows[0]!], rough.rows).conflicts).toBe(1);
    expect(JSON.stringify(parsed)).not.toContain("送信禁止");
    expect(planImport(parsed.rows, parsed.rows).rows).toHaveLength(0);
  });
  it("分配は販売開始からの累計、動画は計測窓の単位で読み取る", () => {
    const dist = parseBusinessCsv(
      "商品 ID,販売開始日,累計日数,販売数,送信数,確定分配額円,制作費円,作業分数,特集,販売 URL,観察メモ\nsample,2026-02-01,5,2,4,500,0,60,,,送信禁止",
      time,
    );
    expect(dist.rows[2]).toMatchObject({ end: "2026-02-05", period: "公開後累計", value: 500, unit: "円" });
    const video = parseBusinessCsv(
      "episode,format,variant,window_start,window_end,checked_at,views,watch_hours,avg_view_s,net_subscribers,impressions,ctr_pct,retention_30s_pct,engaged_views,from_shorts_views,ad_revenue_jpy,notes\na,short,b,2026-02-01,2026-02-02,2026-02-03T10:00:00+09:00,30,0.5,60,-1,40,10,50,20,5,,送信禁止",
      time,
    );
    expect(video.rows[1]).toMatchObject({ period: "期間", value: 0.5, unit: "時間" });
    expect(video.rows[9]).toMatchObject({ value: null, state: "未確認" });
    expect(JSON.stringify([video, dist])).not.toContain("送信禁止");
  });
  it("動画の同日の異なる計測窓を日本時間で区別する", () => {
    const header = "episode,format,variant,window_start,window_end,checked_at,views,watch_hours,avg_view_s,net_subscribers,impressions,ctr_pct,retention_30s_pct,engaged_views,from_shorts_views,ad_revenue_jpy";
    const line = "a,short,b,2026-02-01T23:00:00Z,2026-02-02T10:00,2026-02-03T10:00:00+09:00,30,0.5,60,-1,40,10,50,20,5,0";
    const parsed = parseBusinessCsv([header, line, line.replace("T10:00,", "T11:00,")].join("\n"), time);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows[0]?.start).toBe("2026-02-02T08:00:00.000+09:00");
    expect(planImport([], parsed.rows).added).toBe(20);
  });
  it("動画の時刻窓は境界だけが一致しても比較でき、日付窓の最終日は重ねない", () => {
    const video = { ...row, period: "期間" as const, format: "動画" as const };
    const first = { ...video, start: "2026-02-02T09:00:00.000+09:00", end: "2026-02-02T10:00:00.000+09:00" };
    const next = { ...video, start: first.end, end: "2026-02-02T11:00:00.000+09:00", value: 110 };
    expect(metricSeries([first, next])[0]?.delta).toBe(10);
    expect(metricSeries([first, { ...next, start: "2026-02-02T09:30:00.000+09:00", end: "2026-02-02T10:30:00.000+09:00" }])[0]?.delta).toBeNull();
    expect(metricSeries([first, { ...next, end: "2026-02-02T12:00:00.000+09:00" }])[0]?.delta).toBeNull();
    const days = { ...video, start: "2026-02-01", end: "2026-02-02" };
    expect(metricSeries([days, { ...days, start: days.end, end: "2026-02-03" }])[0]?.delta).toBeNull();
  });
  it("確認期限当日の動画は集計終了と観測の両方が期限以降の値だけを効果に使う", () => {
    const action = { metric: row.metric, performedAt: "2026-02-02T01:00:00.000Z", checkAt: "2026-02-02T05:00:00.000Z" };
    const before = { ...row, period: "期間" as const, format: "動画" as const, observedAt: action.performedAt,
      start: "2026-02-02T09:00:00.000+09:00", end: "2026-02-02T10:00:00.000+09:00" };
    const early = { ...before, observedAt: "2026-02-02T06:00:00.000Z", value: 102,
      start: "2026-02-02T11:00:00.000+09:00", end: "2026-02-02T12:00:00.000+09:00" };
    const after = { ...early, start: "2026-02-02T13:00:00.000+09:00", end: "2026-02-02T14:00:00.000+09:00", value: 115 };
    expect(experimentEffect(action, [before, early])).toEqual([]);
    expect(experimentEffect(action, [before, early, after])).toEqual([expect.stringContaining("前回差 +15 円")]);
  });
  it("日別・累計・流入元・商品を重ねず、対象外・暫定・テスト・異なる期間や単位の達成率を出さない", () => {
    const previous = { ...row, end: "2026-02-18", value: 80 };
    const cumulative = [row, previous, { ...row, period: "累計" as const }];
    expect(progressFor(goal, cumulative)).toBe(10);
    expect(progressFor(goal, [...cumulative, { ...row, period: "日別", start: row.end }])).toBeNull();
    const daily = Array.from({ length: 28 }, (_, i) => {
      const date = "2026-02-" + String(i + 1).padStart(2, "0");
      return { ...row, start: date, end: date, period: "日別" as const, value: i + 1 };
    });
    expect(metricSeries([daily[0]!, daily[2]!])[0]?.delta).toBeNull();
    expect(metricSeries([daily[1]!, daily[2]!])[0]?.delta).toBe(1);
    expect(goalSeries(goal, daily)).toMatchObject({ total: 406, progress: 40.6 });
    expect(goalSeries(goal, daily.map((r, i) => i === 2 ? { ...r, state: "暫定" } : r))).toMatchObject({ total: null, progress: null });
    expect(goalSeries(goal, daily.slice(1))).toMatchObject({ total: null, progress: null });
    expect(goalSeries(goal, [...daily, { ...row, state: "暫定" }])).toMatchObject({ total: null, progress: null });
    expect(metricSeries([row, previous])[0]?.delta).toBe(20);
    expect(progressFor(goal, [row, { ...row, subject: "商品別" }])).toBeNull();
    expect(progressFor(goal, [row, { ...row, provider: "流入元" }])).toBeNull();
    expect(progressFor(goal, [{ ...row, value: 0 }])).toBe(0);
    for (const state of ["暫定", "未確認", "対象外", "本人確認分", "テスト混在"] as const)
      expect(progressFor(goal, [{ ...row, state }])).toBeNull();
    expect(progressFor(goal, [{ ...row, unit: "USD" }])).toBeNull();
    expect(progressFor({ ...goal, basis: "公開後" }, [row])).toBeNull();
    expect(progressFor({ ...goal, basis: "公開後", days: 3 }, [{ ...row, period: "公開後累計" }])).toBeNull();
    expect(metricSeries([row, { ...previous, unit: "ドル" }]).every((s) => s.delta === null)).toBe(true);
    expect(
      comparisonSuggestions([
        { ...row, metric: "無料取得" },
        { ...previous, metric: "無料取得" },
        { ...row, metric: "有料閲覧", state: "暫定" },
        { ...previous, value: 100, metric: "有料閲覧" },
      ]),
    ).toEqual([]);
  });
  it("月初来の暫定値を記事別の累計と区別し、公開後の目標では起点が一致する系列だけを使う", () => {
    const monthly: Observation = { ...row, value: 0, state: "暫定" };
    const published: Observation = { ...row, period: "公開後累計", subject: "記事 A", start: "2026-02-10" };
    const inputs: Observation[] = [
      monthly,
      published,
      { ...published, period: "累計" },
      { ...published, subject: "記事 B", start: "2026-02-12" },
    ];
    expect(goalSeries(goal, inputs).series.map((s) => s.latest)).toEqual([monthly]);
    expect(progressFor(goal, inputs)).toBeNull();
    const releaseGoal: BusinessGoal = { ...goal, basis: "公開後", start: published.start };
    expect(goalSeries(releaseGoal, inputs).series.map((s) => s.latest)).toEqual([published]);
    expect(progressFor(releaseGoal, inputs)).toBe(10);
    expect(metricSeries(inputs)).toHaveLength(4);
  });
  it("繰り返しを選んだ暦月目標だけを対象月に合わせる", () => {
    const monthly = { ...goal, repeatMonthly: true };
    const march = { ...row, start: "2026-03-01", end: "2026-03-10" };
    expect(progressFor(goalForMonth(monthly, "2026-03"), [march])).toBe(10);
    expect(progressFor(goalForMonth(goal, "2026-03"), [march])).toBeNull();
    expect(goalForMonth(monthly, "2026-01")).toEqual(monthly);
    expect(goalForMonth({ ...monthly, basis: "公開後" }, "2026-03")).toMatchObject({ start: goal.start });
  });
  it.each(["日別", "期間"] as const)("日付だけの集計は実施日・確認日の一部を切り出さない（%s）", (period) => {
    const action = { metric: row.metric, performedAt: time, checkAt: "2026-02-23T00:00:00.000Z" };
    const day = (date: string, value: number, observedAt: string) => ({ ...row, period, start: date, end: date, value, observedAt });
    const before = day("2026-02-19", 10, time);
    const onStart = day("2026-02-20", 15, time);
    const onCheck = day("2026-02-23", 21, "2026-02-23T15:00:00.000Z");
    const after = day("2026-02-24", 25, "2026-02-24T15:00:00.000Z");
    expect(experimentEffect(action, [onStart, after])).toEqual([]);
    expect(experimentEffect(action, [before, onCheck])).toEqual([]);
    expect(experimentEffect(action, [before, onStart, onCheck, after])).toEqual([expect.stringContaining("前回差 +15 円")]);
    const midnight = { ...action, checkAt: "2026-02-22T15:00:00.000Z" };
    expect(experimentEffect(midnight, [before, onCheck])).toEqual([expect.stringContaining("前回差 +11 円")]);
  });
  it("実施直前の確定値と 72 時間経過後の最初の確定値を同じ集計で比較する", () => {
    const action = { metric: row.metric, performedAt: time, checkAt: "2026-02-23T00:00:00.000Z" };
    const early = { ...row, end: "2026-02-22", observedAt: "2026-02-22T12:00:00.000Z", value: 105 };
    const after = { ...row, end: "2026-02-23", observedAt: action.checkAt, value: 120 };
    const last = { ...row, end: "2026-02-24", observedAt: "2026-02-24T00:00:00.000Z", value: 140 };
    expect(experimentEffect(action, [row, early, { ...after, state: "未確認" }, { ...after, unit: "USD" }])).toEqual([]);
    expect(experimentEffect({ ...action, performedAt: null }, [row, after])).toEqual([]);
    expect(experimentEffect(action, [row, early, after, last])).toEqual([expect.stringContaining("前回差 +20 円")]);
  });
  it("別商品の反応を根拠にせず、系列が決まった施策だけの実施前後を比較する", () => {
    const next = { ...row, end: "2026-02-23", observedAt: "2026-02-23T00:00:00.000Z", value: 120 };
    const other = [row, next].map((r) => ({ ...r, subject: "別商品", metric: "有料閲覧", value: 4 }));
    const downloads = [row, next].map((r) => ({ ...r, metric: "無料取得" }));
    expect(comparisonSuggestions([...downloads, ...other])).toEqual([]);
    expect(comparisonSuggestions([...downloads, ...other.map((r) => ({ ...r, subject: row.subject, provider: "別の店" }))])).toEqual([]);
    const action = { metric: row.metric, performedAt: time, checkAt: next.observedAt };
    const rows = [row, next, ...other.map((r) => ({ ...r, metric: row.metric }))];
    expect(experimentEffect(action, rows)).toEqual([]);
    expect(experimentEffect({ ...action, seriesKey: seriesKey(row) }, rows)).toEqual([expect.stringContaining("前回差 +20 円")]);
  });
  it("販売と精算を区別し、費用・作業時間が未取得なら効率を確定しない", () => {
    expect(saleRevenue(1000, 200, 300)).toBe(500);
    const closing = {
      received: 650,
      transfer: 10,
      listing: 10,
      advertising: 10,
      production: 20,
      minutes: 30,
      unattended: 450,
      source: "見本",
    };
    expect(netIncome(closing)).toBe(600);
    expect(hourlyIncome(closing)).toBe(1200);
    expect(netIncome({ ...closing, transfer: null })).toBeNull();
    expect(hourlyIncome({ ...closing, minutes: null })).toBeNull();
    expect(hourlyIncome({ ...closing, production: null })).toBeNull();
  });
});
