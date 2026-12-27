import {
  confirmed,
  japanDate,
  goalSeries,
  hourlyIncome,
  metricPeriods,
  metricSeries,
  metricStates,
  netIncome,
  planImport,
  saleRevenue,
  seriesKey,
  type Observation,
} from "@life-console/contracts";
import { parseBusinessCsv } from "@life-console/contracts/business-csv";
import { useSearch } from "@tanstack/react-router";
import { useState } from "react";

import { EmptyState, Field, FormError } from "../../components/DesignSystem";
import { Badge } from "../../components/ui/badge";
import { Input } from "../../components/ui/input";
import { NativeSelect } from "../../components/ui/native-select";

import { SaveForm, Section, SettlementMonth } from "./BusinessForms";
import { displayTime, field, money, timeValue, type Detail } from "./queries";

const value = (r: Observation) =>
  r.value === null ? r.state : `${r.value.toLocaleString("ja-JP")} ${r.unit} ・ ${r.state}`;
export const MetricList = ({ rows, compact = false }: { rows: Observation[]; compact?: boolean }) =>
  rows.length
    ? (
        <div className="divide-y">
          {metricSeries(rows).map(({ latest, delta, history }) => {
            const lastConfirmed = latest.value === null ? history.find(confirmed) : undefined;
            return (
              <details key={seriesKey(latest)} className="py-3 first:pt-0">
                <summary className="cursor-pointer">
                  <strong>{latest.metric}</strong>
                  {" "}
                  {value(latest)}
                  {lastConfirmed && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      直近の確定値
                      {" "}
                      {lastConfirmed.end}
                      {" "}
                      ・
                      {" "}
                      {value(lastConfirmed)}
                    </span>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {latest.provider}
                    {" "}
                    /
                    {" "}
                    {latest.subject}
                    {" "}
                    ・
                    {" "}
                    {latest.period}
                    {" "}
                    ・ 前回差
                    {" "}
                    {delta === null ? "—" : (delta > 0 ? "+" : "") + delta + " " + latest.unit}
                  </p>
                </summary>
                {history.map((r) => (
                  <div className="mt-3 grid gap-1 border-t pt-3 text-xs" key={r.start + r.end}>
                    <strong>
                      {r.start}
                      {" "}
                      〜
                      {r.end}
                      {" "}
                      {value(r)}
                    </strong>
                    <p>
                      集計
                      {" "}
                      {displayTime(r.observedAt)}
                      {" "}
                      ・ 取得
                      {" "}
                      {displayTime(r.fetchedAt)}
                    </p>
                    <p className="text-muted-foreground">
                      {r.format}
                      {" "}
                      ・ 出典
                      {" "}
                      {r.source}
                    </p>
                  </div>
                ))}
              </details>
            );
          })}
        </div>
      )
    : (
        <EmptyState>{compact ? "実績タブから記録できます。" : "まだ実績はありません。"}</EmptyState>
      );

type CsvPreview = ReturnType<typeof parseBusinessCsv>;
const CsvImport = ({ business, rows }: { business: Detail["business"]; rows: Observation[] }) => {
  const [preview, setPreview] = useState<CsvPreview>();
  const [selected, setSelected] = useState<string[]>([]);
  const group = (r: Observation) => JSON.stringify([r.provider, r.subject]);
  const groups = new Map(preview?.rows.map((r) => [group(r), r]));
  const incoming = preview?.rows.filter((r) => selected.includes(group(r))) ?? [];
  const plan = planImport(rows, incoming);
  const load = async (file: File) => {
    setPreview(undefined);
    setSelected([]);
    try {
      const parsed = parseBusinessCsv(await file.text(), new Date(file.lastModified).toISOString());
      setPreview(parsed);
    } catch {
      setPreview({ rows: [], errors: ["ファイルを読めません。もう一度選択してください。"] });
    }
  };
  return (
    <Section title="CSV 取り込み">
      <p className="text-xs text-muted-foreground">
        販売・分配・動画の列を判別します。選んだ対象の実績だけを保存します。原本と備考は送信しません。
      </p>
      <Field label="端末の CSV ファイル">
        <Input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void load(file);
            else setPreview(undefined);
          }}
        />
      </Field>
      {preview?.errors.map((error) => (
        <FormError key={error}>{error}</FormError>
      ))}
      {preview && !preview.errors.length && (
        <SaveForm
          submit="確認した実績を取り込む"
          disabled={!plan.rows.length || !!plan.conflicts}
          build={() => ({ kind: "observe", businessId: business.id, rows: plan.rows })}
        >
          <strong>
            取り込み先
            {" "}
            {business.name}
          </strong>
          {[...groups].map(([key, r]) => (
            <label key={key} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={selected.includes(key)}
                onChange={(e) => setSelected(e.target.checked ? [...selected, key] : selected.filter((s) => s !== key))}
              />
              {r.provider}
              {" "}
              /
              {" "}
              {r.subject}
            </label>
          ))}
          {incoming.length > 0 && (
            <>
              <p>
                {incoming.map((r) => r.start).sort()[0]}
                {" "}
                〜
                {" "}
                {incoming
                  .map((r) => r.end)
                  .sort()
                  .at(-1)}
              </p>
              <p>
                追加
                {" "}
                {plan.added}
                {" "}
                件 ・ 更新
                {" "}
                {plan.updated}
                {" "}
                件 ・ 古い値
                {" "}
                {plan.older}
                {" "}
                件
              </p>
              {plan.conflicts > 0 && (
                <FormError>
                  更新元または同じ取得時刻の値が異なる実績が
                  {" "}
                  {plan.conflicts}
                  {" "}
                  件あります。
                </FormError>
              )}
              <details>
                <summary className="cursor-pointer text-primary">送信する実績と出典を確認</summary>
                <MetricList rows={plan.rows} />
              </details>
            </>
          )}
        </SaveForm>
      )}
    </Section>
  );
};

