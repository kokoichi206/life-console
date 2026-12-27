import { japanDate, metricSeries, seriesKey, type Business, type BusinessCommand, type BusinessGoal, type BusinessSource, type Observation } from "@life-console/contracts";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { Field, FormError, Panel, SectionHeading } from "../../components/DesignSystem";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/input";
import { NativeSelect } from "../../components/ui/native-select";
import { Textarea } from "../../components/ui/textarea";
import { repositoriesQuery } from "../../features/repositories/queries";

import { quantity } from "./business-portfolio";
import { field, useBusinessCommand } from "./queries";

export const SettlementMonth = ({ month }: { month: string }) => {
  const navigate = useNavigate({ from: "/businesses" });
  return (
    <Input
      type="month"
      aria-label="精算対象月"
      className="w-48"
      min="0001-01"
      max="9999-12"
      value={month}
      onChange={(event) => {
        const value = event.target.value;
        if (value && event.target.validity.valid) void navigate({ search: (prev) => ({ ...prev, month: value }), replace: true });
      }}
    />
  );
};

export const SaveForm = ({
  children,
  submit,
  build,
  done,
  disabled = false,
}: {
  children: ReactNode;
  submit: string;
  build: (form: FormData) => BusinessCommand;
  done?: (id?: string) => void;
  disabled?: boolean;
}) => {
  const save = useBusinessCommand(done);
  return (
    <form
      className="grid min-w-0 gap-4"
      onChange={() => save.reset()}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(build(new FormData(e.currentTarget)));
      }}
    >
      <fieldset disabled={save.isPending} className="grid min-w-0 gap-3">
        {children}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={disabled || save.isPending}>
          {save.isPending ? "保存中…" : submit}
        </Button>
        {save.isError && <FormError>{save.error.message}</FormError>}
        {save.isSuccess && (
          <span role="status" className="text-sm text-success">
            保存しました。
          </span>
        )}
      </div>
    </form>
  );
};

export const Section = ({
  children,
  title,
  action,
}: {
  children: ReactNode;
  title: string;
  action?: ReactNode;
}) => (
  <Panel mobileLayout="section" className="min-w-0">
    <SectionHeading title={title} action={action} />
    <div className="grid min-w-0 gap-4 text-sm leading-6 sm:px-5">{children}</div>
  </Panel>
);

const readGoal = (form: FormData, i: number): BusinessGoal => {
  const target = {
    sourceId: field(form, "source" + i) || undefined,
    metric: field(form, "metric" + i),
    unit: field(form, "unit" + i),
    value: Number(field(form, "value" + i)),
  };
  const basis = field(form, "basis" + i);
  if (basis === "最新値") return { ...target, basis, seriesKey: field(form, "series" + i) || undefined };
  return {
    ...target, basis: basis === "公開後" ? basis : "暦月",
    start: field(form, "start" + i),
    days: Number(field(form, "days" + i)),
    comparison: field(form, "comparison" + i),
    repeatMonthly: basis === "暦月" && form.has("repeat" + i),
    referenceKey: field(form, "reference" + i) || undefined,
  };
};

const GoalFields = ({ goal, i, choices }: { goal: BusinessGoal | undefined; i: number; choices: Observation[] }) => {
  const [basis, setBasis] = useState<BusinessGoal["basis"]>(goal?.basis ?? "最新値");
  const [selected, setSelected] = useState(goal?.basis === "最新値" ? goal.seriesKey ?? "" : "");
  const [metric, setMetric] = useState(goal?.metric ?? "");
  const [unit, setUnit] = useState(goal?.unit ?? "");
  const periodGoal = goal?.basis === "最新値" ? undefined : goal;
  const current = basis === "最新値";
  const pinned = current ? choices.find((row) => seriesKey(row) === selected) : undefined;
  const options = choices.map((row) => {
    const amount = row.value === null ? row.unit : quantity(row.value, row.unit);
    const status = row.state === "確認済み" ? "" : " " + row.state;
    return (
      <option key={seriesKey(row)} value={seriesKey(row)}>
        {row.metric + " " + amount + status + "（" + row.provider + " " + row.subject + " " + row.period + " " + row.end.slice(0, 10) + "）"}
      </option>
    );
  });
  return (
    <>
      <Field label="目標の判定" className={current && choices.length ? "max-sm:col-span-full" : "col-span-full"}>
        <NativeSelect
          className="w-full"
          name={"basis" + i}
          value={basis}
          onChange={(e) => setBasis(e.target.value as BusinessGoal["basis"])}
        >
          <option>最新値</option>
          <option>暦月</option>
          <option>公開後</option>
        </NativeSelect>
      </Field>
      {current && choices.length > 0 && (
        <Field label="使う実績" className="col-span-2 min-w-0">
          <NativeSelect className="w-full" name={"series" + i} value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value="">指標と単位で照合</option>
            {options}
          </NativeSelect>
        </Field>
      )}
      <Field label="指標" className="max-sm:col-span-full">
        <Input
          required
          name={"metric" + i}
          value={pinned?.metric ?? metric}
          onChange={(e) => setMetric(e.target.value)}
          readOnly={!!pinned}
          placeholder="フォロワー数"
        />
      </Field>
      <Field label="目標値">
        <Input name={"value" + i} defaultValue={goal?.value} type="number" required min="0.01" step="any" />
      </Field>
      <Field label="単位">
        <Input
          required
          name={"unit" + i}
          value={pinned?.unit ?? unit}
          onChange={(e) => setUnit(e.target.value)}
          readOnly={!!pinned}
          placeholder="人"
        />
      </Field>
      <fieldset className="col-span-full grid grid-cols-2 gap-3 sm:grid-cols-3" hidden={current} disabled={current}>
        <Field label={basis === "暦月" ? "月初" : "公開日"}>
          <Input name={"start" + i} type="date" defaultValue={periodGoal?.start ?? japanDate(new Date()).slice(0, 7) + "-01"} required={!current} />
        </Field>
        {basis === "公開後"
          ? (
              <Field label="公開後の日数">
                <Input name={"days" + i} type="number" min={1} max={3650} required defaultValue={periodGoal?.days ?? 30} />
              </Field>
            )
          : <input name={"days" + i} type="hidden" value={periodGoal?.days ?? 30} />}
        <Field label="比較基準">
          <Input required={!current} name={"comparison" + i} defaultValue={periodGoal?.comparison ?? "前回の集計"} />
        </Field>
        <label className="flex items-center gap-2 text-xs" hidden={basis !== "暦月"}>
          <input type="checkbox" name={"repeat" + i} defaultChecked={periodGoal?.repeatMonthly} />
          毎月繰り返す
        </label>
        {choices.length > 0 && (
          <Field label="期間の実績がないときの参考値" className="col-span-full min-w-0">
            <NativeSelect className="w-full" name={"reference" + i} defaultValue={periodGoal?.referenceKey}>
              <option value="">同じ指標と単位の最新値</option>
              {options}
            </NativeSelect>
          </Field>
        )}
      </fieldset>
    </>
  );
};

