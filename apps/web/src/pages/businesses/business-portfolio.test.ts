import { seriesKey, type Business, type BusinessWorkspace } from "@life-console/contracts";
import { describe, expect, it } from "vitest";

import { goalGap, goalReading, portfolioEntry } from "./business-portfolio";
import { decisionSearch, parseBusinessSearch } from "./queries";

const id = "acda443e-25ab-4005-9f4c-45313e629eb8";
const time = "2026-03-03T00:00:00.000Z";
const later = "2026-03-04T00:00:00.000Z";
const business = {
  id, name: "図案", repositoryId: null, createdAt: time, updatedAt: time, policy: "", delegateReview: false,
  goals: ["閲覧", "取得"].map((metric) => ({
    metric, unit: "回", value: 15, start: "2026-03-01", basis: "暦月" as const, days: 31, comparison: "前回",
  })),
} satisfies Business;
const row: BusinessWorkspace["observations"][number] = {
  businessId: id, format: "販売", provider: "店", subject: "図案", metric: "閲覧", unit: "回", period: "月初来",
  start: "2026-03-01", end: "2026-03-02", state: "確認済み", value: 9,
  source: "架空の集計", observedAt: time, fetchedAt: later, valueChangedAt: time,
};
const workspace: BusinessWorkspace = {
  businesses: [business], observations: [], goals: [], experiments: [], decisions: [], reviews: [],
  sources: [], links: [], attempts: [], closings: [],
};
const entry = (...observations: BusinessWorkspace["observations"]) =>
  portfolioEntry(business, { ...workspace, observations }, "2026-03", Date.parse(time));

