import { lastSyncFailure, sourceHealth, type BusinessSource, type SourceSettings } from "@life-console/contracts";
import { Link } from "@tanstack/react-router";

import { Field, FormError } from "../../components/DesignSystem";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/input";
import { NativeSelect } from "../../components/ui/native-select";
import { activeJobStatuses, JobProgress } from "../../features/jobs/JobProgress";

import { SaveForm, Section } from "./BusinessForms";
import { displayTime, field, jstInput, timeValue, useBusinessCommand, type Detail } from "./queries";

const intervals = { hourly: "1 時間", every_2_hours: "2 時間", daily: "1 日", weekly: "1 週間" };
const SourceForm = ({ businessId, source }: { businessId: string; source?: BusinessSource }) => (
  <SaveForm
    submit={source ? "取得設定を保存" : "取得元を登録"}
    build={(form) => ({
      kind: "source",
      businessId,
      sourceId: source?.id ?? null,
      name: field(form, "name"),
      settings: {
        interval: field(form, "interval") as SourceSettings["interval"],
        graceHours: Number(field(form, "graceHours")),
        enabled: form.has("enabled"),
        notify: form.has("notify"),
        nextRunAt: timeValue(form, "next")!,
      },
    })}
  >
    <Field label="取得元の名前">
      <Input required name="name" defaultValue={source?.name} />
    </Field>
    <div className="grid grid-cols-2 gap-3">
      <Field label="取得間隔">
        <NativeSelect className="w-full" name="interval" defaultValue={source?.interval ?? "daily"}>
          {Object.entries(intervals).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
              ごと
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="許容する遅延（時間）">
        <Input name="graceHours" required type="number" min={1} max={720} defaultValue={source?.graceHours ?? 24} />
      </Field>
    </div>
    <Field label="次回予定（日本時間）">
      <Input
        name="next"
        type="datetime-local"
        required
        defaultValue={jstInput(new Date(source?.nextRunAt ?? Date.now() + 3600000))}
      />
    </Field>
    <label>
      <input type="checkbox" name="enabled" defaultChecked={source?.enabled} />
      {" "}
      定期取得を有効にする
    </label>
    <label>
      <input type="checkbox" name="notify" defaultChecked={source?.notify} />
      {" "}
      取得異常と復旧を登録済みの端末へ通知する
    </label>
  </SaveForm>
);

export const RequestUpdate = ({ source, compact = false }: { source: BusinessSource; compact?: boolean }) => {
  const request = useBusinessCommand();
  const active = source.lastJob && activeJobStatuses.has(source.lastJob.status);
  const label = active || request.isPending ? "依頼中" : lastSyncFailure(source.lastJob) ? "再取得を依頼" : "更新を依頼";
  return (
    <div className="grid justify-items-end gap-1">
      <Button
        variant={compact ? "link" : "default"}
        className="min-w-24 px-1"
        aria-label={source.name + "の" + label}
        title={source.name}
        disabled={!!active || request.isPending}
        onClick={() => request.mutate({ kind: "sync", businessId: source.businessId, sourceId: source.id })}
      >
        {label}
      </Button>
      {request.error && <FormError>{request.error.message}</FormError>}
    </div>
  );
};

const SourceCard = ({ source: s }: { source: BusinessSource }) => {
  const save = useBusinessCommand();
  const health = sourceHealth(s, new Date());
  return (
    <Section
      title={s.name}
      action={<Badge variant={health === "取得失敗" || health === "期限超過" ? "destructive" : "secondary"}>{health}</Badge>}
    >
      <p>
        {intervals[s.interval]}
        ごと ・
        {" "}
        {s.enabled ? "次回 " + displayTime(s.nextRunAt) : "定期取得は停止中"}
      </p>
      <p className="text-xs text-muted-foreground">
        最終試行
        {" "}
        {displayTime(s.lastJob?.createdAt)}
        {" "}
        ・ 前回成功
        {" "}
        {displayTime(s.lastSuccess)}
      </p>
      <p>
        取得範囲
        {" "}
        {s.firstDay ? s.firstDay + " 〜 " + s.lastDay : "未取得"}
      </p>
      {s.gaps && (
        <p className="text-destructive">
          日別の欠落
          {" "}
          {s.gaps}
        </p>
      )}
      {s.recoveredAt && (
        <p>
          前回の復旧
          {" "}
          {displayTime(s.recoveredAt)}
        </p>
      )}
      {s.waiting && <p>配信元の集計待ちです。未確認の値があります。</p>}
      {s.lastJob && <JobProgress job={s.lastJob} />}
      <div className="flex flex-wrap gap-2">
        <RequestUpdate source={s} />
        <Button
          variant="outline"
          disabled={save.isPending}
          onClick={() =>
            save.mutate({
              kind: "source",
              businessId: s.businessId,
              sourceId: s.id,
              name: s.name,
              settings: {
                interval: s.interval,
                enabled: !s.enabled,
                graceHours: s.graceHours,
                notify: s.notify,
                nextRunAt: s.enabled ? s.nextRunAt : new Date().toISOString(),
              },
            })}
        >
          {s.enabled ? "一時停止" : "再開"}
        </Button>
      </div>
      {save.error && <FormError>{save.error.message}</FormError>}
      <details>
        <summary className="cursor-pointer text-primary">取得設定を編集</summary>
        <p className="my-3 wrap-anywhere text-xs">
          取得元 ID
          {" "}
          {s.id}
        </p>
        <SourceForm key={s.nextRunAt + String(s.enabled)} businessId={s.businessId} source={s} />
      </details>
    </Section>
  );
};

export const BusinessSync = ({ business, workspace }: Detail) => (
  <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
    {workspace.sources
      .filter((s) => s.businessId === business.id)
      .map((s) => (
        <SourceCard source={s} key={s.id} />
      ))}
    <Section title="販売 CSV の取得元を追加">
      <p className="text-xs text-muted-foreground">
        停止状態で登録し、事業 ID と取得元 ID に対応するファイル・販売先・対象・指標を Mac
        {" "}
        で指定してください。再開後の最初の取得は次の定期処理で行います。
      </p>
      <p className="text-xs text-muted-foreground">
        取得時点で最終集計日の翌日 0 時から許容時間を過ぎている場合も期限超過と表示します。
      </p>
      <p className="text-xs wrap-anywhere">
        事業 ID
        {" "}
        {business.id}
      </p>
      <SourceForm businessId={business.id} />
      <Link className="text-primary underline" to="/operations">
        runner とジョブの稼働を確認
      </Link>
    </Section>
  </div>
);
