import { blockedBusinessAttempts, metricSeries } from "@life-console/contracts";
import type {
  BusinessAnswer,
  BusinessAttention,
  BusinessCommand,
  BusinessProfile,
  BusinessReport,
  BusinessSource,
  BusinessWorkspace,
  DecisionInput,
  ExperimentInput,
  MonthlyClosing,
  Observation,
  ReviewRequest,
} from "@life-console/contracts";
import { err, ok, safeTry, type Result } from "@life-console/core";
import {
  businesses,
  businessClosings,
  businessDecisionsLog,
  businessDeliveries,
  businessObservations,
  businessReplies,
  businessSources,
  businessTasks,
  experiments,
  jobs,
  portfolioGoals,
  pushSubscriptions,
  repositories,
  schedules,
  tasks,
} from "@life-console/db";
import { and, desc, eq, exists, gt, inArray, isNotNull, isNull, lte, notExists, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { drizzle } from "drizzle-orm/d1";

import { appError, type AppError } from "../shared/app-error";

import { jobColumns, queuedJobSelection } from "./d1-life-console-repository";

const read = async <T>(query: () => Promise<T>): Promise<Result<T, AppError>> => {
  const result = await safeTry(query);
  return result.ok ? result : err(appError.storage(result.error));
};
const changed = async (query: Promise<D1Result>): Promise<Result<void, AppError>> => {
  const result = await read(() => query);
  if (!result.ok) return result;
  return result.value.meta.changes ? ok(undefined) : err(appError.conflict("登録済みか、指定した事業の対象がありません。"));
};
const publicJob = { ...jobColumns, leaseToken: sql<null>`null`.as("hidden_lease") };
const active = ["queued", "claimed", "running", "waiting_for_user"] as const;
const observation = businessObservations;

export const createBusinessRepository = (database: D1Database) => {
  const db = drizzle(database);
  const validExecution = (report: BusinessReport, now: string) =>
    and(
      eq(jobs.id, report.jobId),
      eq(jobs.kind, report.kind),
      eq(jobs.status, "running"),
      eq(jobs.leaseToken, report.leaseToken),
      isNull(jobs.cancelRequestedAt),
      gt(jobs.leaseExpiresAt, now),
    );
  const validReport = (report: BusinessReport, now: string) =>
    exists(db.select({ id: jobs.id }).from(jobs).where(validExecution(report, now)));
  const finished = (report: BusinessReport, now: string, condition?: SQL) =>
    db
      .update(jobs)
      .set({
        status: "succeeded",
        updatedAt: now,
        finishedAt: now,
        summary: report.kind === "business_sync" ? "事業の実績を取得しました。" : "事業の分析を保存しました。",
        leaseExpiresAt: null,
        errorCode: null,
      })
      .where(and(validExecution(report, now), condition));
  const writeBatch = async (
    statements: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
    leased = false,
  ): Promise<Result<void, AppError>> => {
    const result = await read(() => db.batch(statements));
    if (!result.ok) return result;
    if (leased && !result.value.at(-1).meta.changes) return err(appError.invalidLease());
    return ok(undefined);
  };
  const pendingProposal = (
    businessId: string,
    proposal: ExperimentInput & { id: string; evidenceKey: string },
    now: string,
    authorized: SQL,
  ) =>
    db
      .insert(experiments)
      .select(
        db
          .select({
            id: sql`${proposal.id}`.as("id"),
            businessId: sql`${businessId}`.as("business_id"),
            hypothesis: sql`${proposal.hypothesis}`.as("hypothesis"),
            change: sql`${proposal.change}`.as("change"),
            baseline: sql`${proposal.baseline}`.as("baseline"),
            metric: sql`${proposal.metric}`.as("metric"),
            seriesKey: sql`${proposal.seriesKey ?? null}`.as("series_key"),
            stop: sql`${proposal.stop}`.as("stop"),
            performedAt: sql`null`.as("performed_at"),
            checkAt: sql`${proposal.checkAt}`.as("check_at"),
            pending: sql`1`.as("pending"),
            evidenceKey: sql`${proposal.evidenceKey}`.as("evidence_key"),
            createdAt: sql`${now}`.as("created_at"),
          })
          .from(sql`(select 1)`)
          .where(authorized),
      )
      .onConflictDoNothing();
  const matchingExperiment = (businessId: string, id: string) =>
    and(eq(experiments.businessId, businessId), eq(experiments.id, id));
  const weeklyIds = db.select({ id: businessDecisionsLog.experimentId })
    .from(businessDecisionsLog).where(isNotNull(businessDecisionsLog.minutes));
  const latestDecision = (experimentId: string, column: typeof businessDecisionsLog.id | typeof businessDecisionsLog.choice) =>
    db.select({ value: column }).from(businessDecisionsLog)
      .where(eq(businessDecisionsLog.experimentId, experimentId))
      .orderBy(desc(businessDecisionsLog.createdAt), sql`rowid desc`).limit(1);
  const repositoryExists = (id: string | null) => id === null
    ? sql`1`
    : exists(db.select({ id: repositories.id }).from(repositories).where(eq(repositories.id, id)));
  const sources = (): Promise<Result<BusinessSource[], AppError>> =>
    read(async () => {
      const configs = await db
        .select({
          source: businessSources,
          name: schedules.name,
          interval: schedules.interval,
          enabled: schedules.enabled,
          nextRunAt: schedules.nextRunAt,
          seconds: schedules.deadlineSeconds,
        })
        .from(businessSources)
        .innerJoin(schedules, eq(schedules.id, businessSources.id))
        .all();
      if (configs.length === 0) return [];
      const last = await db
        .select({ ...publicJob, scheduleId: jobs.scheduleId })
        .from(jobs)
        .where(
          inArray(
            jobs.id,
            db.select({ id: sql<string>`(select j.id from ${jobs} as j where j.schedule_id=${businessSources}.id
              and j.kind='business_sync' order by j.created_at desc, j.rowid desc limit 1)` }).from(businessSources),
          ),
        )
        .all();
      return configs.map(({ source, seconds, ...schedule }) => ({
        ...source,
        ...schedule,
        graceHours: seconds / 3600,
        lastJob: last.find((job) => job.scheduleId === source.id) ?? null,
      }));
    });
  return {
    sources,
    async workspace(history: "all" | "summary" = "all"): Promise<Result<BusinessWorkspace, AppError>> {
      const configured = await sources();
      if (!configured.ok) return configured;
      return read(async () => {
        const [profiles, goals, observations, closings, actions, decisions, links, attempts, reviews] = await Promise.all([
          db.select({
            id: businesses.id, name: businesses.name, repositoryId: businesses.repositoryId,
            policy: businesses.policy, goals: businesses.goals, delegateReview: businesses.delegateReview,
            createdAt: businesses.createdAt, updatedAt: businesses.updatedAt,
          }).from(businesses).orderBy(businesses.createdAt).all(),
          db.select().from(portfolioGoals).all(),
          db.select().from(observation).orderBy(desc(observation.end), desc(observation.fetchedAt)).all(),
          db.select().from(businessClosings).all(),
          db.select().from(experiments).orderBy(desc(experiments.createdAt)).all(),
          db.select().from(businessDecisionsLog).orderBy(desc(businessDecisionsLog.createdAt), sql`rowid desc`).all(),
          db
            .select({
              businessId: businessTasks.businessId,
              experimentId: businessTasks.experimentId,
              taskId: tasks.id,
              assignee: businessTasks.assignee,
              title: tasks.title,
              status: tasks.status,
              dueAt: tasks.dueAt,
            })
            .from(businessTasks)
            .innerJoin(tasks, eq(tasks.id, businessTasks.taskId))
            .all(),
          db
            .select(publicJob)
            .from(jobs)
            .innerJoin(businessTasks, eq(jobs.taskId, businessTasks.taskId))
            .where(and(eq(jobs.kind, "agent"), history === "summary"
              ? inArray(jobs.id, db.select({ id: sql<string>`(select j.id from ${jobs} as j where j.task_id=${businessTasks}.task_id
                and j.kind='agent' order by j.created_at desc, j.rowid desc limit 1)` }).from(businessTasks))
              : undefined))
            .orderBy(desc(jobs.createdAt), sql`jobs.rowid desc`)
            .all(),
          db
            .select({ ...publicJob, reply: businessReplies.responseJson })
            .from(jobs)
            .leftJoin(businessReplies, eq(jobs.id, businessReplies.jobId))
            .where(and(eq(jobs.kind, "business_review"), history === "summary" ? inArray(jobs.status, active) : undefined))
            .orderBy(desc(jobs.createdAt), sql`jobs.rowid desc`)
            .all(),
        ]);
        return {
          businesses: profiles,
          goals,
          observations,
          closings,
          experiments: actions,
          decisions,
          links,
          attempts,
          sources: configured.value,
          reviews: reviews.map(({ reply, ...job }) => ({
            job: { ...job, payloadJson: "{}" },
            request: JSON.parse(job.payloadJson) as ReviewRequest,
            response: reply === null ? null : (JSON.parse(reply) as BusinessAnswer),
          })),
        };
      });
    },
    attention: (now: string, incidents: BusinessSource[]): Promise<Result<BusinessAttention[], AppError>> =>
      read(async () => {
        // ホームでは各系列の前回差に必要な 2 回分だけを読み、施策や判断の全文を返さない。
        const ranked = db
          .select({
            rowId: sql<number>`rowid`.as("observation_rowid"),
            rank: sql<number>`row_number() over (partition by ${observation.businessId}, ${observation.provider},
            ${observation.subject}, ${observation.metric}, ${observation.unit}, ${observation.period}
            order by ${observation.end} desc, ${observation.start} desc)`.as("position"),
          })
          .from(observation)
          .as("ranked");
        const recent = await db
          .select()
          .from(observation)
          .where(inArray(sql`rowid`, db.select({ id: ranked.rowId }).from(ranked).where(lte(ranked.rank, 2))))
          .all();
        const summary = await db
          .select({
            id: businesses.id,
            name: businesses.name,
            goals: businesses.goals,
            pending: sql<number>`count(case when ${experiments.pending}=1 and (${experiments.checkAt} is null or ${experiments.checkAt}>${now}) then 1 end)`,
            overdue: sql<number>`count(case when ${experiments.checkAt}<=${now} then 1 end)`,
            running: sql<number>`(select count(*) from ${jobs} where ${inArray(jobs.status, active)} and (
              (${jobs.kind}='agent' and ${jobs.taskId} in (select task_id from ${businessTasks} where business_id=${businesses.id}))
              or (${jobs.kind}='business_sync' and ${jobs.scheduleId} in (select id from ${businessSources} where business_id=${businesses.id}))
              or (${jobs.kind}='business_review' and exists (
                select 1 from json_each(${jobs.payloadJson}, '$.scope') s where json_extract(s.value, '$.id')=${businesses.id}
              ))
            ))`,
            decisionTitle: sql<
              string | null
            >`(select e."change" from ${experiments} as e where e.business_id=${businesses.id}
              and (e.pending=1 or e.check_at<=${now}) order by e.pending desc,e.check_at,e.created_at desc limit 1)`,
            blocked: sql<number>`(select count(*) from ${businessTasks} as t join ${tasks} as task on task.id=t.task_id
              where t.business_id=${businesses.id} and task.status not in ('done','canceled')
              and (select j.status from ${jobs} as j where j.task_id=t.task_id and j.kind='agent' order by j.created_at desc, j.rowid desc limit 1)
                in ${blockedBusinessAttempts})`,
            changedAt: sql<
              string | null
            >`(select max(${observation.fetchedAt}) from ${observation} where ${observation.businessId}=${businesses.id})`,
          })
          .from(businesses)
          .leftJoin(experiments, eq(businesses.id, experiments.businessId))
          .groupBy(businesses.id)
          .all();
        return summary.map(({ goals, ...business }) => {
          const priority = (row: Observation) => Number(goals.some((g) => g.metric === row.metric && g.unit === row.unit));
          const rows = recent.filter((r) => r.businessId === business.id);
          const highlights = metricSeries(rows)
            .sort((a, b) =>
              b.latest.end.slice(0, 10).localeCompare(a.latest.end.slice(0, 10))
              || priority(b.latest) - priority(a.latest)
              || Number(b.delta !== null) - Number(a.delta !== null)
              || b.latest.end.localeCompare(a.latest.end),
            )
            .slice(0, 2)
            .map(({ latest: { metric, subject, end, unit, value, state }, delta }) => ({
              metric,
              subject,
              end,
              unit,
              value,
              state,
              delta,
            }));
          const failures = incidents.filter((s) => s.businessId === business.id).length;
          return { ...business, highlights, failures };
        });
      }),
    progress: (id: string, token: string, summary: string, now: string) =>
      changed(
        db
          .update(jobs)
          .set({ summary, progressUpdatedAt: now, updatedAt: now })
          .where(
            and(
              eq(jobs.id, id),
              eq(jobs.leaseToken, token),
              eq(jobs.kind, "agent"),
              eq(jobs.status, "running"),
              isNull(jobs.cancelRequestedAt),
              gt(jobs.leaseExpiresAt, now),
            ),
          )
          .run(),
      ),
    profile: (id: string) => read(() => db.select().from(businesses).where(eq(businesses.id, id)).get()),
    register: (id: string, profile: BusinessProfile, now: string) =>
      changed(
        db
          .insert(businesses)
          .select(db.select({
            id: sql`${id}`.as("id"), name: sql`${profile.name}`.as("name"),
            repositoryId: sql`${profile.repositoryId}`.as("repository_id"),
            goals: sql`${JSON.stringify(profile.goals)}`.as("goals"), policy: sql`${profile.policy}`.as("policy"),
            delegateReview: sql`${Number(profile.delegateReview)}`.as("delegate_review"),
            createdAt: sql`${now}`.as("created_at"), updatedAt: sql`${now}`.as("updated_at"),
            observationRevision: sql`null`.as("observation_revision"),
          }).from(sql`(select 1)`).where(repositoryExists(profile.repositoryId)))
          .run(),
      ),
    edit: (id: string, profile: BusinessProfile, now: string) => {
      const ids = [...new Set(profile.goals.flatMap((goal) => goal.sourceId ?? []))];
      const owned = db.select({ count: sql<number>`count(*)` }).from(businessSources)
        .where(and(eq(businessSources.businessId, id), inArray(businessSources.id, ids)));
      return changed(
        db
          .update(businesses)
          .set({ ...profile, updatedAt: now })
          .where(and(eq(businesses.id, id), repositoryExists(profile.repositoryId),
            ids.length ? sql`(${owned}) = ${ids.length}` : undefined))
          .run(),
      );
    },
    goal: (month: string, yen: number) =>
      changed(
        db
          .insert(portfolioGoals)
          .values({ month, yen })
          .onConflictDoUpdate({ target: portfolioGoals.month, set: { yen } })
          .run(),
      ),
    close: (businessId: string, month: string, closing: MonthlyClosing) =>
      changed(
        db
          .insert(businessClosings)
          .values({ businessId, month, closing })
          .onConflictDoUpdate({ target: [businessClosings.businessId, businessClosings.month], set: { closing } })
          .run(),
      ),
    experiment: (id: string, businessId: string, input: ExperimentInput, now: string, evidenceKey: string | null) =>
      changed(
        db
          .insert(experiments)
          .values({ ...input, id, businessId, evidenceKey, pending: input.performedAt === null, createdAt: now })
          .onConflictDoNothing()
          .run(),
      ),
    weekly: (businessId: string, id: string, decisionId: string, input: DecisionInput, baseline: string, now: string) =>
      writeBatch([
        // 過去の配分と期限は判断履歴に残し、次の確認は最新の週次記録にだけ設定する。
        db.update(experiments).set({ checkAt: null, pending: false }).where(and(
          eq(experiments.businessId, businessId),
          inArray(experiments.id, weeklyIds),
        )),
        db.insert(experiments).values({
          id,
          businessId,
          hypothesis: "翌週の配分と結果を照合する",
          change: "週次の振り返り",
          baseline,
          metric: "週次の成果",
          stop: "次の判断で配分を見直す",
          pending: false,
          checkAt: input.nextAt,
          createdAt: now,
        }),
        db.insert(businessDecisionsLog).values({ ...input, id: decisionId, experimentId: id, createdAt: now }),
      ]),
    async decide(
      id: string,
      { businessId, experimentId, decision: input, evidence, reviewedFor, previousId }: Extract<BusinessCommand, { kind: "decide" }>,
      now: string,
    ): Promise<Result<void, AppError>> {
      const match = matchingExperiment(businessId, experimentId);
      const current = and(match, notInArray(experiments.id, weeklyIds), sql`${experiments.checkAt} is ${reviewedFor}`,
        sql`(${latestDecision(experimentId, businessDecisionsLog.id)}) is ${previousId}`);
      const result = await read(() =>
        db.batch([
          db.insert(businessDecisionsLog).select(
            db
              .select({
                id: sql`${id}`.as("id"),
                experimentId: experiments.id,
                choice: sql`${input.choice}`.as("choice"),
                result: sql`${input.result}`.as("result"),
                reason: sql`${input.reason}`.as("reason"),
                reviewedFor: experiments.checkAt,
                evidence: sql`${evidence}`.as("evidence"),
                nextAt: sql`${input.nextAt}`.as("next_at"),
                minutes: sql`${input.minutes}`.as("minutes"),
                createdAt: sql`${now}`.as("created_at"),
              })
              .from(experiments)
              .where(current),
          ),
          db
            .update(experiments)
            .set({ pending: ["修正依頼", "保留"].includes(input.choice), checkAt: input.nextAt })
            .where(and(match, exists(db.select({ id: businessDecisionsLog.id }).from(businessDecisionsLog)
              .where(eq(businessDecisionsLog.id, id))))),
        ]),
      );
      if (!result.ok) return result;
      return result.value[0].meta.changes ? ok(undefined) : err(appError.conflict("施策の状態が変わりました。最新の判断を確認してください。"));
    },
    publish: (input: Extract<BusinessCommand, { kind: "publish" }>) =>
      changed(
        db
          .update(experiments)
          .set({
            performedAt: input.performedAt,
            checkAt: input.checkAt,
            pending: false,
          })
          .where(and(matchingExperiment(input.businessId, input.experimentId), notInArray(experiments.id, weeklyIds), isNull(experiments.performedAt),
            sql`(${latestDecision(input.experimentId, businessDecisionsLog.choice)}) in ('実施', '掲載')`))
          .run(),
      ),
    link: ({ businessId, experimentId, taskId, assignee }: Extract<BusinessCommand, { kind: "link" }>) =>
      changed(
        db
          .insert(businessTasks)
          .select(
            db
              .select({
                taskId: tasks.id,
                businessId: sql`${businessId}`.as("business_id"),
                experimentId: sql`${experimentId}`.as("experiment_id"),
                assignee: sql`${assignee}`.as("assignee"),
              })
              .from(tasks)
              .where(
                and(
                  eq(tasks.id, taskId),
                  experimentId === null
                    ? undefined
                    : exists(
                        db
                          .select({ id: experiments.id })
                          .from(experiments)
                          .where(matchingExperiment(businessId, experimentId)),
                      ),
                ),
              ),
          )
          .onConflictDoUpdate({ target: businessTasks.taskId, set: { experimentId, assignee },
            setWhere: eq(businessTasks.businessId, businessId) })
          .run(),
      ),
    unlink: ({ businessId, taskId }: Extract<BusinessCommand, { kind: "unlink" }>) =>
      changed(db.delete(businessTasks).where(and(eq(businessTasks.businessId, businessId), eq(businessTasks.taskId, taskId),
        notExists(db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.taskId, taskId), eq(jobs.kind, "agent")))))).run()),
    observations: (id: string) => read(() => db.select().from(observation).where(eq(observation.businessId, id)).all()),
    execution: (report: BusinessReport, now: string) =>
      read(() =>
        db
          .select({ payload: jobs.payloadJson, scheduleId: jobs.scheduleId })
          .from(jobs)
          .where(validExecution(report, now))
          .get(),
      ),
    async saveObservations(
      businessId: string,
      revision: { previous: string | null; next: string },
      rows: Observation[],
      now: string,
      receipt: undefined | {
        report: BusinessReport;
        sourceId: string;
        firstDay: string;
        lastDay: string;
        gaps: string;
        waiting: boolean;
      },
      proposals: (ExperimentInput & { id: string; evidenceKey: string; seriesKey: string })[],
      review?: { id: string; request: ReviewRequest },
    ): Promise<Result<void, AppError>> {
      // 提案や分析は事業全体の実績に依存する。読み取り後の別の保存で根拠が変わったら一括で止める。
      const reserve = db.update(businesses).set({ observationRevision: revision.next }).where(and(
        eq(businesses.id, businessId),
        sql`${businesses.observationRevision} is ${revision.previous}`,
        receipt && validReport(receipt.report, now),
      ));
      const authorized = exists(db.select({ id: businesses.id }).from(businesses)
        .where(and(eq(businesses.id, businessId), eq(businesses.observationRevision, revision.next))));
      const statements: BatchItem<"sqlite">[] = [];
      // 一括取得でも D1 のパラメーター上限を超えず、実行権の確認と保存を同じ文で行う。
      for (let offset = 0; offset < rows.length; offset += 100) {
        const field = (name: string) => sql`json_extract(value, ${"$." + name})`.as(name);
        const selection = db
          .select({
            businessId: sql`${businessId}`.as("business_id"),
            format: field("format"),
            provider: field("provider"),
            subject: field("subject"),
            start: field("start"),
            end: field("end"),
            period: field("period"),
            metric: field("metric"),
            unit: field("unit"),
            value: field("value"),
            state: field("state"),
            observedAt: field("observedAt"),
            fetchedAt: field("fetchedAt"),
            source: field("source"),
            valueChangedAt: sql`${now}`.as("value_changed_at"),
          })
          .from(sql`json_each(${JSON.stringify(rows.slice(offset, offset + 100))})`)
          .where(authorized);
        statements.push(
          db
            .insert(observation)
            .select(selection)
            .onConflictDoUpdate({
              target: [
                observation.businessId,
                observation.provider,
                observation.subject,
                observation.metric,
                observation.unit,
                observation.period,
                observation.start,
                observation.end,
              ],
              set: {
                state: sql`excluded.state`,
                value: sql`excluded.value`,
                source: sql`excluded.source`,
                observedAt: sql`excluded.observed_at`,
                fetchedAt: sql`excluded.fetched_at`,
                // 同じ値の再取得では数値の更新日時を進めない。NULL と確定した 0 も区別する。
                valueChangedAt: sql`case when excluded.value is ${observation.value} then ${observation.valueChangedAt} else excluded.value_changed_at end`,
              },
              setWhere: sql`excluded.format = ${observation.format} and excluded.fetched_at >= ${observation.fetchedAt}
            and (${observation.observedAt} is null or excluded.observed_at >= ${observation.observedAt})
            and (excluded.fetched_at > ${observation.fetchedAt} or coalesce(excluded.observed_at,'') > coalesce(${observation.observedAt},''))`,
            }),
        );
      }
      for (const proposal of proposals) {
        const awaiting = db.select({ id: experiments.id }).from(experiments).where(and(
          eq(experiments.businessId, businessId), eq(experiments.change, proposal.change),
          eq(experiments.seriesKey, proposal.seriesKey), eq(experiments.pending, true),
        ));
        statements.push(pendingProposal(businessId, proposal, now, and(authorized, notExists(awaiting))!));
      }
      if (review) {
        const permitted = db
          .select({ id: businesses.id })
          .from(businesses)
          .where(and(eq(businesses.id, businessId), eq(businesses.delegateReview, true)));
        const running = db
          .select({ id: jobs.id })
          .from(jobs)
          .where(
            and(
              eq(jobs.kind, "business_review"),
              inArray(jobs.status, active),
              sql`exists (select 1 from json_each(${jobs.payloadJson}, '$.scope') s where json_extract(s.value, '$.id')=${businessId})`,
            ),
          );
        const selection = db
          .select(
            queuedJobSelection({
              id: review.id,
              kind: "business_review",
              idempotencyKey: "business-review:" + receipt!.report.jobId,
              payloadJson: JSON.stringify(review.request),
              createdAt: now,
              updatedAt: now,
            }),
          )
          .from(sql`(select 1)`)
          .where(and(authorized, exists(permitted), notExists(running)));
        statements.push(db.insert(jobs).select(selection).onConflictDoNothing());
      }
      if (receipt) {
        const { sourceId, firstDay, lastDay, gaps, waiting, report } = receipt;
        statements.push(
          db
            .update(businessSources)
            .set({
              lastSuccess: now,
              firstDay,
              lastDay,
              gaps,
              waiting,
            })
            .where(and(eq(businessSources.id, sourceId), eq(businessSources.businessId, businessId), authorized)),
          finished(report, now, authorized),
        );
      }
      const saved = await read(() => db.batch([reserve, ...statements]));
      if (!saved.ok) return saved;
      if (saved.value[0].meta.changes) return ok(undefined);
      if (receipt) {
        const current = await read(() => db.select({ id: jobs.id }).from(jobs).where(validExecution(receipt.report, now)).get());
        if (!current.ok) return current;
        if (!current.value) return err(appError.invalidLease());
      }
      return err(appError.conflict("集計中に実績が更新されました。最新の実績を確認してください。"));
    },
    saveReply(
      report: BusinessReport,
      response: BusinessAnswer,
      now: string,
      pending: (ExperimentInput & { businessId: string; id: string; evidenceKey: string })[],
    ) {
      return writeBatch(
        [
          db.insert(businessReplies).select(
            db
              .select({ jobId: jobs.id, responseJson: sql`${JSON.stringify(response)}`.as("response_json") })
              .from(jobs)
              .where(validExecution(report, now)),
          ),
          ...pending.map((p) => pendingProposal(p.businessId, p, now, validReport(report, now))),
          finished(report, now),
        ],
        true,
      );
    },
    source: (businessId: string, id: string) =>
      read(() =>
        db
          .select()
          .from(businessSources)
          .innerJoin(schedules, eq(schedules.id, businessSources.id))
          .where(and(eq(businessSources.id, id), eq(businessSources.businessId, businessId)))
          .get(),
      ),
    saveSource(
      id: string,
      { name, businessId, settings, sourceId }: Extract<BusinessCommand, { kind: "source" }>,
      now: string,
    ) {
      const { interval, enabled, nextRunAt, graceHours, notify } = settings;
      const timing = { name, interval, enabled, nextRunAt, deadlineSeconds: graceHours * 3600, updatedAt: now };
      if (sourceId === null)
        return writeBatch([
          db.insert(schedules).values({
            ...timing,
            id,
            jobKind: "business_sync",
            payloadJson: JSON.stringify({ businessId, sourceId: id }),
            coalescing: "skip_if_pending",
            timezone: "Asia/Tokyo",
            createdAt: now,
          }),
          db.insert(businessSources).values({ id, businessId, notify }),
        ]);
      const match = and(eq(businessSources.id, sourceId), eq(businessSources.businessId, businessId));
      return writeBatch([
        db
          .update(schedules)
          .set(timing)
          .where(
            and(
              eq(schedules.id, sourceId),
              exists(db.select({ id: businessSources.id }).from(businessSources).where(match)),
            ),
          ),
        db.update(businessSources).set({ notify }).where(match),
        ...(!enabled || !notify
          ? [db.delete(businessDeliveries).where(and(eq(businessDeliveries.sourceId, sourceId),
              exists(db.select({ id: businessSources.id }).from(businessSources).where(match))))]
          : []),
      ]);
    },
    recordIncident(id: string, incident: boolean, now: string) {
      const transition = and(eq(businessSources.id, id), eq(businessSources.incident, !incident),
        exists(db.select({ id: schedules.id }).from(schedules).where(and(eq(schedules.id, id), eq(schedules.enabled, true)))));
      const changing = db.select({ id: businessSources.id }).from(businessSources).where(transition);
      // 復旧後に古い障害通知を配信せず、状態の変更と端末ごとの予約を同じバッチにする。
      return writeBatch([
        db.delete(businessDeliveries).where(and(eq(businessDeliveries.sourceId, id), exists(changing))),
        db.insert(businessDeliveries).select(db.select({
          sourceId: businessSources.id, endpoint: pushSubscriptions.endpoint,
          incident: sql`${Number(incident)}`.as("incident"), claimedAt: sql`null`.as("claimed_at"),
        }).from(businessSources).innerJoin(pushSubscriptions, sql`1`).where(and(transition, eq(businessSources.notify, true)))),
        db.update(businessSources).set(incident ? { incident } : { incident, recoveredAt: now }).where(transition),
      ]);
    },
    deliveries: () => read(() => db.select({
      sourceId: businessDeliveries.sourceId, incident: businessDeliveries.incident,
      endpoint: pushSubscriptions.endpoint, keys: { auth: pushSubscriptions.auth, p256dh: pushSubscriptions.p256dh },
    }).from(businessDeliveries).innerJoin(pushSubscriptions, eq(pushSubscriptions.endpoint, businessDeliveries.endpoint)).all()),
    claimDelivery: (sourceId: string, endpoint: string, incident: boolean, now: Date) =>
      read(() => db.update(businessDeliveries).set({ claimedAt: now.toISOString() }).where(and(
        eq(businessDeliveries.sourceId, sourceId), eq(businessDeliveries.endpoint, endpoint), eq(businessDeliveries.incident, incident),
        or(isNull(businessDeliveries.claimedAt), lte(businessDeliveries.claimedAt, new Date(now.getTime() - 60_000).toISOString())),
      )).returning({ id: businessDeliveries.sourceId }).get()),
    delivered: (sourceId: string, endpoint: string, claimedAt: string) =>
      read(() => db.delete(businessDeliveries).where(and(eq(businessDeliveries.sourceId, sourceId),
        eq(businessDeliveries.endpoint, endpoint), eq(businessDeliveries.claimedAt, claimedAt))).run()),
  };
};
export type BusinessRepository = ReturnType<typeof createBusinessRepository>;
