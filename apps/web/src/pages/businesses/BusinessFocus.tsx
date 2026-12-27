import { lastSyncFailure, type BusinessWorkspace, type Experiment } from "@life-console/contracts";
import { Link, useSearch } from "@tanstack/react-router";
import { ChevronLeft, X } from "lucide-react";

import { buttonVariants } from "../../components/ui/Button";

import { goalGap, quantity, type PortfolioEntry } from "./business-portfolio";
import { RequestUpdate } from "./BusinessSync";
import { decisionSearch, displayTime, money } from "./queries";
import { ReferenceValue } from "./ReferenceValue";

const Decision = ({ action, workspace, metric }: { action: Experiment; workspace: BusinessWorkspace; metric: string }) => {
  const { month } = useSearch({ from: "/businesses" });
  const target = decisionSearch(workspace, action, month);
  const weekly = target.view === "review";
  return (
    <div className="grid gap-3 py-5 text-sm">
      <h3 className="text-lg leading-snug font-semibold">{action.change}</h3>
      {action.checkAt && (
        <p className={Date.parse(action.checkAt) <= Date.now() ? "text-destructive" : "text-muted-foreground"}>
          確認期限
          {" "}
          {displayTime(action.checkAt)}
        </p>
      )}
      {action.metric !== metric && !weekly && (
        <p className="text-muted-foreground">
          評価指標
          {" "}
          {action.metric}
        </p>
      )}
      <p className="whitespace-pre-line">{action.hypothesis}</p>
      <details>
        <summary className="cursor-pointer text-primary">判断の根拠</summary>
        <p className="mt-2 whitespace-pre-line">{action.baseline}</p>
        <p className="mt-2">
          見送り条件
          {" "}
          {action.stop}
        </p>
      </details>
      <Link
        to="/businesses"
        search={target}
        className={buttonVariants({ variant: "link", className: "w-fit px-0" })}
      >
        {weekly ? "週次の配分を見直す" : "判断を記録する"}
      </Link>
    </div>
  );
};

export const BusinessFocus = ({ entry, workspace }: { entry: PortfolioEntry; workspace: BusinessWorkspace }) => {
  const { business, goal, latest, total, progress, state, source, next } = entry;
  const hasSources = workspace.sources.some((item) => item.businessId === business.id);
  const { month } = useSearch({ from: "/businesses" });
  return (
    <aside
      aria-label={business.name + "の判断材料"}
      className="min-w-0 divide-y text-sm @min-[53rem]/portfolio:sticky @min-[53rem]/portfolio:top-6 @min-[53rem]/portfolio:max-h-[calc(100dvh-3rem)] @min-[53rem]/portfolio:overflow-auto"
    >
      <div className="flex items-center justify-between gap-3 pb-4">
        <Link
          from="/businesses"
          search={(prev) => ({ ...prev, focus: undefined })}
          className="flex min-h-8 min-w-8 items-center justify-center gap-1 text-primary @min-[53rem]/portfolio:order-last"
          aria-label="事業一覧に戻る"
        >
          <ChevronLeft className="size-4 @min-[53rem]/portfolio:hidden" />
          <span className="@min-[53rem]/portfolio:hidden">事業一覧</span>
          <X className="hidden size-5 @min-[53rem]/portfolio:block" />
        </Link>
        <Link to="/businesses" search={{ month, id: business.id, view: "overview" }} className="font-medium text-primary hover:underline">
          事業の詳細
        </Link>
      </div>
      <div className="grid gap-3 py-4">
        <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
          <span>{goal.basis === "最新値" ? "最新値" : "目標期間 " + goal.start + " 〜 " + entry.end}</span>
          <Link className="text-primary hover:underline" to="/businesses" search={{ month, id: business.id, view: "edit" }}>
            {entry.canSelect ? "実績を選ぶ" : "目標を編集"}
          </Link>
        </div>
        <table aria-label="指標ごとの実績" className="w-full text-right tabular-nums">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="pb-2 text-left font-medium">指標</th>
              {entry.previous && <th className="pb-2 pl-2 font-medium" title={entry.previous.end}>前回</th>}
              <th className="pb-2 pl-2 font-medium">実績</th>
              <th className="pb-2 pl-2 font-medium">目標</th>
            </tr>
          </thead>
          <tbody>
            {[entry, ...entry.comparisons()].map((row, index) => (
              <tr key={index}>
                <th scope="row" className="py-1.5 text-left font-medium">{row.goal.metric}</th>
                {row.previous && <td className="py-1.5 pl-2 text-muted-foreground">{quantity(row.previous.value!, row.goal.unit)}</td>}
                <td className="py-1.5 pl-2 font-semibold">{row.total === null ? (entry.reference ? "—" : state) : quantity(row.total, row.goal.unit)}</td>
                <td className="py-1.5 pl-2">{quantity(row.goal.value, row.goal.unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {progress !== null && total !== null && (
          <div className="flex justify-between gap-2 @min-[53rem]/portfolio:hidden">
            <span>
              達成率
              {" "}
              {progress}
              {" "}
              %
            </span>
            <span>{goalGap(total, goal.value, goal.unit)}</span>
          </div>
        )}
        {entry.reference && <ReferenceValue row={entry.reference} />}
        {latest && !entry.reference && (
          <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {latest.provider !== business.name && <span>{latest.provider}</span>}
            <span>{latest.subject}</span>
            {entry.previous && (
              <span>
                前回
                {" "}
                {entry.previous.end}
              </span>
            )}
            <span>
              {latest.period === "時点" ? latest.end + " 時点" : latest.period + " " + latest.end + " まで"}
            </span>
          </div>
        )}
      </div>
      {entry.decisions.map((action) => <Decision key={action.id} action={action} workspace={workspace} metric={goal.metric} />)}
      {next && !next.pending && (
        <Link
          className="grid gap-1 py-4 hover:underline"
          to="/businesses"
          search={decisionSearch(workspace, next, month)}
        >
          <span className="text-muted-foreground">
            次回確認
            {" "}
            {displayTime(next.checkAt)}
          </span>
          <strong>{next.change}</strong>
        </Link>
      )}
      <div className="grid gap-3 pt-4">
        {(total !== null || entry.reference) && (
          <span>
            数値更新
            {" "}
            {entry.changedAt ? displayTime(entry.changedAt) : "不明"}
          </span>
        )}
        {entry.fetchedAt && (
          <span className="text-muted-foreground">
            最終取得
            {" "}
            {displayTime(entry.fetchedAt)}
          </span>
        )}
        {source
          ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link to="/businesses" search={{ month, id: business.id, view: "sync" }} className="text-primary underline">
                  {source.name}
                  {lastSyncFailure(source.lastJob) && (
                    <span className="ml-2 text-destructive @min-[53rem]/portfolio:hidden">{lastSyncFailure(source.lastJob)}</span>
                  )}
                </Link>
                <RequestUpdate source={source} />
              </div>
            )
          : (
              <Link className="text-primary hover:underline" to="/businesses" search={{ month, id: business.id, view: hasSources ? "edit" : "sync" }}>
                {hasSources ? "更新の依頼先を選ぶ" : "取得元を追加する"}
              </Link>
            )}
        <div className="flex flex-wrap justify-between gap-2">
          <Link className="text-primary hover:underline" to="/businesses" search={{ month, id: business.id, view: "metrics" }}>
            実績を確認する
          </Link>
          {entry.net != null && (
            <span>
              手取り
              {" "}
              {money(entry.net)}
            </span>
          )}
        </div>
      </div>
    </aside>
  );
};
