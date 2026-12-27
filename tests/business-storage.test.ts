import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { app } from "../apps/api/src/app";
import { createBusinessRepository } from "../apps/api/src/repositories/business-repository";
import { D1LifeConsoleRepository } from "../apps/api/src/repositories/d1-life-console-repository";
import { createPushSubscriptionRepository } from "../apps/api/src/repositories/push-subscription-repository";
import { createBusinessUsecase } from "../apps/api/src/usecases/business-usecase";
import { createJobUsecase } from "../apps/api/src/usecases/job-usecase";
import {
  type BusinessProfile,
  type BusinessReport,
  type Observation,
  seriesKey,
  sourceHealth,
  weeklyReview,
} from "../packages/contracts/src";
import { ok, type Result } from "../packages/core/src";

import { createJobStorage } from "./support/d1-storage";

const databases: ReturnType<typeof createJobStorage>["database"][] = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  vi.restoreAllMocks();
});
const value = <T>(result: Result<T, unknown>) => {
  if (!result.ok) throw new Error("処理が失敗しました。");
  return result.value;
};
const first = "2026-10-22T00:00:00.000Z";
const row: Observation = {
  format: "販売",
  provider: "販売先",
  subject: "見本",
  period: "月初来",
  unit: "件",
  state: "確認済み",
  start: "2026-10-01",
  end: "2026-10-21",
  source: "サンプル集計",
  metric: "無料取得",
  observedAt: first,
  fetchedAt: first,
  value: 0,
};
const profile: BusinessProfile = {
  name: "架空 A",
  repositoryId: "shared",
  goals: [{ metric: "無料取得", unit: "件", value: 100, basis: "暦月", start: "2026-10-01", days: 31, comparison: "前回" }],
  policy: "保存用",
  delegateReview: false,
};
const setup = async () => {
  const { database, binding, repository } = createJobStorage();
  databases.push(database);
  database.exec(
    "INSERT INTO repositories(id,name,local_path,created_at,updated_at) VALUES ('shared','demo','/demo','2026','2026')",
  );
  let now = first;
  const clock = { now: () => new Date(now) };
  const ids = { create: randomUUID };
  const send = vi.fn().mockResolvedValue(ok("accepted"));
  const businesses = createBusinessRepository(binding);
  const push = createPushSubscriptionRepository(binding);
  const service = createBusinessUsecase(businesses, repository, clock, ids, { send }, push, true);
  const jobs = createJobUsecase(repository, clock, ids);
  const a = value(await service.execute({ kind: "register", profile }))!.id;
  expect(value(await service.workspace()).businesses.map((b) => b.id)).toEqual([a]);
  const b = value(await service.execute({ kind: "register", profile: { ...profile, name: "架空 B" } }))!.id;
  const observe = (businessId: string, ...rows: Observation[]) => service.execute({ kind: "observe", businessId, rows });
  const start = async () => {
    const job = value(await jobs.claim("mac", true))!;
    value(
      await jobs.heartbeat(job.id, {
        runnerId: "mac",
        leaseToken: job.leaseToken!,
        progressSummary: null,
        waitingForUser: false,
      }),
    );
    return { jobId: job.id, leaseToken: job.leaseToken! };
  };
  const source = async () =>
    value(
      await service.execute({
        kind: "source",
        businessId: a,
        sourceId: null,
        name: "架空の入力元",
        settings: { enabled: true, graceHours: 1, interval: "daily", notify: true, nextRunAt: first },
      }),
    )!.id;
  return {
    database,
    businesses,
    binding,
    repository,
    service,
    jobs,
    a,
    b,
    observe,
    start,
    source,
    push,
    send,
    advance: (minutes: number) => {
      now = new Date(Date.parse(now) + minutes * 60000).toISOString();
    },
  };
};

