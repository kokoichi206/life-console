import {
  japanDate,
  goalSeries,
  goalForMonth,
  netIncome,
  sourceHealth,
} from "@life-console/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";

import { EmptyState, FormError, Panel } from "../../components/DesignSystem";
import { PageHeader } from "../../components/PageHeader";
import { Badge } from "../../components/ui/badge";
import { Button, buttonVariants } from "../../components/ui/Button";
import { repositoriesQuery } from "../../features/repositories/queries";

import { BusinessActions, BusinessTasks } from "./BusinessActions";
import { ProfileForm, Section } from "./BusinessForms";
import { BusinessMetrics, MetricList } from "./BusinessMetrics";
import { BusinessPending } from "./BusinessPending";
import { BusinessPortfolio } from "./BusinessPortfolio";
import { BusinessReview } from "./BusinessReview";
import { BusinessSync } from "./BusinessSync";
import { businessQuery, decisionSearch, displayTime, money, views, type Detail } from "./queries";

const Summary = ({ business, workspace, month }: Detail & { month: string }) => {
  const rows = workspace.observations.filter((r) => r.businessId === business.id);
  const actions = workspace.experiments.filter((a) => a.businessId === business.id);
  const next = actions.flatMap((a) => (a.checkAt ? [a.checkAt] : [])).sort()[0];
  const now = Date.now();
  const pending = actions.filter((a) => a.pending && (!a.checkAt || Date.parse(a.checkAt) > now));
  const overdue = actions.filter((a) => a.checkAt && Date.parse(a.checkAt) <= now);
  const last = rows
    .map((r) => r.fetchedAt)
    .sort()
    .at(-1);
  const sources = workspace.sources.filter((s) => s.businessId === business.id);
  const closing = workspace.closings.find((c) => c.businessId === business.id && c.month === month);
  return (
    <Panel className="min-w-0 gap-4 px-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">目標の進捗</h2>
        <Link from="/businesses" search={({ month }) => ({ month, id: business.id, view: "actions" })} className="flex flex-wrap gap-1">
          <Badge variant={pending.length ? "secondary" : "outline"}>
            判断待ち
            {" "}
            {pending.length}
            {" "}
            件
          </Badge>
          {overdue.length > 0 && (
            <Badge variant="destructive">
              期限超過
              {" "}
              {overdue.length}
              {" "}
              件
            </Badge>
          )}
        </Link>
      </div>
      {business.policy && <p className="whitespace-pre-line text-sm text-muted-foreground">{business.policy}</p>}
      <div className="divide-y">
        {business.goals.map((goal, i) => {
          const g = goalForMonth(goal, month);
          const { series: matches, match: series, total, progress } = goalSeries(g, rows);
          const daily = series?.latest.period === "日別";
          return (
            <div className="grid gap-2 py-3" key={i}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                <span className="text-sm font-semibold">{g.metric}</span>
                <span className="text-xs text-muted-foreground">
                  <strong className="text-base text-foreground tabular-nums">
                    {!series
                      ? matches.length
                        ? "複数の集計"
                        : "未取得"
                      : total !== null
                        ? total.toLocaleString("ja-JP") + " " + g.unit
                        : daily && series.latest.state === "確認済み"
                          ? "日別集計待ち"
                          : series.latest.state}
                  </strong>
                  {" "}
                  / 目標
                  {" "}
                  {g.value.toLocaleString("ja-JP")}
                  {" "}
                  {g.unit}
                </span>
              </div>
              {series && (
                <span className="text-xs text-muted-foreground">
                  {series.latest.provider}
                  {" "}
                  /
                  {" "}
                  {series.latest.subject}
                  {" "}
                  ・
                  {series.latest.period}
                  {daily && (total === null
                    ? "（直近 " + series.latest.end + " は " + (series.latest.state === "確認済み" ? series.latest.value + " " + g.unit : series.latest.state) + "）"
                    : "の合計")}
                </span>
              )}
              {progress !== null && (
                <div className="flex items-center gap-2">
                  <progress
                    className="h-1.5 flex-1 appearance-none overflow-hidden rounded-full bg-muted accent-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
                    value={Math.max(0, progress)}
                    max={100}
                    aria-label={g.metric + " の達成率"}
                  />
                  <span className="text-xs font-semibold text-primary">
                    {progress}
                    {" "}
                    %
                  </span>
                </div>
              )}
              <div className="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
                <span>
                  {g.basis === "暦月" ? g.start.slice(0, 7) : g.start + " から " + g.days + " 日間"}
                  {" "}
                  ・
                  {" "}
                  {g.comparison}
                </span>
                <span>
                  {series?.delta == null
                    ? "前回差 —"
                    : (daily ? "直近の日別前回差 " : "前回差 ") + (series.delta > 0 ? "+" : "") + series.delta + " " + g.unit}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-auto grid gap-2 border-t pt-4 text-xs text-muted-foreground">
        <div className="flex flex-wrap justify-between gap-2">
          <span>
            {month}
            {" "}
            の手取り
          </span>
          <strong className="text-foreground">{closing ? money(netIncome(closing.closing)) : "未確認"}</strong>
        </div>
        <div className="flex flex-wrap justify-between gap-2">
          <span>
            最終取得
            {" "}
            {displayTime(last)}
          </span>
          <span>
            次回確認
            {" "}
            {displayTime(next)}
          </span>
        </div>
        {sources.map((s) => (
          <Link className="text-primary underline" key={s.id} from="/businesses" search={({ month }) => ({ month, id: business.id, view: "sync" })}>
            {s.name}
            {" "}
            ・
            {" "}
            {sourceHealth(s, new Date())}
          </Link>
        ))}
      </div>
    </Panel>
  );
};

const Overview = ({ business, workspace }: Detail) => {
  const search = useSearch({ from: "/businesses" });
  const repos = useQuery(repositoriesQuery);
  const actions = workspace.experiments.filter((a) => a.businessId === business.id && (a.pending || a.checkAt));
  const links = workspace.links.filter((l) => l.businessId === business.id);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Summary business={business} workspace={workspace} month={search.month ?? japanDate(new Date()).slice(0, 7)} />
      <div className="grid min-w-0 gap-4">
        <Section
          title="次の確認"
          action={(
            <Link from="/businesses" search={({ month }) => ({ month, id: business.id, view: "actions" })} className="text-sm text-primary">
              施策・判断へ
            </Link>
          )}
        >
          {actions.map((a) => (
            <Link
              key={a.id}
              to="/businesses"
              search={decisionSearch(workspace, a, search.month)}
              className="grid gap-1 rounded-xl bg-muted/60 p-3"
            >
              <strong>{a.change}</strong>
              <span className="text-xs">
                {a.pending ? "判断待ち " : ""}
                {a.checkAt ? displayTime(a.checkAt) + " に確認" : ""}
              </span>
              <span className="whitespace-pre-line text-xs text-muted-foreground">{a.baseline}</span>
            </Link>
          ))}
          {!actions.length && <EmptyState>確認待ちの施策はありません。</EmptyState>}
          <p className="text-xs text-muted-foreground">
            作業先
            {" "}
            {repos.data?.find((r) => r.id === business.repositoryId)?.name ?? "未選択"}
            {" "}
            ・ 関連タスク
            {" "}
            {links.length}
            {" "}
            件
          </p>
        </Section>
        <Section title="最新の実績">
          <MetricList rows={workspace.observations.filter((r) => r.businessId === business.id)} compact />
        </Section>
      </div>
    </div>
  );
};

export const BusinessesPage = () => {
  const search = useSearch({ from: "/businesses" });
  const history = search.view === "tasks" || search.view === "actions" || search.view === "review";
  const { data: workspace, error, refetch } = useQuery(businessQuery(history ? "all" : "summary"));
  const business = workspace?.businesses.find((b) => b.id === search.id);
  if (!workspace && !error) return <BusinessPending />;
  const view = search.view ?? "overview";
  const focused = workspace?.businesses.find((entry) => entry.id === search.focus);
  const title
    = view === "register" ? "事業の登録" : view === "review" ? "統括 AI と週次レビュー" : (business?.name ?? "事業一覧");
  return (
    <div className="@container/page min-w-0 wrap-anywhere">
      {focused && <div className="@min-[53rem]/page:hidden"><PageHeader title={focused.name} /></div>}
      <div className={focused ? "hidden @min-[53rem]/page:block" : undefined}>
        <PageHeader
          title={title}
          actions={(
            <div className="flex flex-wrap gap-2">
              {(search.id || search.view) && (
                <Link className={buttonVariants({ variant: "outline" })} to="/businesses" search={{ month: search.month }}>
                  事業一覧
                </Link>
              )}
              {view !== "review" && view !== "register" && (
                <Link
                  className={buttonVariants({ variant: "outline" })}
                  to="/businesses"
                  search={{ view: "review", id: business?.id, month: search.month }}
                >
                  週次レビュー
                </Link>
              )}
              {!search.id && !search.view && (
                <Link className={buttonVariants({ variant: focused ? "outline" : "default" })} from="/businesses" search={({ month }) => ({ month, view: "register" })}>
                  事業を登録
                </Link>
              )}
            </div>
          )}
        />
      </div>
      {error && (
        <div className="mb-4 flex items-center gap-3">
          <FormError>{error.message}</FormError>
          <Button variant="outline" onClick={() => void refetch()}>
            再試行
          </Button>
        </div>
      )}
      {workspace && (
        <div key={view === "review" ? view : String(search.id) + view}>
          {view === "register"
            ? (
                <ProfileForm business={undefined} sources={[]} />
              )
            : search.id && !business
              ? (
                  <EmptyState>事業が見つかりません。</EmptyState>
                )
              : view === "review"
                ? (
                    <BusinessReview workspace={workspace} selected={business} />
                  )
                : business
                  ? (
                      <div className="grid min-w-0 gap-4">
                        <nav aria-label="事業の詳細" className="flex flex-wrap gap-1.5">
                          {Object.entries(views).map(([key, label]) => (
                            <Link
                              key={key}
                              to="/businesses"
                              search={{ id: business.id, view: key as keyof typeof views, month: search.month }}
                              className={buttonVariants({ size: "sm", variant: view === key ? "default" : "outline" })}
                            >
                              {label}
                            </Link>
                          ))}
                        </nav>
                        {view === "overview" && <Overview business={business} workspace={workspace} />}
                        {view === "edit" && <ProfileForm business={business} sources={workspace.sources.filter((source) => source.businessId === business.id)} />}
                        {view === "metrics" && <BusinessMetrics business={business} workspace={workspace} />}
                        {view === "actions" && <BusinessActions business={business} workspace={workspace} />}
                        {view === "tasks" && <BusinessTasks business={business} workspace={workspace} />}
                        {view === "sync" && <BusinessSync business={business} workspace={workspace} />}
                      </div>
                    )
                  : (
                      <BusinessPortfolio workspace={workspace} />
                    )}
        </div>
      )}
    </div>
  );
};
