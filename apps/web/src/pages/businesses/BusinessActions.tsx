import {
  businessDecisions,
  experimentEffect,
  experimentSeries,
  seriesKey,
  describeGoals,
  japanDate,
  describeMetric,
  metricSeries,
  businessOperations,
  type Business,
  type BusinessLink,
  type CreateAgentJobInput,
  type Experiment,
  type Job,
} from "@life-console/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { useState } from "react";

import { api } from "../../api";
import { EmptyState, Field, FormError } from "../../components/DesignSystem";
import { Badge } from "../../components/ui/badge";
import { Button, buttonVariants } from "../../components/ui/Button";
import { Input } from "../../components/ui/input";
import { NativeSelect } from "../../components/ui/native-select";
import { Textarea } from "../../components/ui/textarea";
import { activeJobStatuses, JobProgress } from "../../features/jobs/JobProgress";
import { repositoriesQuery } from "../../features/repositories/queries";
import { tasksQuery } from "../../features/tasks/queries";

import { SaveForm, Section } from "./BusinessForms";
import { MetricList } from "./BusinessMetrics";
import { displayTime, field, isWeeklyReview, jstInput, timeValue, type Detail } from "./queries";

const nextCheck = (form: FormData, at: string) =>
  new Date(Date.parse(at) + Number(field(form, "hours")) * 3600000).toISOString();
const Timing = ({ required }: { required: boolean }) => (
  <div className="grid gap-3 sm:grid-cols-2">
    <Field label={required ? "確認済みの実施・公開日時" : "実施日時（予定段階は空欄）"}>
      <Input name="performed" type="datetime-local" required={required} max={jstInput(new Date())} />
    </Field>
    <Field label="実施から確認までの時間">
      <Input type="number" name="hours" defaultValue={72} min={1} max={8760} required />
    </Field>
  </div>
);