const closingFields = {
  received: "確定受取額（円）",
  transfer: "振込手数料（円）",
  listing: "出品料（円）",
  advertising: "広告費（円）",
  production: "制作直接費（円）",
  minutes: "本人の実作業（分）",
  unattended: "無人処理（分）",
} as const;
const Closing = ({ business, workspace }: Detail) => {
  const month = useSearch({ from: "/businesses" }).month ?? japanDate(new Date()).slice(0, 7);
  const closing = workspace.closings.find((c) => c.month === month && c.businessId === business.id)?.closing;
  return (
    <Section title="月の手取りと効率">
      <SettlementMonth month={month} />
      <strong>
        手取り
        {" "}
        {closing ? money(netIncome(closing)) : "未確認"}
        {" "}
        ・ 本人 1 時間あたり
        {" "}
        {closing ? money(hourlyIncome(closing)) : "未確認"}
      </strong>
      <details key={month}>
        <summary className="cursor-pointer text-primary">精算と時間を記録</summary>
        <p className="my-3 text-xs">事業全体の確定円額と未控除の費用のみを入力します。未確認は空欄、支出なしは 0 円です。</p>
        <SaveForm
          submit="精算を保存"
          build={(form) => {
            const amount = (key: string) => (field(form, key) === "" ? null : Number(field(form, key)));
            return {
              kind: "close",
              businessId: business.id,
              month,
              closing: {
                received: amount("received"),
                transfer: amount("transfer"),
                listing: amount("listing"),
                advertising: amount("advertising"),
                production: amount("production"),
                minutes: amount("minutes"),
                unattended: amount("unattended"),
                source: field(form, "source"),
              },
            };
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            {Object.entries(closingFields).map(([key, label]) => (
              <Field key={key} label={label}>
                <Input name={key} min={0} type="number" defaultValue={closing?.[key as keyof typeof closingFields] ?? ""} />
              </Field>
            ))}
          </div>
          <Field label="出典">
            <Input required name="source" defaultValue={closing?.source} />
          </Field>
        </SaveForm>
      </details>
    </Section>
  );
};

const RecordMetric = ({ business, rows }: { business: Detail["business"]; rows: Observation[] }) => {
  const [sales, setSales] = useState(false);
  const goal = business.goals[0]!;
  const latest = goal.basis === "最新値" ? goalSeries(goal, rows).match?.latest : undefined;
  const previous = latest?.format === "手入力" ? latest : undefined;
  const [period, setPeriod] = useState<Observation["period"]>(
    goal.basis === "最新値" ? (previous?.period ?? "時点") : goal.basis === "公開後" ? "公開後累計" : "月初来",
  );
  const singleDay = sales || period === "時点" || period === "日別";
  const today = japanDate(new Date());
  return (
    <Section title="実績を記録">
      <NativeSelect
        aria-label="記録の種類"
        className="w-full"
        value={sales ? "sales" : "metric"}
        onChange={(e) => setSales(e.target.value === "sales")}
      >
        <option value="metric">指標を入力</option>
        <option value="sales">販売日ごとの売上を計算</option>
      </NativeSelect>
      <SaveForm
        key={String(sales)}
        submit="実績を保存"
        build={(form) => {
          const start = field(form, "start");
          const now = new Date().toISOString();
          return {
            kind: "observe",
            businessId: business.id,
            rows: [
              {
                format: "手入力",
                provider: field(form, "provider"),
                subject: field(form, "subject"),
                start,
                end: singleDay ? start : field(form, "end"),
                period: sales ? "日別" : period,
                metric: sales ? "売上" : field(form, "metric"),
                value: sales
                  ? saleRevenue(Number(field(form, "paid")), Number(field(form, "self")), Number(field(form, "refund")))
                  : field(form, "value")
                    ? Number(field(form, "value"))
                    : null,
                unit: sales ? "円" : field(form, "unit"),
                state: sales ? "確認済み" : (field(form, "state") as Observation["state"]),
                observedAt: timeValue(form, "observedAt"),
                fetchedAt: now,
                source: field(form, "source"),
              },
            ],
          };
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="入力元・販売先">
            <Input name="provider" required defaultValue={sales ? undefined : previous?.provider} />
          </Field>
          <Field label="集計対象">
            <Input name="subject" required defaultValue={sales ? undefined : previous?.subject} />
          </Field>
          {!sales && (
            <Field label="集計区分">
              <NativeSelect name="period" value={period} onChange={(e) => setPeriod(e.target.value as Observation["period"])}>
                {metricPeriods.map((p) => <option key={p}>{p}</option>)}
              </NativeSelect>
            </Field>
          )}
          <Field label={sales ? "販売日" : singleDay ? "記録日" : "開始日"}>
            <Input
              required
              key={period}
              name="start"
              type="date"
              defaultValue={singleDay
                ? today
                : goal.basis === "公開後" && period === "公開後累計" ? goal.start : today.slice(0, 7) + "-01"}
            />
          </Field>
          {sales
            ? (
                <>
                  {[
                    ["paid", "支払済み有料売上（円）"],
                    ["self", "うち自己購入（円）"],
                    ["refund", "他者購入の返金（円）"],
                  ].map(([name, label]) => (
                    <Field key={name} label={label!}>
                      <Input name={name} type="number" required min={0} />
                    </Field>
                  ))}
                </>
              )
            : (
                <>
                  {!singleDay && (
                    <Field label="終了日">
                      <Input required name="end" type="date" defaultValue={today} />
                    </Field>
                  )}
                  <Field label="状態">
                    <NativeSelect name="state" defaultValue="確認済み">
                      {metricStates.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field label="指標" className="col-span-2">
                    <Input name="metric" required list="business-metrics" defaultValue={goal.metric} />
                  </Field>
                  <datalist id="business-metrics">
                    {[...new Set(business.goals.map((g) => g.metric))].map((metric) => (
                      <option key={metric} value={metric} />
                    ))}
                  </datalist>
                  <Field label="値">
                    <Input type="number" step="any" name="value" />
                  </Field>
                  <Field label="単位">
                    <Input name="unit" required defaultValue={goal.unit} />
                  </Field>
                </>
              )}
        </div>
        <Field label="集計を確認した日時（日本時間・不明なら空欄）">
          <Input type="datetime-local" name="observedAt" />
        </Field>
        <Field label="出典">
          <Input name="source" required defaultValue={sales ? undefined : previous?.source} />
        </Field>
      </SaveForm>
    </Section>
  );
};
export const BusinessMetrics = ({ business, workspace }: Detail) => {
  const rows = workspace.observations.filter((r) => r.businessId === business.id);
  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
      <div className="grid min-w-0 gap-4">
        <Section
          title="指標の推移"
          action={(
            <Badge variant="outline">
              {rows.length}
              {" "}
              件
            </Badge>
          )}
        >
          <p className="text-xs text-muted-foreground">
            各指標を開くと集計期間・出典を確認できます。別の集計対象や累計は合算しません。
          </p>
          <MetricList rows={rows} />
        </Section>
        <Closing business={business} workspace={workspace} />
      </div>
      <div className="grid min-w-0 gap-4">
        <CsvImport business={business} rows={rows} />
        <RecordMetric business={business} rows={rows} />
      </div>
    </div>
  );
};
