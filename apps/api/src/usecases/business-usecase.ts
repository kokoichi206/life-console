import type { BusinessRepository } from "@api/repositories/business-repository";
import type { LifeConsoleRepository } from "@api/repositories/life-console-repository";
import type { PushSubscriptionRepository } from "@api/repositories/push-subscription-repository";
import type { WebPushRepository } from "@api/repositories/web-push-repository";
import {
  blockedBusinessAttempts,
  comparisonSuggestions,
  dayAfter,
  metricSeries,
  observationKey,
  seriesKey,
  proposalKey,
  planImport,
  sourceIncident,
  weeklyReview,
  type BusinessCommand,
  type BusinessReport,
  type Observation,
  type ReviewRequest,
} from "@life-console/contracts";
import { err, ok, type Result } from "@life-console/core";

import { appError, type AppError } from "../shared/app-error";
import type { Clock } from "../shared/clock";
import type { IdGenerator } from "../shared/id-generator";

const coverage = (rows: Observation[]) => {
  const gaps: string[] = [];
  for (const { history, latest } of metricSeries(rows)) {
    if (latest.period !== "日別") continue;
    for (let i = 1; i < history.length; i++) {
      const start = dayAfter(history[i]!.end, 1);
      const end = dayAfter(history[i - 1]!.start, -1);
      if (start <= end) gaps.push(`${latest.provider} / ${latest.subject} ${latest.metric} ${start}〜${end}`);
    }
  }
  return {
    firstDay: rows.map((r) => r.start).sort()[0]!,
    lastDay: rows
      .map((r) => r.end)
      .sort()
      .at(-1)!,
    gaps: [...new Set(gaps)].join("、"),
    waiting: metricSeries(rows).some((s) => ["未確認", "未集計", "途中", "暫定"].includes(s.latest.state)),
  };
};