describe("事業の履歴とジョブ", () => {
  it("同じ作業先の別事業を分離し、再送・訂正後の古い再送・更新元の衝突を判別する", async () => {
    const { a, b, service, observe } = await setup();
    expect(await service.execute({ kind: "register", profile: { ...profile, repositoryId: "missing" } })).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await service.execute({ kind: "edit", businessId: a, profile: { ...profile, repositoryId: "missing" } })).toMatchObject({ ok: false, error: { code: "conflict" } });
    value(await observe(a, row));
    value(await observe(a, row));
    value(await observe(b, { ...row, value: 12 }));
    const fetchedAt = "2026-10-22T01:00:00.000Z";
    value(await observe(a, { ...row, value: 3, fetchedAt }));
    value(await observe(a, row));
    value(
      await observe(a, { ...row, value: 2, observedAt: "2026-10-21T00:00:00.000Z", fetchedAt: "2026-10-23T00:00:00.000Z" }),
    );
    expect(await observe(a, { ...row, format: "手入力" })).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await observe(a, { ...row, value: 4, fetchedAt })).toMatchObject({ ok: false, error: { code: "conflict" } });
    const result = value(await service.workspace());
    expect(result.observations.map((r) => [r.businessId, r.value])).toEqual([
      [a, 3],
      [b, 12],
    ]);
  });
  it("同時に保存した実績の競合を報告し、競合した取り込みの別の行も残さない", async () => {
    const { a, b, service, observe } = await setup();
    const [firstSave, secondSave, separate] = await Promise.all([
      observe(a, row, { ...row, metric: "表示" }),
      observe(a, { ...row, value: 8 }, { ...row, metric: "閲覧", value: 8 }),
      observe(b, row),
    ]);
    value(separate);
    expect([firstSave, secondSave]).toMatchObject(firstSave.ok
      ? [{ ok: true }, { ok: false, error: { code: "conflict" } }]
      : [{ ok: false, error: { code: "conflict" } }, { ok: true }]);
    const saved = value(await service.workspace()).observations;
    expect(saved.filter((item) => item.businessId === b)).toMatchObject([{ value: 0 }]);
    const batch = saved.filter((item) => item.businessId === a);
    expect(batch).toHaveLength(2);
    expect(new Set(batch.map((item) => item.value))).toEqual(new Set([firstSave.ok ? 0 : 8]));
    expect(batch.map((item) => item.metric)).toContain(firstSave.ok ? "表示" : "閲覧");
  });
  it("集計中に別の保存が入ったら古い提案・分析依頼・取得成功を残さない", async () => {
    const { a, businesses, service, observe, source, start } = await setup();
    value(await service.execute({ kind: "edit", businessId: a, profile: { ...profile, delegateReview: true } }));
    const sourceId = await source();
    value(await service.execute({ kind: "sync", businessId: a, sourceId }));
    const view = { ...row, metric: "有料閲覧", value: 6 };
    const next = { ...row, end: "2026-10-22", value: 5 };
    const report = { kind: "business_sync" as const, ...(await start()), rows: [row, next, view, { ...view, end: next.end }] };
    const save = businesses.saveObservations;
    vi.spyOn(businesses, "saveObservations").mockImplementationOnce(async (...args) => {
      value(await observe(a, { ...next, value: 0, fetchedAt: "2026-10-22T01:00:00.000Z" }));
      return save(...args);
    });
    expect(await service.report(report)).toMatchObject({ ok: false, error: { code: "conflict" } });
    const snapshot = value(await service.workspace());
    expect(snapshot.observations).toHaveLength(1);
    expect(snapshot.experiments).toHaveLength(0);
    expect(snapshot.reviews).toHaveLength(0);
    expect(snapshot.sources[0]).toMatchObject({ lastSuccess: null, lastJob: { status: "running" } });
    value(await service.report(report));
    expect(value(await service.workspace()).experiments).toHaveLength(0);
  });
  it("同じ実績の再取得では数値更新を進めず、未確認から 0 への変更を保存する", async () => {
    const { a, service, observe, advance, database } = await setup();
    const latest = async () => value(await service.workspace("summary")).observations[0]!;
    value(await observe(a, { ...row, value: null, state: "未確認" }));
    advance(30);
    const changed = "2026-10-22T00:30:00.000Z";
    value(await observe(a, { ...row, fetchedAt: changed }));
    expect(await latest()).toMatchObject({ value: 0, valueChangedAt: changed });
    advance(30);
    const later = "2026-10-22T01:00:00.000Z";
    value(await observe(a, { ...row, fetchedAt: later }));
    expect(await latest()).toMatchObject({ fetchedAt: later, valueChangedAt: changed });
    database.exec("UPDATE business_observations SET value_changed_at = NULL");
    value(await observe(a, { ...row, fetchedAt: "2026-10-22T01:05:00.000Z" }));
    expect((await latest()).valueChangedAt).toBeNull();
    advance(15);
    value(await observe(a, { ...row, value: 8, fetchedAt: "2026-10-22T01:10:00.000Z" }));
    value(await observe(a, row));
    expect(await latest()).toMatchObject({ value: 8, valueChangedAt: "2026-10-22T01:15:00.000Z" });
  });
  it("一覧で更新を依頼する取得元を事業内だけで指定できる", async () => {
    const { a, b, service, source } = await setup();
    const sourceId = await source();
    const updated = { ...profile, goals: [{ ...profile.goals[0]!, sourceId }] };
    expect((await service.execute({ kind: "register", profile: updated })).ok).toBe(false);
    expect((await service.execute({ kind: "edit", businessId: b, profile: updated })).ok).toBe(false);
    value(await service.execute({ kind: "edit", businessId: a, profile: updated }));
    expect(value(await service.workspace()).businesses.find((entry) => entry.id === a)?.goals).toEqual(updated.goals);
  });
  it("動画の計測時刻にかかわらず同日の目標指標をホームで優先する", async () => {
    const { a, service, observe } = await setup();
    const clip = { ...row, format: "動画" as const, period: "期間" as const,
      start: "2026-10-21T08:00:00.000+09:00", end: "2026-10-21T09:00:00.000+09:00" };
    value(await observe(a, row, { ...clip, metric: "再生" }, { ...clip, metric: "登録" }));
    const highlights = value(await service.attention()).find((item) => item.id === a)!.highlights;
    expect(highlights[0]?.metric).toBe(row.metric);
  });
  it("同じ文言でも別商品の提案を残し、同じ系列への重複だけを抑える", async () => {
    const { a, service, observe } = await setup();
    const signals = (subject: string) => {
      const download = { ...row, subject };
      const view = { ...download, metric: "有料閲覧", value: 6 };
      return [download, { ...download, end: "2026-10-22", value: 5 }, view, { ...view, end: "2026-10-22" }];
    };
    value(await observe(a, ...signals("商品 A"), ...signals("商品 B")));
    const pending = async () => value(await service.workspace()).experiments;
    expect(await pending()).toHaveLength(2);
    value(await observe(a, ...signals("商品 C")));
    expect(new Set((await pending()).map((p) => p.seriesKey))).toEqual(
      new Set(["商品 A", "商品 B", "商品 C"].map((subject) => seriesKey(signals(subject)[2]!))),
    );
    for (const subject of ["記事 A", "記事 B"]) {
      value(await service.execute({ kind: "experiment", businessId: a, fromReview: true, experiment: {
        change: "配置", baseline: "記事の公開前", hypothesis: "反応", stop: "停止", metric: row.metric,
        seriesKey: seriesKey({ ...row, subject }), performedAt: null, checkAt: null,
      } }));
    }
    expect(await pending()).toHaveLength(5);
  });
  it("変化が同じなら提案を繰り返さず、掲載の判断と公開確認と次回の期限を区別する", async () => {
    const { a, b, service, observe, advance } = await setup();
    const view = { ...row, metric: "有料商品の閲覧", value: 6 };
    const next = { ...row, end: "2026-10-22", value: 10 };
    value(await observe(a, row, next));
    value(await observe(b, view, { ...view, end: next.end }));
    expect(value(await service.workspace()).experiments).toHaveLength(0);
    value(await observe(a, view, { ...view, end: next.end }));
    value(await observe(a, { ...next, fetchedAt: "2026-10-22T00:30:00.000Z" }));
    value(await observe(a, { ...row, metric: "再訪", value: 50 }));
    value(await observe(a, { ...next, value: 11, fetchedAt: "2026-10-22T01:00:00.000Z" }));
    const actions = value(await service.workspace()).experiments;
    expect(actions).toHaveLength(1);
    expect(actions[0]!.evidenceKey).not.toContain("出典");
    const experimentId = actions[0]!.id;
    const home = value(await service.attention());
    expect(home.find((x) => x.id === a)).toMatchObject({
      pending: 1,
      highlights: expect.arrayContaining([expect.objectContaining({ metric: "無料取得", delta: 11 })]),
    });
    expect(home.find((x) => x.id === b)?.highlights.map((r) => r.metric)).toEqual(["有料商品の閲覧"]);
    expect(JSON.stringify(home)).not.toContain("仮説");
    const decision = { choice: "掲載" as const, reason: "差を確認", result: "試作済み", minutes: null, nextAt: null };
    const command = { kind: "decide" as const, businessId: a, experimentId, decision, previousId: null, reviewedFor: null, evidence: "閲覧 6 件" };
    expect(await service.execute({ ...command, businessId: b })).toMatchObject({ ok: false });
    value(await service.execute(command));
    expect(await service.execute(command)).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(value(await service.workspace()).experiments[0]).toMatchObject({ pending: false, performedAt: null });
    value(
      await service.execute({
        kind: "publish",
        businessId: a,
        experimentId,
        performedAt: first,
        checkAt: "2026-10-25T00:00:00.000Z",
      }),
    );
    advance(72 * 60);
    expect(value(await service.attention()).find((x) => x.id === a)?.overdue).toBe(1);
    expect(value(await service.attention()).find((x) => x.id === b)?.overdue).toBe(0);
    value(
      await service.execute({ ...command, previousId: value(await service.workspace()).decisions[0]!.id,
        reviewedFor: "2026-10-25T00:00:00.000Z", decision: { ...decision, choice: "見送り" } }),
    );
    value(await observe(a, { ...view, value: 9, fetchedAt: "2026-10-26T00:00:00.000Z" }));
    const reviewed = value(await service.workspace());
    expect(reviewed.decisions[0]!.evidence).toBe("閲覧 6 件");
    expect(reviewed.decisions[0]!.reviewedFor).toBe("2026-10-25T00:00:00.000Z");
    expect(reviewed.experiments[0]!.checkAt).toBeNull();
    expect(value(await service.attention()).find((x) => x.id === a)?.overdue).toBe(0);
  });
  it("見送り後に公開済みとして記録できず、掲載の判断後に実施を確認できる", async () => {
    const { a, service } = await setup();
    value(await service.execute({ kind: "experiment", businessId: a, experiment: {
      change: "広告変更", baseline: "基準", hypothesis: "仮説", stop: "停止", metric: "閲覧", performedAt: null, checkAt: null,
    } }));
    const experimentId = value(await service.workspace()).experiments[0]!.id;
    const command = { kind: "decide" as const, businessId: a, experimentId, evidence: "未実施", reviewedFor: null };
    const decision = { choice: "見送り" as const, reason: "延期", result: "保留中", minutes: null, nextAt: null };
    value(await service.execute({ ...command, previousId: null, decision }));
    const publish = { kind: "publish" as const, businessId: a, experimentId, performedAt: first, checkAt: "2026-10-23T00:00:00.000Z" };
    expect(await service.execute(publish)).toMatchObject({ ok: false });
    const previousId = value(await service.workspace()).decisions[0]!.id;
    value(await service.execute({ ...command, previousId, decision: { ...decision, choice: "掲載" } }));
    value(await service.execute(publish));
  });
  it("依頼を別事業へ移さず、二重起動と取消後の報告を拒否し、報告の途絶を再実行しない", async () => {
    const { database, a, b, service, jobs, start, advance } = await setup();
    database.exec(
      "INSERT INTO tasks(id,title,description,status,created_at,updated_at) VALUES('t','試作','','todo','2026','2026')",
    );
    const link = { kind: "link" as const, taskId: "t", businessId: a, experimentId: null, assignee: "制作" };
    value(await service.execute(link));
    value(await service.execute({ ...link, assignee: "変更先" }));
    expect(value(await service.workspace()).links[0]?.assignee).toBe("変更先");
    value(await service.execute({ kind: "unlink", taskId: "t", businessId: a }));
    expect(value(await service.workspace()).links).toHaveLength(0);
    value(await service.execute(link));
    expect(await service.execute({ ...link, businessId: b })).toMatchObject({ ok: false });
    const request = {
      taskId: "t",
      repositoryId: "shared",
      provider: "codex" as const,
      executionMode: "new_worktree" as const,
      brief: { businessId: a, requestId: randomUUID(), materials: "見本", operation: "制作のみ" as const, request: "試作" },
    };
    expect(await jobs.createAgentJob({ ...request, brief: { ...request.brief, businessId: b } })).toMatchObject({
      ok: false,
    });
    database.exec("INSERT INTO task_repositories(task_id,repository_id,role,created_at) VALUES ('t','other','work','2026')");
    expect(await jobs.createAgentJob(request)).toMatchObject({ ok: false });
    database.exec("DELETE FROM task_repositories WHERE task_id='t'");
    value(await jobs.createAgentJob(request));
    expect(await service.execute({ kind: "unlink", taskId: "t", businessId: a })).toMatchObject({ ok: false });
    expect(value(await service.workspace("summary")).attempts[0]?.taskId).toBe("t");
    expect(await jobs.createAgentJob(request)).toMatchObject({ ok: false });
    expect(value(await jobs.claim("old"))).toBeNull();
    const firstJob = await start();
    value(await service.progress(firstJob.jobId, firstJob.leaseToken, "試作中"));
    expect(value(await service.workspace()).attempts[0]).toMatchObject({ summary: "試作中", leaseToken: null });
    value(await jobs.cancel(firstJob.jobId));
    expect(await service.progress(firstJob.jobId, firstJob.leaseToken, "遅い進捗")).toMatchObject({ ok: false });
    expect(
      await jobs.report(firstJob.jobId, firstJob.leaseToken, { outcome: "succeeded", summary: "遅い報告", errorCode: null }),
    ).toMatchObject({ ok: false });
    value(
      await jobs.complete(firstJob.jobId, {
        runnerId: "mac",
        leaseToken: firstJob.leaseToken,
        outcome: "canceled",
        summary: "中止",
        errorCode: null,
      }),
    );
    expect(await jobs.createAgentJob(request)).toMatchObject({ ok: false });
    advance(1);
    value(await jobs.createAgentJob({ ...request, brief: { ...request.brief, requestId: randomUUID() } }));
    await start();
    advance(4);
    value(await jobs.runScheduledMaintenance());
    expect(value(await jobs.claim("mac", true))).toBeNull();
    expect(value(await service.workspace()).attempts.map((j) => j.status)).toEqual(["lost", "canceled"]);
    expect(value(await service.attention()).find((x) => x.id === a)?.blocked).toBe(1);
    expect(value(await service.attention()).find((x) => x.id === b)?.blocked).toBe(0);
  });
  it("停止しても定期設定と手動の既存ジョブを残し、新しい予約を止める", async () => {
    const { binding, source, service, jobs, a } = await setup();
    const sourceId = await source();
    const stopped = new D1LifeConsoleRepository(binding, false);
    expect(value(await stopped.enqueueDueSchedules(first))).toBe(0);
    expect(value(await service.workspace()).sources[0]).toMatchObject({ enabled: true, nextRunAt: first, lastJob: null });
    value(await service.execute({ kind: "sync", businessId: a, sourceId }));
    expect(value(await stopped.enqueueDueSchedules(first))).toBe(0);
    expect(value(await jobs.claim("mac", true))?.kind).toBe("business_sync");
  });
  it("事業の中止要求が結果報告に先行しても取得失敗の通知を出さない", async () => {
    const { a, service, source, start, jobs, push, send } = await setup();
    value(await push.save({ endpoint: "https://example.test", keys: { p256dh: "test", auth: "test" } }, first));
    const sourceId = await source();
    value(await service.execute({ kind: "sync", businessId: a, sourceId }));
    const sync = await start();
    value(await jobs.cancel(sync.jobId));
    expect(await service.report({ kind: "business_sync", rows: [row], ...sync })).toMatchObject({ ok: false, error: { code: "invalid_lease" } });
    const failure = { runnerId: "mac", outcome: "failed" as const, summary: "実行権なし", errorCode: "invalid_lease" };
    value(await jobs.complete(sync.jobId, { ...failure, leaseToken: sync.leaseToken }));
    value(await service.maintain());
    expect(send).not.toHaveBeenCalled();
    const snapshot = value(await service.workspace());
    expect(snapshot.sources[0]).toMatchObject({ incident: false, lastSuccess: null, lastJob: { status: "canceled", errorCode: null } });
    expect(snapshot.observations).toHaveLength(0);
    value(await service.execute({ kind: "ask", ids: [a], question: "確認", requestId: randomUUID() }));
    const review = await start();
    value(await jobs.cancel(review.jobId));
    value(await jobs.complete(review.jobId, { ...failure, leaseToken: review.leaseToken }));
    expect(value(await service.workspace()).reviews[0]?.job).toMatchObject({ status: "canceled", errorCode: null });
  });
  it("取得差分が空でも一部だけでも期限と集計待ちをファイル全体から判定する", async () => {
    const { a, service, start, source } = await setup();
    const sourceId = await source();
    const latest = { ...row, end: "2026-10-22", state: "未集計" as const, value: null };
    for (const earlier of [row, row, { ...row, value: 99, fetchedAt: "2026-10-22T01:00:00.000Z" }]) {
      value(await service.execute({ kind: "sync", businessId: a, sourceId }));
      value(await service.report({ kind: "business_sync", ...(await start()), rows: [earlier, latest] }));
      const snapshot = value(await service.workspace());
      expect(snapshot.sources[0]).toMatchObject({ firstDay: row.start, lastDay: latest.end, waiting: true });
      expect(sourceHealth(snapshot.sources[0]!, new Date(first))).toBe("配信元の集計待ち");
      expect(snapshot.observations).toHaveLength(2);
    }
  });
  it("定期と手動を重ねず、遅延を 0 にせず同一障害と復旧を 1 回ずつ通知する", async () => {
    const { a, b, source, service, jobs, start, advance, send, push, observe } = await setup();
    value(await push.save({ endpoint: "https://example.test", keys: { p256dh: "test", auth: "test" } }, first));
    value(await observe(a, { ...row, value: 11 }));
    const sourceId = await source();
    const sync = { kind: "sync" as const, businessId: a, sourceId };
    value(await jobs.runScheduledMaintenance());
    expect(await service.execute(sync)).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await service.execute({ ...sync, businessId: b })).toMatchObject({ ok: false });
    expect(value(await jobs.claim("old"))).toBeNull();
    advance(62);
    expect(value(await service.attention()).find((x) => x.id === a)?.failures).toBe(1);
    value(await jobs.runScheduledMaintenance());
    value(await service.maintain());
    value(await service.maintain());
    const late = value(await service.workspace());
    expect(sourceHealth(late.sources[0]!, new Date(first))).toBe("期限超過");
    expect(late.observations[0]!.value).toBe(11);
    expect(send).toHaveBeenCalledTimes(1);
    value(await service.execute(sync));
    const expired = await start();
    advance(4);
    const report: BusinessReport = {
      kind: "business_sync",
      rows: [{ ...row, fetchedAt: "2026-10-22T02:00:00.000Z" }],
      ...expired,
    };
    expect(await service.report(report)).toMatchObject({ ok: false, error: { code: "invalid_lease" } });
    value(await jobs.runScheduledMaintenance());
    const valid = await start();
    value(await service.report({ ...report, ...valid }));
    expect(await service.report({ ...report, ...valid })).toMatchObject({ ok: false });
    value(await service.maintain());
    expect(send).toHaveBeenCalledTimes(1);
    const stale = value(await service.workspace());
    expect(stale.sources[0]!).toMatchObject({ incident: true, recoveredAt: null });
    expect(sourceHealth(stale.sources[0]!, new Date(first))).toBe("期限超過");
    value(await service.execute(sync));
    const updated = await start();
    value(await service.report({ ...report, ...updated, rows: [{ ...row, end: "2026-10-22" }] }));
    expect(sourceHealth(value(await service.workspace()).sources[0]!, new Date(first))).toBe("復旧");
    expect(value(await service.attention()).find((x) => x.id === a)?.failures).toBe(0);
    value(await service.maintain());
    value(await service.maintain());
    expect(send).toHaveBeenCalledTimes(2);
    expect(value(await service.workspace()).sources[0]!.recoveredAt).not.toBeNull();
    expect(JSON.stringify(send.mock.calls)).not.toMatch(/架空|販売先|円/u);
    expect(value(await service.workspace()).observations[0]!.value).toBe(0);
  });
  it("通知が失敗した端末だけを再試行し、停止中の取得元は新たな障害にしない", async () => {
    const { a, service, source, push, send, jobs, advance } = await setup();
    for (const endpoint of ["https://a.test", "https://b.test"])
      value(await push.save({ endpoint, keys: { p256dh: "test", auth: "test" } }, first));
    const sourceId = await source();
    value(await jobs.runScheduledMaintenance());
    advance(62);
    send.mockResolvedValueOnce({ ok: false, error: { code: "upstream_error" } });
    expect(await service.maintain()).toMatchObject({ ok: false });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]![1].tag).toContain(sourceId);
    advance(2);
    value(await service.maintain());
    value(await service.maintain());
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[2]![0].endpoint).toBe(send.mock.calls[0]![0].endpoint);
    value(await service.execute({ kind: "source", businessId: a, sourceId, name: "停止",
      settings: { enabled: false, notify: true, nextRunAt: first, interval: "daily", graceHours: 1 } }));
    value(await jobs.runScheduledMaintenance());
    expect(sourceHealth(value(await service.workspace()).sources[0]!, new Date(first))).toBe("停止中");
    expect(value(await service.attention()).find((x) => x.id === a)?.failures).toBe(0);
  });
  it("同じ取得系列の範囲と確認状態を訂正済み実績から復元し、他の対象を混ぜない", async () => {
    const { a, service, source, start, observe } = await setup();
    const sourceId = await source();
    const sync = async (rows: Observation[]) => {
      value(await service.execute({ kind: "sync", sourceId, businessId: a }));
      value(await service.report({ kind: "business_sync", ...(await start()), rows }));
    };
    const daily = { ...row, period: "日別" as const, start: row.end };
    value(await observe(a, { ...daily, subject: "別の店", start: "2026-10-01", end: "2026-10-01" }));
    await sync([daily]);
    const next = { ...daily, start: "2026-10-23", end: "2026-10-23" };
    await sync([next]);
    await sync([{ ...next, state: "未確認", value: null, fetchedAt: "2026-10-01T00:00:00Z" }]);
    expect(value(await service.workspace()).sources[0]).toMatchObject({
      firstDay: daily.start, lastDay: next.end, waiting: false, gaps: expect.stringContaining("見本 無料取得 2026-10-22"),
    });
  });
  it("委任した対象の更新だけを分析し、同じ実績や選択範囲外の回答を受け付けない", async () => {
    const { a, b, service, jobs, source, start, observe } = await setup();
    value(await observe(b, { ...row, subject: "対象外の商品" }));
    value(await service.execute({ kind: "edit", businessId: a, profile: { ...profile, delegateReview: true } }));
    const sourceId = await source();
    value(await jobs.runScheduledMaintenance());
    value(await service.report({ kind: "business_sync", ...(await start()), rows: [row] }));
    const review = await start();
    const request = value(await service.workspace()).reviews[0]!.request;
    expect(request.scope.map((s) => s.id)).toEqual([a]);
    expect(JSON.stringify(request)).not.toContain("対象外の商品");
    const key = seriesKey(row);
    expect(request.scope[0]!.series).toEqual([{ metric: row.metric, key }]);
    const proposal = { businessId: b, change: "配置", hypothesis: "反応", metric: row.metric, seriesKey: key, baseline: "比較", stop: "低下" };
    expect(
      await service.report({ kind: "business_review", ...review, response: { answer: "参考", proposals: [proposal] } }),
    ).toMatchObject({ ok: false });
    expect(await service.report({
      kind: "business_review",
      ...review,
      response: { answer: "参考", proposals: [{ ...proposal, businessId: a, seriesKey: seriesKey({ ...row, subject: "別の商品" }) }] },
    })).toMatchObject({ ok: false, error: { code: "validation_error" } });
    expect(await service.report({
      kind: "business_review",
      ...review,
      response: { answer: "参考", proposals: [{ ...proposal, businessId: a, seriesKey: undefined }] },
    })).toMatchObject({ ok: false, error: { code: "validation_error" } });
    value(
      await service.report({
        kind: "business_review",
        ...review,
        response: { answer: "提案", proposals: [{ ...proposal, businessId: a }] },
      }),
    );
    expect(value(await service.workspace()).experiments).toMatchObject([{ businessId: a, change: "配置", seriesKey: key, pending: true }]);
    expect(value(await service.attention()).find((x) => x.id === a)?.decisionTitle).toBe("配置");
    value(await service.execute({ kind: "sync", sourceId, businessId: a }));
    value(await service.report({ kind: "business_sync", ...(await start()), rows: [row] }));
    expect(value(await jobs.claim("mac", true))).toBeNull();
    value(await service.execute({ kind: "ask", ids: [a, b], question: "今週の変化", requestId: randomUUID() }));
    const chat = value(await service.workspace()).reviews.find((r) => !r.request.automatic)!;
    expect(chat.request.scope).toHaveLength(2);
    expect(chat.request.previous).toEqual([]);
  });
  it("ホームが取得と複数事業の相談を対象ごとに完了まで数える", async () => {
    const { a, b, service, source, jobs, start } = await setup();
    const running = async () => {
      const items = value(await service.attention());
      return [a, b].map((id) => items.find((item) => item.id === id)?.running);
    };
    await source();
    value(await jobs.runScheduledMaintenance());
    expect(await running()).toEqual([1, 0]);
    const sync = await start();
    expect(await running()).toEqual([1, 0]);
    value(await service.report({ kind: "business_sync", ...sync, rows: [row] }));
    expect(await running()).toEqual([0, 0]);
    value(await service.execute({ kind: "ask", ids: [b, a], question: "今週の変化", requestId: randomUUID() }));
    expect(await running()).toEqual([1, 1]);
    value(await service.report({ kind: "business_review", ...(await start()), response: { answer: "現状維持", proposals: [] } }));
    expect(await running()).toEqual([0, 0]);
  });
  it.each(["done", "succeeded"])("過去の lost は完了や次の成功後に分析を止めない %s", async (resolved) => {
    const { a, service, database, source, jobs, start } = await setup();
    value(await service.execute({ kind: "edit", businessId: a, profile: { ...profile, delegateReview: true } }));
    database.exec("INSERT INTO tasks(id,title,description,status,created_at,updated_at) VALUES('old','試作','','todo','2026','2026')");
    value(await service.execute({ kind: "link", taskId: "old", businessId: a, experimentId: null, assignee: "制作" }));
    const attempt = (status: string) => database.prepare("INSERT INTO jobs(id,task_id,kind,status,idempotency_key,payload_json,attempt,created_at,updated_at) VALUES (?,'old','agent',?,?,'{}',1,?,?)").run(randomUUID(), status, randomUUID(), first, first);
    attempt("lost");
    const blocked = async () => value(await service.attention()).find((x) => x.id === a)?.blocked;
    expect(await blocked()).toBe(1);
    if (resolved === "done") database.exec("UPDATE tasks SET status='done' WHERE id='old'");
    else attempt("succeeded");
    expect(await blocked()).toBe(0);
    await source();
    value(await jobs.runScheduledMaintenance());
    value(await service.report({ kind: "business_sync", ...(await start()), rows: [row] }));
    expect(value(await service.workspace()).reviews[0]?.request.automatic).toBe(true);
  });
  it.each(["doing", "failed", "skipped_precondition", "lost"])("作業中か停止中なら委任済みでも追加の分析を予約しない %s", async (state) => {
    const { a, source, service, jobs, start, database } = await setup();
    value(await service.execute({ kind: "edit", businessId: a, profile: { ...profile, delegateReview: true } }));
    database.exec(
      "INSERT INTO tasks(id,title,description,status,created_at,updated_at) VALUES('working','試作','','doing','2026','2026')",
    );
    value(
      await service.execute({ kind: "link", taskId: "working", businessId: a, experimentId: null, assignee: "制作担当" }),
    );
    if (state !== "doing") {
      database.exec("UPDATE tasks SET status='todo' WHERE id='working'");
      database.prepare("INSERT INTO jobs(id,task_id,kind,status,idempotency_key,payload_json,attempt,created_at,updated_at) VALUES ('job','working','agent',?,'job','{}',1,?,?)").run(state, first, first);
      expect(value(await service.attention()).find((x) => x.id === a)?.blocked).toBe(1);
    }
    await source();
    value(await jobs.runScheduledMaintenance());
    value(await service.report({ kind: "business_sync", ...(await start()), rows: [row] }));
    expect(value(await jobs.claim("mac", true))).toBeNull();
  });
  it("翌週の判断を保存すると前回の期限だけが解消し、別事業の期限と判断履歴は残る", async () => {
    const { a, b, service, advance } = await setup();
    const weekly = (businessId: string, nextAt: string) => service.execute({
      kind: "weekly",
      businessId,
      baseline: "今週の成果",
      decision: { choice: "継続", minutes: 30, nextAt, result: "成果あり", reason: "再評価" },
    });
    const due = "2026-10-29T00:00:00.000Z";
    value(await weekly(a, due));
    value(await weekly(b, due));
    const current = value(await service.workspace());
    const experimentId = current.experiments.find((x) => x.businessId === a)!.id;
    expect(await service.execute({
      kind: "decide", businessId: a, experimentId, reviewedFor: due, evidence: "集計",
      previousId: current.decisions.find((d) => d.experimentId === experimentId)!.id,
      decision: { choice: "保留", nextAt: null, result: "先週分", reason: "確認中", minutes: null },
    })).toMatchObject({ ok: false, error: { code: "conflict" } });
    advance(7 * 24 * 60);
    value(await weekly(a, "2026-11-05T00:00:00.000Z"));
    const attention = value(await service.attention());
    expect(attention.find((x) => x.id === a)?.overdue).toBe(0);
    expect(attention.find((x) => x.id === b)?.overdue).toBe(1);
    expect(value(await service.workspace()).decisions.filter((d) => d.nextAt === due)).toHaveLength(2);
  });
  it("複数の集計対象に一致する目標から週次の継続を勧めない", async () => {
    const { a, service, observe } = await setup();
    const increase = { ...row, end: "2026-10-22", value: 15 };
    value(await observe(a, row, increase, { ...row, subject: "全体" }, { ...increase, subject: "全体" }));
    const workspace = value(await service.workspace());
    expect(weeklyReview(workspace, workspace.businesses.find((b) => b.id === a)!, new Date(first)).plan).toBe("保留");
  });
  it("週次では費用の増加を成果とせず、前回の配分と直近の目標指標を照合する", async () => {
    const { a, service, observe } = await setup();
    const cost = { ...row, metric: "制作費", unit: "円", value: 200 };
    value(await observe(a, cost, { ...cost, end: "2026-10-22", value: 500 }));
    const current = async () => {
      const w = value(await service.workspace());
      return weeklyReview(
        w,
        w.businesses.find((b) => b.id === a)!,
        new Date(first),
      );
    };
    const initial = await current();
    expect(initial.plan).toBe("保留");
    value(
      await service.execute({
        kind: "weekly",
        businessId: a,
        baseline: initial.evidence,
        decision: {
          choice: "保留",
          minutes: 15,
          nextAt: "2026-10-29T00:00:00.000Z",
          result: "費用だけ判明",
          reason: "確認する",
        },
      }),
    );
    value(await observe(a, row, { ...row, end: "2026-10-22", value: 15 }));
    const result = await current();
    expect(result.plan).toBe("継続");
    expect(result.previous?.minutes).toBe(15);
    expect(result.evidence).toContain("前回差 +15 件");
    expect(result.evidence).toContain("費用だけ判明");
  });
  it("開発用の本人・共有・未認証・runner の経路を分け、リクエストログに入力を出さない", async () => {
    const { binding } = await setup();
    const share = "ab".repeat(32);
    const env = {
      DB: binding,
      APP_ENV: "development",
      PHOTO_UPLOAD_MODE: "worker",
      HEALTH_SHARE_TOKEN: share,
      RUNNER_TOKEN: "demo-runner",
    };
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const owner = { "Cf-Access-Authenticated-User-Email": "test@example.test" };
    const runner = { Authorization: "Bearer demo-runner" };
    const path = "/api/v1/businesses";
    expect((await app.request(path, {}, env)).status).toBe(403);
    expect((await app.request(path, { headers: runner }, env)).status).toBe(403);
    expect((await app.request("/api/v1/share/" + share + "/businesses", {}, env)).status).toBe(404);
    expect((await app.request(path, { headers: owner }, env)).status).toBe(200);
    const body = {
      method: "POST",
      headers: { "Content-Type": "application/json", ...owner },
      body: JSON.stringify({ kind: "register", profile }),
    };
    expect((await app.request(path, body, env)).status).toBe(200);
    expect((await app.request("/api/v1/runner/businesses/report", body, env)).status).toBe(401);
    expect(
      (await app.request("/api/v1/runner/businesses/report", { ...body, headers: { ...body.headers, ...runner } }, env))
        .status,
    ).toBe(400);
    const logs = JSON.stringify([...info.mock.calls, ...warn.mock.calls]);
    expect(logs).not.toContain(profile.name);
    expect(logs).not.toContain(share);
    expect(logs).not.toContain("demo-runner");
  });
});
