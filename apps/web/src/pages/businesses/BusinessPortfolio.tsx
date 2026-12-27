import { japanDate, lastSyncFailure, sourceHealth, type BusinessWorkspace } from "@life-console/contracts";
import { Link, useSearch } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { EmptyState, Field } from "../../components/DesignSystem";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/input";
import { cn } from "../../lib/class-names";

import { goalGap, portfolioEntry, quantity, type PortfolioEntry } from "./business-portfolio";
import { BusinessFocus } from "./BusinessFocus";
import { SaveForm, SettlementMonth } from "./BusinessForms";
import { RequestUpdate } from "./BusinessSync";
import { displayTime, field, money } from "./queries";
import { ReferenceValue } from "./ReferenceValue";

const shortTime = (iso: string) => new Date(iso).toLocaleString("ja-JP", {
  timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit",
});

const PortfolioMonth = ({ entries, month, target }: { entries: PortfolioEntry[]; month: string; target: number | undefined }) => {
  const confirmed = entries.flatMap((entry) => entry.net ?? []);
  const net = confirmed.reduce((sum, value) => sum + value, 0);
  const missing = entries.length - confirmed.length;
  return (
    <div className="mb-7 flex flex-wrap items-start gap-x-5 gap-y-2 text-sm">
      <SettlementMonth month={month} />
      <div className="flex flex-1 flex-wrap items-center gap-x-5 gap-y-2 py-1.5">
        {confirmed.length > 0 && (
          <span className="whitespace-nowrap">
            確定手取り
            {" "}
            <strong className="tabular-nums">{money(net)}</strong>
          </span>
        )}
        {missing > 0 && confirmed.length > 0 && (
          <span className="whitespace-nowrap text-muted-foreground">
            未確定
            {" "}
            {missing}
            {" "}
            事業
          </span>
        )}
        {target !== undefined && entries.length > 0 && missing === 0 && (
          <span className="whitespace-nowrap">
            達成率
            {" "}
            {Math.round((net / target) * 100)}
            {" "}
            %
          </span>
        )}
        <details key={month}>
          <summary className="cursor-pointer whitespace-nowrap text-primary">
            {target ? "全体目標 " + money(target) : "全体目標を設定"}
          </summary>
          <div className="mt-3">
            <SaveForm submit="目標を保存" build={(form) => ({ kind: "goal", month, yen: Number(field(form, "yen")) })}>
              <Field label={month + " の手取り目標（円）"}>
                <Input name="yen" type="number" min={1} required defaultValue={target} />
              </Field>
            </SaveForm>
          </div>
        </details>
      </div>
    </div>
  );
};

const wideColumns = "@min-[51rem]/list:grid-cols-[minmax(8rem,1fr)_minmax(11rem,1.7fr)_5rem_7.5rem_6.5rem_6rem_1rem]";
const EntryRow = ({ entry, focus }: { entry: PortfolioEntry; focus: string | undefined }) => {
  const selected = focus === entry.business.id;
  const { business, goal, total, progress, source, state, decisions, next, changedAt } = entry;
  const action = decisions[0];
  const health = source && (lastSyncFailure(source.lastJob) ?? sourceHealth(source, new Date()));
  const urgent = action?.checkAt && Date.parse(action.checkAt) <= Date.now();
  return (
    <li
      className={cn(
        "relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-2 gap-y-2 px-2 py-4 text-sm tabular-nums @min-[51rem]/list:gap-x-3 @min-[51rem]/list:px-3",
        wideColumns,
        focus && "gap-y-1 py-3",
        selected ? "rounded-md bg-accent" : "hover:bg-muted/80",
      )}
    >
      <div className="grid gap-1">
        <Link
          from="/businesses"
          search={(prev) => ({ ...prev, focus: selected ? undefined : business.id })}
          aria-expanded={selected}
          className="font-semibold after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring @min-[51rem]/list:text-base"
        >
          {business.name}
        </Link>
        <span className="hidden text-muted-foreground @min-[51rem]/list:block">{goal.metric}</span>
      </div>
      <div className="col-span-full row-start-2 grid gap-1 empty:hidden @min-[51rem]/list:col-span-1 @min-[51rem]/list:col-start-2 @min-[51rem]/list:row-start-1">
        {entry.reference && <ReferenceValue row={entry.reference} />}
        {entry.canSelect && !focus && (
          <Link
            className="relative w-fit text-primary hover:underline"
            from="/businesses"
            search={({ month }) => ({ month, id: business.id, view: "edit" })}
            aria-label={business.name + "の実績を選ぶ"}
          >
            実績を選ぶ
          </Link>
        )}
        {total !== null && !focus && (
          <span className="flex flex-wrap items-baseline gap-x-2">
            <strong>{quantity(total, goal.unit)}</strong>
            <span className="text-muted-foreground">{"目標 " + quantity(goal.value, goal.unit)}</span>
          </span>
        )}
        {!focus && action && (
          <strong className="line-clamp-2 leading-snug" title={action.change}>{action.change}</strong>
        )}
        {!focus && !action && next && (
          <span className="hidden text-muted-foreground @min-[51rem]/list:block">
            {"次回確認 " + shortTime(next.checkAt!)}
          </span>
        )}
        {urgent && (
          <span className="text-xs text-destructive">
            期限超過
            {" "}
            {shortTime(action.checkAt!)}
          </span>
        )}
        {source && (health === "取得失敗" || health === "期限超過") && (
          <Link className="relative w-fit text-xs text-destructive underline" from="/businesses" search={({ month }) => ({ month, id: business.id, view: "sync" })}>
            {health === "期限超過" ? "取得期限超過" : health}
          </Link>
        )}
      </div>
      <div className="col-start-2 row-start-1 text-right @min-[51rem]/list:col-start-3">
        {progress === null
          ? (
              <span className="text-sm text-muted-foreground">{entry.reference ? "—" : state}</span>
            )
          : (
              <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2">
                <span className="text-xs text-muted-foreground @min-[51rem]/list:hidden">達成率</span>
                <strong className="text-lg font-semibold">
                  {progress}
                  {" "}
                  %
                </strong>
              </span>
            )}
      </div>
      <span className="col-start-1 row-start-3 text-muted-foreground @min-[51rem]/list:hidden">{goal.metric}</span>
      {total !== null && (
        <span className="col-span-2 col-start-2 row-start-3 self-end text-right @min-[51rem]/list:col-span-1 @min-[51rem]/list:col-start-4 @min-[51rem]/list:row-start-1 @min-[51rem]/list:self-center">
          {goalGap(total, goal.value, goal.unit)}
        </span>
      )}
      {(total !== null || entry.reference) && !focus && (
        <span className="col-start-1 row-start-4 text-xs text-muted-foreground @min-[51rem]/list:col-start-5 @min-[51rem]/list:row-start-1 @min-[51rem]/list:text-right @min-[51rem]/list:text-sm">
          <span className="@min-[51rem]/list:hidden">数値更新 </span>
          {changedAt ? <time dateTime={changedAt} title={displayTime(changedAt)}>{shortTime(changedAt)}</time> : "不明"}
        </span>
      )}
      {source && !focus && (
        <div className="relative col-span-2 col-start-2 row-start-4 justify-self-end @min-[51rem]/list:col-span-1 @min-[51rem]/list:col-start-6 @min-[51rem]/list:row-start-1">
          <RequestUpdate source={source} compact />
        </div>
      )}
      <ChevronRight className="col-start-3 row-start-1 size-4 text-muted-foreground @min-[51rem]/list:col-start-7" />
    </li>
  );
};