const DecisionHistory = ({ action, business, workspace }: Detail & { action: Experiment }) => {
  const history = workspace.decisions.filter((d) => d.experimentId === action.id);
  const records = history.map((d) => (
    <div key={d.id} className="border-t pt-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <strong>{d.choice}</strong>
        <time className="text-xs text-muted-foreground" dateTime={d.createdAt}>{displayTime(d.createdAt)}</time>
      </div>
      {d.reviewedFor && (
        <p className="my-2 text-xs leading-5">
          確認対象の期限
          {" "}
          {displayTime(d.reviewedFor)}
        </p>
      )}
      {d.evidence && (
        <details>
          <summary className="cursor-pointer text-primary">判断時の目標と比較</summary>
          <p className="whitespace-pre-line text-xs leading-6">{d.evidence}</p>
        </details>
      )}
      <p>
        結果
        {" "}
        {d.result}
      </p>
      <p>
        理由
        {" "}
        {d.reason}
      </p>
      <span className="text-xs text-muted-foreground">
        {d.minutes !== null && "翌週 " + d.minutes + " 分 "}
        次回
        {" "}
        {displayTime(d.nextAt)}
      </span>
    </div>
  ));
  if (isWeeklyReview(workspace, action.id)) {
    return (
      <Section title={action.change}>
        <p className="whitespace-pre-line">{action.baseline}</p>
        {records}
        {action.checkAt && (
          <Link from="/businesses" search={({ month }) => ({ month, id: business.id, view: "review" })} className="text-primary underline">
            週次の配分を見直す
          </Link>
        )}
      </Section>
    );
  }
  const firstDeadline = (entry: Experiment) =>
    workspace.decisions.findLast((d) => d.experimentId === entry.id && d.reviewedFor && entry.performedAt
      && d.reviewedFor > entry.performedAt && d.createdAt >= entry.performedAt)?.reviewedFor ?? entry.checkAt;
  const overlap
    = action.performedAt
      && workspace.experiments.some(
        (other) =>
          other.businessId === business.id
          && other.id !== action.id
          && other.performedAt
          && other.performedAt <= (firstDeadline(action) ?? new Date().toISOString())
          && (firstDeadline(other) ?? new Date().toISOString()) >= action.performedAt!,
      );
  const observations = workspace.observations.filter((r) => r.businessId === business.id);
  const series = experimentSeries(action, observations);
  const rows = series.length === 1 ? series[0]!.history : [];
  const effects = experimentEffect(action, rows);
  const evidence = [
    ...describeGoals(business, japanDate(new Date()).slice(0, 7), observations),
    ...(overlap ? ["他の施策と期間が重複。単独の効果は未確認。"] : []),
    ...(effects.length ? effects : metricSeries(rows).map(describeMetric)),
  ].join("\n");
  const produced = workspace.links.filter((l) => l.experimentId === action.id);
  const results = workspace.attempts.filter((j) => produced.some((l) => l.taskId === j.taskId) && j.status === "succeeded");
  return (
    <Section
      title={action.change}
      action={(
        <Badge variant={action.pending ? "secondary" : "outline"}>
          {action.pending ? "判断待ち" : action.performedAt && action.checkAt && !history.some((d) => d.reviewedFor) ? "観測中" : (history[0]?.choice ?? "観測中")}
        </Badge>
      )}
    >
      <p className="whitespace-pre-line">{action.hypothesis}</p>
      <div className="grid gap-1 rounded-xl bg-muted/60 p-3 text-xs leading-5">
        <p className="whitespace-pre-line">
          比較対象
          {" "}
          {action.baseline}
        </p>
        <p>
          評価指標
          {" "}
          {action.metric}
        </p>
        <p>
          見送り条件
          {" "}
          {action.stop}
        </p>
        <p>
          実施
          {" "}
          {action.performedAt ? displayTime(action.performedAt) : "未確認"}
          {" "}
          ・ 次回確認
          {" "}
          {displayTime(action.checkAt)}
        </p>
        {action.checkAt && Date.parse(action.checkAt) <= Date.now() && (
          <p className="font-semibold text-destructive">確認期限を過ぎています。</p>
        )}
        {overlap && <p className="font-semibold">他の施策と期間が重なります。効果を単独の変更に帰属できません。</p>}
      </div>
      {action.performedAt && action.checkAt && (
        <div className="grid gap-2 rounded-xl border p-3 text-xs leading-5">
          <strong>実施前と確認期限後の比較</strong>
          {effects.length
            ? (
                effects.map((effect) => <p key={effect}>{effect}</p>)
              )
            : (
                <p>同じ集計対象・単位で比較できる確定値はまだありません。</p>
              )}
        </div>
      )}
      {series.length > 1 && <p>同名の指標が複数あります。実績タブで集計対象を確認してください。</p>}
      {rows.length > 0 && <MetricList rows={rows} compact />}
      {results.map((job) => (
        <Outcome key={job.id} job={job} />
      ))}
      {records}
      <div className="flex flex-wrap gap-2">
        <Link
          className={buttonVariants({ variant: "outline", size: "sm" })}
          from="/businesses"
          search={({ month }) => ({ month, id: business.id, view: "tasks", action: action.id })}
        >
          タスクと AI 依頼（
          {produced.length}
          ）
        </Link>
      </div>
      <details>
        <summary className="cursor-pointer font-semibold text-primary">判断と理由を記録</summary>
        <p className="my-3 text-xs">判断を記録しても公開や外部送信は行いません。</p>
        <details className="mb-3">
          <summary className="cursor-pointer text-primary">保存する目標と比較を確認</summary>
          <p className="whitespace-pre-line text-xs leading-6">{evidence}</p>
        </details>
        <SaveForm
          submit="判断を保存"
          build={(form) => ({
            kind: "decide",
            businessId: business.id,
            experimentId: action.id,
            evidence,
            previousId: history[0]?.id ?? null,
            reviewedFor: action.checkAt,
            decision: {
              choice: field(form, "choice") as (typeof businessDecisions)[number],
              result: field(form, "result"),
              reason: field(form, "reason"),
              nextAt: timeValue(form, "next"),
              minutes: null,
            },
          })}
        >
          <Field label="判断">
            <NativeSelect required name="choice" className="w-full">
              <option value="">選んでください</option>
              {businessDecisions.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="結果・確認した根拠">
            <Textarea name="result" required />
          </Field>
          <Field label="判断理由">
            <Textarea name="reason" required />
          </Field>
          <Field label="次回確認日時（任意）">
            <Input type="datetime-local" name="next" />
          </Field>
        </SaveForm>
      </details>
      {action.performedAt === null && (history[0]?.choice === "実施" || history[0]?.choice === "掲載") && (
        <details>
          <summary className="cursor-pointer text-primary">実施・公開の事実を記録</summary>
          <p className="my-3 text-xs">実施を確認した日時から次の評価期限を計算します。時刻は日本時間です。</p>
          <SaveForm
            submit="実施日時を保存"
            build={(form) => {
              const performedAt = timeValue(form, "performed")!;
              return {
                kind: "publish",
                businessId: business.id,
                experimentId: action.id,
                performedAt,
                checkAt: nextCheck(form, performedAt),
              };
            }}
          >
            <Timing required />
          </SaveForm>
        </details>
      )}
    </Section>
  );
};

export const BusinessActions = ({ business, workspace }: Detail) => {
  const { action } = useSearch({ from: "/businesses" });
  const choices = metricSeries(workspace.observations.filter((r) => r.businessId === business.id));
  const [selectedKey, setSelectedKey] = useState("");
  const entries = workspace.experiments
    .filter((a) => a.businessId === business.id)
    .sort((a, b) => Number(b.id === action) - Number(a.id === action));
  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[1.3fr_1fr]">
      <div className="grid min-w-0 gap-4">
        {entries.map((a) => (
          <DecisionHistory key={a.id} action={a} business={business} workspace={workspace} />
        ))}
        {!entries.length && <EmptyState>施策や判断の記録はありません。</EmptyState>}
      </div>
      <Section title="施策を追加">
        <SaveForm
          submit="施策を保存"
          build={(form) => {
            const performedAt = timeValue(form, "performed");
            return {
              kind: "experiment",
              businessId: business.id,
              experiment: {
                change: field(form, "change"),
                hypothesis: field(form, "hypothesis"),
                baseline: field(form, "baseline"),
                metric: field(form, "metric"),
                seriesKey: selectedKey || null,
                stop: field(form, "stop"),
                performedAt,
                checkAt: performedAt ? nextCheck(form, performedAt) : null,
              },
            };
          }}
        >
          <Field label="変更点">
            <Input name="change" required />
          </Field>
          <Field label="仮説・期待する効果">
            <Textarea name="hypothesis" required />
          </Field>
          <Field label="比較対象と根拠">
            <Textarea name="baseline" required />
          </Field>
          <Field label="集計対象">
            <NativeSelect className="w-full" value={selectedKey} onChange={(e) => setSelectedKey(e.target.value)}>
              <option value="">指標名で指定（複数の集計対象があれば比較しない）</option>
              {choices.map(({ latest: r }) => (
                <option key={seriesKey(r)} value={seriesKey(r)}>{[r.provider, r.subject, r.metric, r.unit, r.period].join(" / ")}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="評価指標">
            <Input name="metric" key={selectedKey} defaultValue={choices.find(({ latest }) => seriesKey(latest) === selectedKey)?.latest.metric} readOnly={!!selectedKey} required />
          </Field>
          <Field label="見送り条件">
            <Input name="stop" required />
          </Field>
          <Timing required={false} />
        </SaveForm>
      </Section>
    </div>
  );
};

const Outcome = ({ job }: { job: Job }) => {
  const request = JSON.parse(job.payloadJson) as CreateAgentJobInput;
  const urls = job.summary?.match(/https:\/\/[^\s<>「」（）、。]+/gu) ?? [];
  return (
    <div className="grid gap-2">
      <JobProgress job={job} />
      {request.brief && (
        <details className="text-xs leading-6">
          <summary className="cursor-pointer text-primary">この試行の依頼内容と許可範囲</summary>
          <p>
            {request.provider}
            {" "}
            ・
            {" "}
            {request.executionMode === "new_worktree" ? "新しい作業ツリー" : "既存の作業先"}
            {" "}
            ・
            {" "}
            {request.brief.operation}
          </p>
          <p className="whitespace-pre-line">{request.brief.request}</p>
          <p className="whitespace-pre-line">
            参照資料
            {" "}
            {request.brief.materials || "なし"}
          </p>
        </details>
      )}
      {[...new Set(urls)].map((url) => (
        <a key={url} href={url} target="_blank" rel="noreferrer" className="text-primary underline">
          成果物を確認 ・
          {" "}
          {url}
        </a>
      ))}
    </div>
  );
};

const RequestAgent = ({ link, business, jobs }: { link: BusinessLink; business: Business; jobs: Job[] }) => {
  const client = useQueryClient();
  const repos = useQuery(repositoriesQuery);
  const repo = repos.data?.find((r) => r.id === business.repositoryId);
  const [proposal, setProposal] = useState<Omit<CreateAgentJobInput, "taskId">>();
  const submit = useMutation({
    mutationFn: () => api.createAgentJob(link.taskId, proposal!),
    onSuccess: async () => {
      setProposal(undefined);
      await Promise.all(["jobs", "businesses"].map((key) => client.invalidateQueries({ queryKey: [key] })));
    },
  });
  const active = jobs.some((j) => activeJobStatuses.has(j.status));
  return (
    <div className="grid gap-3 border-t pt-4 first:border-0 first:pt-0">
      <Link to="/tasks" search={{ view: "tasks", taskId: link.taskId }} className="font-semibold text-primary underline">
        {link.title}
      </Link>
      <p className="text-xs">
        担当
        {" "}
        {link.assignee}
        {" "}
        ・ 期限
        {" "}
        {displayTime(link.dueAt)}
        {" "}
        ・ 作業先
        {" "}
        {repo?.name ?? "未選択"}
      </p>
      {jobs.map((job, i) => (
        <div className="grid gap-2" key={job.id}>
          <strong className="text-xs">
            試行
            {" "}
            {jobs.length - i}
            {" "}
            ・
            {" "}
            {job.provider}
            {" "}
            ・
            {" "}
            {displayTime(job.createdAt)}
          </strong>
          <Outcome job={job} />
          {job.status === "waiting_for_user" && (
            <Link className="text-primary underline" to="/">
              ホームの質問に回答する
            </Link>
          )}
        </div>
      ))}
      {!jobs.length && (
        <details>
          <summary className="cursor-pointer text-primary">関連付けを解除する</summary>
          <SaveForm submit="タスクを残して関連付けを解除" build={() => ({ kind: "unlink", taskId: link.taskId, businessId: business.id })}>
            <p>タスク本体は削除しません。</p>
          </SaveForm>
        </details>
      )}
      {!repo && (
        <Link from="/businesses" className="text-primary underline" search={({ month }) => ({ month, id: business.id, view: "edit" })}>
          制作リポジトリを設定
        </Link>
      )}
      {repo && !active && (
        <details>
          <summary className="cursor-pointer text-primary">
            {jobs.length ? "別の依頼を準備する" : "AI への依頼を準備する"}
          </summary>
          <form
            className="mt-3 grid gap-3"
            onChange={() => setProposal(undefined)}
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              setProposal({
                repositoryId: repo.id,
                provider: field(form, "provider") === "claude" ? "claude" : "codex",
                executionMode: field(form, "mode") === "main_checkout" ? "main_checkout" : "new_worktree",
                brief: {
                  businessId: business.id,
                  requestId: crypto.randomUUID(),
                  request: field(form, "request"),
                  materials: field(form, "materials"),
                  operation: field(form, "operation") as (typeof businessOperations)[number],
                },
              });
            }}
          >
            <Field label="依頼内容">
              <Textarea required name="request" maxLength={2000} />
            </Field>
            <Field label="渡す資料（認証情報は入力しない）">
              <Textarea name="materials" maxLength={2000} />
            </Field>
            <div className="flex flex-wrap gap-3">
              <Field label="実行環境">
                <NativeSelect name="provider">
                  <option value="codex">Codex</option>
                  <option value="claude">Claude Code</option>
                </NativeSelect>
              </Field>
              <Field label="作業場所">
                <NativeSelect name="mode">
                  <option value="new_worktree">新しい worktree</option>
                  <option value="main_checkout">既存の checkout</option>
                </NativeSelect>
              </Field>
              <Field label="許可する操作">
                <NativeSelect name="operation">
                  {businessOperations.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            <Button type="submit" variant="outline" disabled={submit.isPending}>
              依頼内容を確認
            </Button>
          </form>
          {proposal?.brief && (
            <div className="mt-3 grid gap-3 rounded-xl border p-4">
              <strong>
                {repo.name}
                {" "}
                ・
                {" "}
                {proposal.provider}
                {" "}
                ・
                {" "}
                {proposal.executionMode}
                {" "}
                ・
                {" "}
                {proposal.brief.operation}
              </strong>
              <p className="whitespace-pre-line">{proposal.brief.request}</p>
              <p>
                資料
                {" "}
                {proposal.brief.materials || "なし"}
              </p>
              <p className="text-xs">
                この内容で Mac の Orca に依頼します。公開・購入・広告・送信・GitHub への反映は禁止します。
              </p>
              {jobs[0]?.status === "lost" && (
                <p className="text-destructive">前回の結果は不明です。元の作業状況を確認してください。</p>
              )}
              <Button disabled={submit.isPending} onClick={() => submit.mutate()}>
                この内容で AI に依頼
              </Button>
              {submit.error && <FormError>{submit.error.message}</FormError>}
            </div>
          )}
        </details>
      )}
    </div>
  );
};

export const BusinessTasks = ({ business, workspace }: Detail) => {
  const { action } = useSearch({ from: "/businesses" });
  const tasks = useQuery(tasksQuery);
  const client = useQueryClient();
  const links = workspace.links.filter((l) => l.businessId === business.id && (!action || l.experimentId === action));
  const [selected, setSelected] = useState("");
  const editing = workspace.links.find((l) => l.taskId === selected && l.businessId === business.id);
  const [title, setTitle] = useState("");
  const create = useMutation({
    mutationFn: () => api.createTask({ title, repositoryId: business.repositoryId }),
    onSuccess: async (task) => {
      await client.invalidateQueries({ queryKey: ["tasks"] });
      setSelected(task.id);
      setTitle("");
    },
  });
  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
      <Section title="関連タスクと依頼履歴">
        {action && (
          <Link from="/businesses" search={({ month }) => ({ month, id: business.id, view: "tasks" })} className="text-primary underline">
            施策の絞り込みを解除
          </Link>
        )}
        {links.map((l) => (
          <RequestAgent
            key={l.taskId}
            link={l}
            business={business}
            jobs={workspace.attempts.filter((j) => j.taskId === l.taskId)}
          />
        ))}
        {!links.length && <EmptyState>タスクを関連付けてから依頼内容を確認できます。</EmptyState>}
      </Section>
      <Section title="タスクを関連付ける">
        <div className="grid gap-2">
          <Field label="新しく仕事のタスクを作る場合">
            <Input value={title} maxLength={240} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Button variant="outline" disabled={!title.trim() || create.isPending} onClick={() => create.mutate()}>
            タスクを作成して選択
          </Button>
          {create.error && <FormError>{create.error.message}</FormError>}
        </div>
        {tasks.error && <FormError>{tasks.error.message}</FormError>}
        <SaveForm
          submit={editing ? "担当者と施策を更新" : "関連付けを保存"}
          done={() => setSelected("")}
          build={(form) => ({
            kind: "link",
            businessId: business.id,
            experimentId: field(form, "experimentId") || null,
            taskId: selected,
            assignee: field(form, "assignee"),
          })}
        >
          <Field label="既存タスク">
            <NativeSelect required className="w-full min-w-0" value={selected} onChange={(e) => setSelected(e.target.value)}>
              <option value="">タスクを選択</option>
              {tasks.data
                ?.filter((t) => !workspace.links.some((l) => l.taskId === t.id && l.businessId !== business.id))
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                    {workspace.links.some((l) => l.taskId === t.id) && "（関連付け済み）"}
                  </option>
                ))}
            </NativeSelect>
          </Field>
          <Field label="施策">
            <NativeSelect name="experimentId" key={selected} className="w-full min-w-0" defaultValue={editing ? editing.experimentId ?? "" : action}>
              <option value="">事業全体</option>
              {workspace.experiments
                .filter((a) => a.businessId === business.id && (a.id === editing?.experimentId || !isWeeklyReview(workspace, a.id)))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.change}
                  </option>
                ))}
            </NativeSelect>
          </Field>
          <Field label="担当者">
            <Input required name="assignee" key={selected} defaultValue={editing?.assignee ?? "本人"} />
          </Field>
        </SaveForm>
      </Section>
    </div>
  );
};