describe("事業一覧", () => {
  it("期間が違う実績は参考値に分け、期間中の確定値が届いたら達成率に切り替える", () => {
    const snapshot = { ...row, start: row.end, period: "時点" as const };
    expect(entry(snapshot)).toMatchObject({ reference: snapshot, total: null, progress: null, changedAt: time });
    expect(entry(snapshot, row)).toMatchObject({ reference: undefined, total: 9, progress: 60 });
    expect(entry({ ...snapshot, state: "テスト混在" }).reference).toBeUndefined();
    expect(entry({ ...snapshot, subject: "別商品" }, snapshot)).toMatchObject({ state: "複数の集計", reference: undefined });
    expect(entry({ ...snapshot, unit: "人" }).reference).toBeUndefined();
    const provisional = { ...row, state: "暫定" as const, value: 0 };
    expect(entry(provisional)).toMatchObject({ reference: provisional, total: null });
  });
  it("参考値の指定は目標や比較の対象を変えない", () => {
    const other = { ...row, metric: "表示人数", unit: "人" };
    expect(entry(other)).toMatchObject({ canSelect: true, reference: undefined });
    const goal = { ...business.goals[0]!, referenceKey: seriesKey(other) };
    expect(goalReading(goal, [other])).toMatchObject({ reference: other, progress: null, match: undefined });
    expect(goalReading(goal, [{ ...other, end: "2026-04-01" }]).reference).toBeUndefined();
    expect(goalReading(goal, [row, { ...row, subject: "別商品" }, other])).toMatchObject({ reference: other, progress: null });
    expect(goalReading(goal, [row, other])).toMatchObject({ progress: 60, reference: undefined });
  });
  it("最新値の日別は最終日の数値と更新日時を使う", () => {
    const latest = { ...business, goals: [{ basis: "最新値" as const, metric: "閲覧", unit: "回", value: 15 }] };
    const daily = { ...row, period: "日別" as const, start: row.end };
    const observations = [{ ...daily, start: row.start, end: row.start, valueChangedAt: later, value: 6 }, daily];
    expect(portfolioEntry(latest, { ...workspace, observations }, "2026-01", Date.parse(time)))
      .toMatchObject({ progress: 60, changedAt: time, previous: { value: 6 } });
  });
  it("数値更新と最終取得を分け、他の指標や別事業の更新を混ぜない", () => {
    expect(entry(row, { ...row, metric: "取得", valueChangedAt: later }, { ...row, businessId: "別事業" }))
      .toMatchObject({ progress: 60, changedAt: time, fetchedAt: later });
    expect(entry({ ...row, valueChangedAt: null }).changedAt).toBeUndefined();
  });
  it("複数候補や未集計では比較せず、確定した 0 や目標超過とは区別する", () => {
    expect(entry(row, { ...row, subject: "別商品" })).toMatchObject({ progress: null, state: "複数の集計" });
    expect(entry({ ...row, state: "未集計", value: null })).toMatchObject({ progress: null, state: "未集計" });
    expect(entry({ ...row, value: 0 }).progress).toBe(0);
    expect(entry({ ...row, value: 18 }).progress).toBe(120);
    expect(goalGap(1.5, 2, "人")).toBe("あと 0.5 人");
    expect(goalGap(34, 30, "%")).toBe("4 ポイント超過");
    expect(goalGap(30, 30, "回")).toBe("目標どおり");
  });
  it("対象と比較期間が一致する場合だけ関連指標を並べる", () => {
    const first = { ...row, end: row.start };
    const other = { ...row, metric: "取得" };
    const previous = { ...other, end: other.start };
    expect(entry(first, row, previous, { ...other, value: 7 }).comparisons()).toMatchObject([{ total: 7 }]);
    expect(entry(first, row, previous, { ...other, state: "未確認" }).comparisons()).toHaveLength(0);
    const daily = [previous, other].map((item) => ({ ...item, period: "日別" as const, start: item.end }));
    expect(entry(first, row, ...daily).comparisons()).toHaveLength(0);
    expect(entry(first, row, previous, { ...other, end: "2026-03-03" }).comparisons()).toHaveLength(0);
    expect(entry(first, row, { ...previous, subject: "他" }, { ...other, subject: "他" }).comparisons()).toHaveLength(0);
  });
  it("日別合計に変更日時が不明な日が混じるときは合計だけを表示する", () => {
    const daily = { ...row, period: "日別" as const, start: row.end };
    const twoDays = { ...business, goals: [{ ...business.goals[0]!, basis: "公開後" as const, days: 2 }] };
    const observations = [{ ...daily, start: row.start, end: row.start, valueChangedAt: null }, daily];
    expect(portfolioEntry(twoDays, { ...workspace, observations }, "2026-03", Date.parse(time)))
      .toMatchObject({ total: 18, changedAt: undefined, fetchedAt: later });
  });
  it("日別の合計には期間途中の訂正を反映する", () => {
    const daily = { ...row, period: "日別" as const, start: row.end };
    const twoDays = { ...business, goals: business.goals.map((goal) => ({ ...goal, basis: "公開後" as const, days: 2 })) };
    const days = [{ ...daily, start: row.start, end: row.start, valueChangedAt: later }, daily];
    const observations = [...days, ...days.map((item) => ({ ...item, metric: "取得" }))];
    const item = portfolioEntry(twoDays, { ...workspace, observations }, "2026-03", Date.parse(time));
    expect(item).toMatchObject({ progress: 120, changedAt: later });
    expect(item.comparisons()).toHaveLength(0);
  });
  it("判断待ちと確認期限が来た施策を進捗に関係なく優先する", () => {
    const action = {
      id, businessId: id, change: "見本", baseline: "前回", hypothesis: "改善", metric: "閲覧", stop: "横ばい",
      performedAt: null, checkAt: null, pending: true, evidenceKey: null, createdAt: time,
    };
    const experiments = [action, { ...action, pending: false, checkAt: time }, { ...action, pending: false, checkAt: later }];
    const item = portfolioEntry(business, { ...workspace, experiments }, "2026-03", Date.parse(time));
    expect(item.decisions).toEqual(experiments.slice(0, 2));
    expect(item.next?.checkAt).toBe(later);
    expect(entry({ ...row, value: 0 }).decisions).toEqual([]);
  });
  it("一覧の選択と月だけを有効な URL から復元する", () => {
    expect(parseBusinessSearch({ focus: id, month: "2026-03" })).toMatchObject({ focus: id, month: "2026-03" });
    expect(parseBusinessSearch({ view: "register", month: "2026-03", id })).toEqual({ view: "register", month: "2026-03" });
    expect(parseBusinessSearch({ id, focus: id, month: "2026-13" })).toMatchObject({ focus: undefined, month: undefined });
  });
  it("過去の週次配分に通常の判断が重なっていても週次レビューを開く", () => {
    const action = {
      id, businessId: id, change: "週次の振り返り", baseline: "前回", hypothesis: "改善", metric: "閲覧", stop: "横ばい",
      performedAt: null, checkAt: later, pending: false, evidenceKey: null, createdAt: time,
    };
    const decision = {
      id, experimentId: id, minutes: null, result: "結果", reason: "理由", choice: "保留" as const,
      reviewedFor: null, evidence: null, nextAt: later, createdAt: later,
    };
    const decisions = [decision, { ...decision, id: "配分", createdAt: time, minutes: 0 }];
    expect(decisionSearch({ ...workspace, decisions }, action, "2026-03")).toEqual({ id, view: "review", month: "2026-03" });
    expect(decisionSearch(workspace, action, "2026-03")).toEqual({ id, view: "actions", month: "2026-03", action: id });
  });
});