export const ProfileForm = ({ business, sources, rows }: {
  business: Business | undefined; sources: BusinessSource[]; rows: Observation[];
}) => {
  const choices = metricSeries(rows).map((s) => s.latest).sort((a, b) => b.end.localeCompare(a.end));
  const navigate = useNavigate({ from: "/businesses" });
  const search = useSearch({ from: "/businesses" });
  const repos = useQuery(repositoriesQuery);
  const [indices, setIndices] = useState(() => business?.goals.map((_, i) => i) ?? [0]);
  const [featured, setFeatured] = useState(0);
  return (
    <div className="mx-auto max-w-3xl">
      <Section title={business ? "事業を編集" : "事業を登録"}>
        <SaveForm
          submit={business ? "変更を保存" : "事業を登録"}
          disabled={!repos.isSuccess}
          done={(id) => void navigate({ search: { id: business?.id ?? id, month: search.month }, replace: true })}
          build={(form) => {
            const profile = {
              name: field(form, "name"),
              policy: field(form, "policy"),
              repositoryId: field(form, "repositoryId") || null,
              delegateReview: form.has("delegateReview"),
              goals: [featured, ...indices.filter((index) => index !== featured)].map((i) => readGoal(form, i)),
            };
            return business ? { kind: "edit", businessId: business.id, profile } : { kind: "register", profile };
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="事業名">
              <Input required name="name" maxLength={160} defaultValue={business?.name} />
            </Field>
            <Field label="制作リポジトリ">
              <NativeSelect
                className="w-full"
                name="repositoryId"
                key={String(repos.isSuccess)}
                defaultValue={business?.repositoryId ?? ""}
              >
                <option value="">未選択</option>
                {business?.repositoryId && !repos.data?.some((r) => r.id === business.repositoryId) && (
                  <option value={business.repositoryId}>現在の設定を維持（一覧外）</option>
                )}
                {repos.data?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          {repos.error && <FormError>{repos.error.message}</FormError>}
          <Field label="運営方針">
            <Textarea name="policy" defaultValue={business?.policy} maxLength={2000} />
          </Field>
          <h3 className="mt-2 font-semibold">目標と比較基準</h3>
          {indices.map((i) => {
            const g = business?.goals[i];
            return (
              <fieldset key={i} className="grid min-w-0 grid-cols-2 gap-3 rounded-xl border p-4 sm:grid-cols-3">
                {indices.length > 1 && (
                  <label className="col-span-full flex items-center gap-2 text-sm">
                    <input type="radio" name="featured" checked={featured === i} onChange={() => setFeatured(i)} />
                    一覧に表示する指標
                  </label>
                )}
                <GoalFields goal={g} i={i} choices={choices} />
                {sources.length > 0 && (
                  <Field label="更新の依頼先" className="col-span-full">
                    <NativeSelect className="w-full" name={"source" + i} defaultValue={g?.sourceId}>
                      <option value="">未設定</option>
                      {sources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
                    </NativeSelect>
                  </Field>
                )}
                {indices.length > 1 && (
                  <Button
                    type="button"
                    className="self-end"
                    variant="ghost"
                    onClick={() => {
                      const remaining = indices.filter((n) => n !== i);
                      if (featured === i) setFeatured(remaining[0]!);
                      setIndices(remaining);
                    }}
                  >
                    目標を外す
                  </Button>
                )}
              </fieldset>
            );
          })}
          <Button
            variant="outline"
            type="button"
            onClick={() => setIndices([...indices, Math.max(business?.goals.length ?? 0, ...indices) + 1])}
          >
            目標を追加
          </Button>
          <label className="flex items-start gap-2 rounded-lg bg-muted p-3 text-xs leading-5">
            <input className="mt-1" name="delegateReview" type="checkbox" defaultChecked={business?.delegateReview} />
            <span>取得で数値や状態が変わったら、この事業の集計・施策・判断・作業状況と直近 3 件の相談を Claude に渡して分析だけを委任する（利用料が発生する場合があります）。</span>
          </label>
        </SaveForm>
      </Section>
    </div>
  );
};
