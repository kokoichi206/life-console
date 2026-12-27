import { proposalKey, weeklyReview, type Business, type BusinessWorkspace, type DecisionInput } from "@life-console/contracts";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";

import { Field, FormError } from "../../components/DesignSystem";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/input";
import { NativeSelect } from "../../components/ui/native-select";
import { Textarea } from "../../components/ui/textarea";
import { activeJobStatuses, JobProgress } from "../../features/jobs/JobProgress";

import { SaveForm, Section } from "./BusinessForms";
import { displayTime, field, jstInput, timeValue, useBusinessCommand, type Detail } from "./queries";

const Weekly = ({ business, workspace }: Detail) => {
  const report = weeklyReview(workspace, business, new Date());
  return (
    <Section
      title={business.name}
      action={(
        <Link from="/businesses" search={({ month }) => ({ month, id: business.id, view: "actions" })} className="text-primary underline">
          判断履歴
        </Link>
      )}
    >
      <p className="font-semibold">
        {report.plan}
        {" "}
        ・ 翌週
        {" "}
        {report.allocation}
        {" "}
        分を提案
      </p>
      <p>{report.reason}</p>
      <p className="text-xs text-muted-foreground">直近 7 日に集計が終わった指標を前回の集計と比較します。比較期間は根拠欄で確認できます。</p>
      <p className="text-xs text-muted-foreground">
        未比較
        {" "}
        {report.unknown}
        {" "}
        件 ・ 7 日以内の締切
        {" "}
        {report.due}
        {" "}
        件
      </p>
      {report.previous && (
        <p>
          前回の判断
          {" "}
          {report.previous.choice}
          （
          {report.previous.reason}
          ）
        </p>
      )}
      <details>
        <summary className="cursor-pointer text-primary">比較した実績と前回の結果</summary>
        <p className="mt-3 whitespace-pre-line text-xs leading-6">{report.evidence}</p>
      </details>
      <details>
        <summary className="cursor-pointer text-primary">翌週の配分と判断を記録</summary>
        <div className="mt-3">
          <SaveForm
            submit="週次の判断を保存"
            build={(form) => ({
              kind: "weekly",
              businessId: business.id,
              baseline: report.evidence,
              decision: {
                choice: field(form, "choice") as DecisionInput["choice"],
                result: field(form, "result"),
                reason: field(form, "reason"),
                minutes: Number(field(form, "minutes")),
                nextAt: timeValue(form, "next")!,
              },
            })}
          >
            <Field label="翌週の方針">
              <NativeSelect name="choice" required>
                <option value="">選択</option>
                {["継続", "改善", "保留", "停止"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="成果・前回の判断との比較">
              <Textarea name="result" required />
            </Field>
            <Field label="判断の根拠">
              <Textarea name="reason" required />
            </Field>
            <Field label="翌週の作業時間（分）">
              <Input name="minutes" type="number" min={0} required defaultValue={report.allocation} />
            </Field>
            <Field label="次回確認日時">
              <Input
                type="datetime-local"
                required
                name="next"
                defaultValue={jstInput(new Date(Date.now() + 7 * 86400000))}
              />
            </Field>
          </SaveForm>
        </div>
      </details>
    </Section>
  );
};

export const BusinessReview = ({
  workspace,
  selected,
}: {
  workspace: BusinessWorkspace;
  selected: Business | undefined;
}) => {
  const search = useSearch({ from: "/businesses" });
  const navigate = useNavigate({ from: "/businesses" });
  const ids = search.scope ?? (selected ? [selected.id] : workspace.businesses.map((b) => b.id));
  const setIds = (scope: string[]) => void navigate({ search: { view: "review", scope, month: search.month } });
  const [question, setQuestion] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const ask = useBusinessCommand(() => {
    setQuestion("");
    setRequestId(crypto.randomUUID());
  });
  const scope = workspace.businesses.filter((b) => ids.includes(b.id));
  const history = workspace.reviews.filter(
    (r) => r.request.scope.length === ids.length && r.request.scope.every((s) => ids.includes(s.id)),
  );
  const plans = scope.map((b) => weeklyReview(workspace, b, new Date()));
  return (
    <div className="grid min-w-0 gap-4">
      <Section title="相談する事業">
        <div className="flex flex-wrap items-center gap-4">
          <Button variant="outline" size="sm" onClick={() => setIds(workspace.businesses.map((b) => b.id))}>
            全事業
          </Button>
          {workspace.businesses.map((b) => (
            <label key={b.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={ids.includes(b.id)}
                onChange={(e) => setIds(e.target.checked ? [...ids, b.id] : ids.filter((id) => id !== b.id))}
              />
              {b.name}
            </label>
          ))}
        </div>
      </Section>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
        <div className="grid min-w-0 gap-4">
          <Section title="統括 AI に相談">
            <div className="flex flex-wrap gap-2">
              {["今週変わったことは？", "追加制作を止める候補は？", "次に時間を使う事業は？"].map((q) => (
                <Button key={q} variant="outline" size="sm" onClick={() => setQuestion(q)}>
                  {q}
                </Button>
              ))}
            </div>
            <Field label="質問">
              <Textarea value={question} maxLength={2000} onChange={(e) => setQuestion(e.target.value)} />
            </Field>
            <details>
              <summary className="cursor-pointer text-primary">Claude に渡す集計と判断を確認</summary>
              {scope.map((b, i) => (
                <p key={b.id} className="mt-2 whitespace-pre-line text-xs leading-6">
                  {b.name}
                  {" "}
                  {plans[i]!.evidence}
                </p>
              ))}
              <p className="mt-3 text-xs">同じ対象への直近 3 件の回答済みの相談も渡します。</p>
            </details>
            <Button
              disabled={
                !question.trim()
                || !scope.length
                || ask.isPending
                || history.some(({ job }) => activeJobStatuses.has(job.status))
              }
              onClick={() => ask.mutate({ kind: "ask", ids, question, requestId })}
            >
              選択した
              {" "}
              {ids.length}
              {" "}
              事業について相談
            </Button>
            <p className="text-xs text-muted-foreground">
              Mac の Claude で分析します。利用料が発生する場合があります。制作依頼や公開は行いません。
            </p>
            {ask.error && <FormError>{ask.error.message}</FormError>}
            {history.map(({ job, request, response }) => (
              <article key={job.id} className="grid gap-3 border-t pt-4">
                <small>
                  {request.automatic ? "定期分析" : "相談"}
                  {" "}
                  ・
                  {" "}
                  {displayTime(job.createdAt)}
                </small>
                <strong>{request.question}</strong>
                <JobProgress job={job} />
                <details>
                  <summary className="cursor-pointer text-primary">相談時の根拠</summary>
                  {request.scope.map((s) => (
                    <p key={s.id} className="whitespace-pre-line text-xs leading-6">
                      {s.name}
                      {" "}
                      {s.evidence}
                    </p>
                  ))}
                </details>
                {response && <p className="whitespace-pre-line">{response.answer}</p>}
                {response?.proposals.map(({ businessId, ...proposal }, i) => {
                  const existing = workspace.experiments.find(
                    (a) => a.businessId === businessId && a.evidenceKey === proposalKey(proposal),
                  );
                  return (
                    <div className="grid gap-2 rounded-xl border p-3" key={i}>
                      <strong>
                        {scope.find((b) => b.id === businessId)?.name}
                        {" "}
                        ・
                        {" "}
                        {proposal.change}
                      </strong>
                      <p>{proposal.hypothesis}</p>
                      <p>
                        根拠
                        {" "}
                        {proposal.baseline}
                      </p>
                      <p>
                        評価
                        {" "}
                        {proposal.metric}
                        {" "}
                        ・ 公開確認から 72 時間後
                      </p>
                      <p>
                        見送り条件
                        {" "}
                        {proposal.stop}
                      </p>
                      {existing
                        ? (
                            <Link
                              from="/businesses"
                              search={({ month }) => ({ month, id: businessId, view: "actions", action: existing.id })}
                              className="text-primary underline"
                            >
                              施策と依頼を開く
                            </Link>
                          )
                        : (
                            <SaveForm
                              submit="施策にする"
                              build={() => ({
                                kind: "experiment",
                                fromReview: true,
                                businessId,
                                experiment: { ...proposal, performedAt: null, checkAt: null },
                              })}
                            >
                              {null}
                            </SaveForm>
                          )}
                    </div>
                  );
                })}
              </article>
            ))}
          </Section>
        </div>
        <div className="grid min-w-0 gap-4">
          <Section title="週次の配分案">
            <p className="text-lg font-semibold">
              合計
              {" "}
              {plans.reduce((total, r) => total + r.allocation, 0)}
              {" "}
              分
            </p>
            <p className="text-xs text-muted-foreground">
              保存済みの実績から算出した目安です。締切が近い場合は 60 分、比較できない場合は確認に 15
              分、その他は当月の本人作業の 4 分の 1 を基準にします。
            </p>
          </Section>
          {scope.map((b) => (
            <Weekly key={b.id} business={b} workspace={workspace} />
          ))}
        </div>
      </div>
    </div>
  );
};