export const createBusinessUsecase = (
  repository: BusinessRepository,
  jobs: LifeConsoleRepository,
  clock: Clock,
  ids: IdGenerator,
  push: WebPushRepository | null,
  subscriptions: PushSubscriptionRepository,
  enabled: boolean,
) => {
  const disabled = appError.skippedPrecondition("対応する runner を準備して事業ジョブを有効にしてください。");
  const prepareReview = async (
    scopeIds: string[],
    question: string,
    updates?: Observation[],
  ): Promise<Result<ReviewRequest | null, AppError>> => {
    if (!enabled) return err(disabled);
    const snapshot = await repository.workspace();
    if (!snapshot.ok) return snapshot;
    const workspace = snapshot.value;
    const automatic = updates !== undefined;
    if (updates) workspace.observations = updates.map((row) => ({ ...row, businessId: scopeIds[0]!, valueChangedAt: null }));
    const selected = workspace.businesses.filter((b) => scopeIds.includes(b.id));
    if (selected.length !== scopeIds.length) return err(appError.validation("相談する事業を確認してください。"));
    const scope = selected.map((b) => {
      const { evidence, series } = weeklyReview(workspace, b, clock.now());
      return {
        id: b.id,
        name: b.name,
        evidence,
        series: series.map(({ latest }) => ({ metric: latest.metric, key: seriesKey(latest) })),
      };
    });
    const history = workspace.reviews.filter(
      (r) => r.request.scope.length === scope.length && r.request.scope.every((s) => scopeIds.includes(s.id)),
    );
    if (automatic) {
      if (!selected[0]!.delegateReview || history.some((r) => ["queued", "claimed", "running"].includes(r.job.status)))
        return ok(null);
      if (
        workspace.links.some(
          (t) => {
            if (!scopeIds.includes(t.businessId) || t.status === "done" || t.status === "canceled") return false;
            const latest = workspace.attempts.find((j) => j.taskId === t.taskId);
            return t.status === "doing" || (!!latest && ["queued", "claimed", "running", ...blockedBusinessAttempts].includes(latest.status));
          },
        )
      )
        return ok(null);
    }
    const previous = history
      .flatMap((r) => (r.response ? [{ question: r.request.question, answer: r.response.answer }] : []))
      .slice(0, 3)
      .reverse();
    return ok({ scope, question, automatic, previous });
  };

  const observe = async (
    businessId: string,
    rows: Observation[],
    now: string,
    claim?: { sourceId: string; report: BusinessReport },
  ): Promise<Result<void, AppError>> => {
    const profile = await repository.profile(businessId);
    if (!profile.ok) return profile;
    if (!profile.value) return err(appError.notFound("事業が見つかりません。"));
    const existing = await repository.observations(businessId);
    if (!existing.ok) return existing;
    const plan = planImport(existing.value, rows);
    if (plan.conflicts)
      return err(appError.conflict("同じ実績の更新元か、同じ取得時刻の値が一致しません。出典を確認してください。"));
    const combined = new Map<string, Observation>(existing.value.map((r) => [observationKey(r), r]));
    const changed = new Set<string>();
    for (const row of plan.rows) {
      const key = observationKey(row);
      const before = combined.get(key);
      if (!before || before.state !== row.state || before.value !== row.value) changed.add(seriesKey(row));
      combined.set(key, row);
    }
    const proposals = changed.size ? comparisonSuggestions([...combined.values()], changed) : [];
    const reported = new Set(rows.map(seriesKey));
    const receipt = claim ? { ...claim, ...coverage([...combined.values()].filter((r) => reported.has(seriesKey(r)))) } : undefined;
    let review;
    if (claim && changed.size && enabled && profile.value.delegateReview) {
      const planned = await prepareReview(
        [businessId],
        "前回差、未確認点、進行中の作業を照合し、次に試す変更と見送り条件を提案してください。",
        [...combined.values()],
      );
      if (!planned.ok) return planned;
      if (planned.value) review = { id: ids.create(), request: planned.value };
    }
    if (!claim && !plan.rows.length) return ok(undefined);
    return repository.saveObservations(
      businessId,
      { previous: profile.value.observationRevision, next: ids.create() },
      plan.rows,
      now,
      receipt,
      proposals.map((p) => ({ ...p, id: ids.create(), performedAt: null, checkAt: null })),
      review,
    );
  };

  return {
    workspace: repository.workspace,
    progress: (id: string, token: string, summary: string) =>
      repository.progress(id, token, summary, clock.now().toISOString()),
    async attention() {
      const sources = await repository.sources();
      if (!sources.ok) return sources;
      const now = clock.now();
      return repository.attention(now.toISOString(), sources.value.filter((s) => sourceIncident(s, now)));
    },
    async execute(input: BusinessCommand): Promise<Result<{ id: string } | void, AppError>> {
      const now = clock.now().toISOString();
      if (input.kind === "observe") return observe(input.businessId, input.rows, now);
      const id = ids.create();
      if ("businessId" in input) {
        const business = await repository.profile(input.businessId);
        if (!business.ok) return business;
        if (!business.value) return err(appError.notFound("事業が見つかりません。"));
      }
      switch (input.kind) {
        case "register": {
          if (input.profile.goals.some((goal) => goal.sourceId))
            return err(appError.validation("取得元は事業の登録後に選択してください。"));
          const result = await repository.register(id, input.profile, now);
          return result.ok ? ok({ id }) : result;
        }
        case "edit":
          return repository.edit(input.businessId, input.profile, now);
        case "goal":
          return repository.goal(input.month, input.yen);
        case "close":
          return repository.close(input.businessId, input.month, input.closing);
        case "experiment":
          if (input.experiment.performedAt && input.experiment.performedAt > now)
            return err(appError.validation("実施日時は確認済みの時刻を入力してください。"));
          return repository.experiment(id, input.businessId, input.experiment, now, input.fromReview ? proposalKey(input.experiment) : null);
        case "weekly":
          return repository.weekly(input.businessId, id, ids.create(), input.decision, input.baseline, now);
        case "decide":
          return repository.decide(id, input, now);
        case "publish":
          if (input.performedAt > now || input.checkAt <= input.performedAt)
            return err(appError.validation("確認済みの実施日時とその後の確認日時を指定してください。"));
          return repository.publish(input);
        case "link":
          return repository.link(input);
        case "unlink":
          return repository.unlink(input);
        case "ask": {
          const request = await prepareReview(input.ids, input.question);
          if (!request.ok) return request;
          const queued = await jobs.createJob({
            id,
            kind: "business_review",
            payloadJson: JSON.stringify(request.value),
            idempotencyKey: "business-review:" + input.requestId,
            now,
          });
          return queued.ok ? ok(undefined) : queued;
        }
        case "source": {
          if (input.settings.enabled && !enabled) return err(disabled);
          if (input.sourceId) {
            const found = await repository.source(input.businessId, input.sourceId);
            if (!found.ok) return found;
            if (!found.value) return err(appError.notFound("取得元が見つかりません。"));
          }
          const saved = await repository.saveSource(id, input, now);
          return saved.ok ? ok({ id: input.sourceId ?? id }) : saved;
        }
        case "sync": {
          if (!enabled) return err(disabled);
          const found = await repository.source(input.businessId, input.sourceId);
          if (!found.ok) return found;
          if (!found.value) return err(appError.notFound("取得元が見つかりません。"));
          const schedule = found.value.schedules;
          const queued = await jobs.createJob({
            id,
            scheduleId: schedule.id,
            kind: "business_sync",
            idempotencyKey: `business-sync:${id}`,
            payloadJson: schedule.payloadJson,
            deadlineAt: new Date(Date.parse(now) + schedule.deadlineSeconds * 1000).toISOString(),
            now,
          });
          return queued.ok ? ok({ id }) : queued;
        }
      }
    },
    async report(report: BusinessReport): Promise<Result<void, AppError>> {
      const now = clock.now().toISOString();
      const execution = await repository.execution(report, now);
      if (!execution.ok) return execution;
      if (!execution.value) return err(appError.invalidLease());
      if (report.kind === "business_review") {
        const { scope, automatic } = JSON.parse(execution.value.payload) as ReviewRequest;
        for (const p of report.response.proposals) {
          const target = scope.find((s) => s.id === p.businessId);
          if (!target) return err(appError.validation("相談の対象外の事業です。"));
          const matches = target.series.filter((s) => s.metric === p.metric);
          if (p.seriesKey ? !matches.some((s) => s.key === p.seriesKey) : matches.length > 0)
            return err(appError.validation("提案の評価指標と相談時の集計対象が一致しません。"));
        }
        const pending = automatic
          ? report.response.proposals.map((p) => ({
              ...p,
              id: ids.create(),
              performedAt: null,
              checkAt: null,
              evidenceKey: proposalKey(p),
            }))
          : [];
        return repository.saveReply(report, report.response, now, pending);
      }
      const { businessId, sourceId } = JSON.parse(execution.value.payload) as { businessId: string; sourceId: string };
      if (report.rows.some((row) => row.format !== "販売") || sourceId !== execution.value.scheduleId)
        return err(appError.validation("取得元と実績が一致しません。"));
      return observe(businessId, report.rows, now, { sourceId, report });
    },
    async maintain(): Promise<Result<void, AppError>> {
      if (!enabled) return ok(undefined);
      const sources = await repository.sources();
      if (!sources.ok) return sources;
      for (const source of sources.value) {
        if (!source.enabled) continue;
        const incident = sourceIncident(source, clock.now());
        if (source.incident === incident || (!incident && source.lastJob?.status !== "succeeded")) continue;
        const reserved = await repository.recordIncident(source.id, incident, clock.now().toISOString());
        if (!reserved.ok) return reserved;
      }
      if (!push) return ok(undefined);
      const deliveries = await repository.deliveries();
      if (!deliveries.ok) return deliveries;
      let failure: AppError | undefined;
      for (const { sourceId, incident, ...target } of deliveries.value) {
        const now = clock.now();
        const claimed = await repository.claimDelivery(sourceId, target.endpoint, incident, now);
        if (!claimed.ok) return claimed;
        if (!claimed.value) continue;
        const sent = await push.send(target, {
          title: "Life Console",
          body: incident ? "実績の取得状況を確認してください。" : "実績の取得が復旧しました。",
          tag: "business-sync-" + sourceId,
        });
        if (!sent.ok) {
          failure ??= sent.error;
          continue;
        }
        const saved = sent.value === "expired"
          ? await subscriptions.remove(target.endpoint)
          : await repository.delivered(sourceId, target.endpoint, now.toISOString());
        if (!saved.ok) return saved;
      }
      return failure ? err(failure) : ok(undefined);
    },
  };
};