const EntryGroup = ({ entries, focus, priority }: { entries: PortfolioEntry[]; focus: string | undefined; priority: boolean }) => {
  const [count, setCount] = useState(8);
  if (!entries.length) return null;
  const shown = Math.max(count, entries.findIndex((entry) => entry.business.id === focus) + 1);
  return (
    <section>
      <div className={cn("grid items-center gap-3 border-b px-2 pb-3 text-right text-xs text-muted-foreground @min-[51rem]/list:px-3", wideColumns)}>
        <h2 className={cn("text-left text-lg font-semibold @min-[51rem]/list:col-span-2", priority ? "text-primary" : "text-foreground")}>
          {priority ? "要判断" : "経過を見る"}
        </h2>
        <span className="hidden @min-[51rem]/list:block">達成率</span>
        <span className="hidden @min-[51rem]/list:block">目標との差</span>
        <span className="hidden @min-[51rem]/list:block">数値更新</span>
      </div>
      <ul className="divide-y">
        {entries.slice(0, shown).map((entry) => <EntryRow key={entry.business.id} entry={entry} focus={focus} />)}
      </ul>
      {shown < entries.length && <Button variant="link" onClick={() => setCount(shown + 8)}>もっと見る</Button>}
    </section>
  );
};

export const BusinessPortfolio = ({ workspace }: { workspace: BusinessWorkspace }) => {
  const search = useSearch({ from: "/businesses" });
  const now = new Date();
  const month = search.month ?? japanDate(now).slice(0, 7);
  const entries = workspace.businesses.map((business) => portfolioEntry(business, workspace, month, now.getTime()));
  const selected = entries.find((entry) => entry.business.id === search.focus);
  const focus = selected?.business.id;
  const target = workspace.goals.find((goal) => goal.month === month)?.yen;
  return (
    <div className="@container/portfolio">
      <div className={cn(selected && "grid items-start gap-8 @min-[53rem]/portfolio:grid-cols-[1.15fr_1fr]")}>
        <div className={cn("min-w-0", selected && "hidden @min-[53rem]/portfolio:block")}>
          <PortfolioMonth month={month} entries={entries} target={target} />
          {!entries.length && <EmptyState>事業を登録すると、目標と実績を確認できます。</EmptyState>}
          <div className="@container/list space-y-9">
            <EntryGroup entries={entries.filter((entry) => entry.decisions.length > 0)} focus={focus} priority />
            <EntryGroup entries={entries.filter((entry) => !entry.decisions.length)} focus={focus} priority={false} />
          </div>
        </div>
        {selected && <BusinessFocus key={selected.business.id} entry={selected} workspace={workspace} />}
      </div>
    </div>
  );
};
