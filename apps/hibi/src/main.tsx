import {
  ChevronLeft,
  ChevronRight,
  House,
  Plus,
  RefreshCw,
  Scale,
  SlidersHorizontal,
  UserRound,
  UsersRound,
  Utensils,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import type { Auth, Status } from "../shared";

import { go, load, post, request, shift, stamp, today, type Model, type Run } from "./client";
import { Editor, History } from "./records";
import { Brand, Directory, EntryList, Privacy, Profile, ProfileForm } from "./social";
import "./style.css";

const titles: Record<string, string> = {
  feed: "タイムライン",
  meal: "食事の記録",
  weight: "体重の記録",
  me: "マイプロフィール",
  person: "プロフィール",
  privacy: "公開範囲",
  name: "プロフィールを編集",
  people: "メンバー",
  admin: "参加の管理",
  add: "記録を追加",
  new: "新しい記録",
  edit: "記録の詳細",
  sync: "Life Console 連携",
  preview: "相手からの見え方",
  sport: "Strava 連携",
};
const labels: Record<Status, string> = {
  new: "参加を申請する",
  pending: "承認を待っています",
  approved: "承認済み",
  denied: "申請は承認されませんでした",
  paused: "利用を停止しています",
};
const Account = ({ auth, run }: { auth: Auth; run: Run }) => {
  const { user } = auth;
  return (
    <section className="account stack">
      <Brand />
      {!user
        ? (
            <>
              <h1>
                食事と体重を記録して
                <br />
                仲間と共有する
              </h1>
              <p>管理者が参加を承認した後に使えます。記録は自分だけに見える状態から始まります。</p>
              {auth.google && (
                <a href="/api/google" className="button primary">
                  Google で続ける
                </a>
              )}
              {auth.local && (
                <form className="panel stack" action="/api/local" method="post">
                  <label>
                    ローカル検証用の会員
                    <select name="id">
                      <option value="owner">はる（管理者）</option>
                      <option value="aoi">あおい</option>
                      <option value="yuu">悠</option>
                      <option value="natsu">なつ</option>
                    </select>
                  </label>
                  <button className="primary">ローカルでログイン</button>
                  <small>架空の会員です。Google には接続しません。</small>
                </form>
              )}
            </>
          )
        : (
            <>
              <h1>{labels[user.status]}</h1>
              {user.status === "new"
                ? (
                    <ProfileForm run={run} user={user} />
                  )
                : (
                    <>
                      <p>
                        {user.name}
                        {" "}
                        さん
                      </p>
                      <button onClick={() => location.reload()}>状態を確認</button>
                    </>
                  )}
              <button className="clear" onClick={() => run(() => post("logout"), "feed")}>
                ログアウト
              </button>
            </>
          )}
    </section>
  );
};
const Admin = ({ model, run }: { model: Model; run: Run }) => (
  <div className="stack">
    <div className="mint">申請を確認して参加を許可します。非公開の記録は閲覧できません。</div>
    {!model.applicants.length && <p>申請はありません。</p>}
    {model.applicants.map((a) => {
      const decide = (status: Status) => {
        if (
          status === "approved"
          || confirm(status === "paused" ? "利用を停止し、記録を非公開にしますか？" : "申請を却下しますか？")
        )
          run(() => post("admin/members/" + a.id, { status }));
      };
      return (
        <article className="panel stack" key={a.id}>
          <div className="row between">
            <b>{a.name}</b>
            <span className="tag">{a.status === "pending" ? "申請中" : labels[a.status]}</span>
          </div>
          <small>{a.email}</small>
          <div className="row">
            {a.status === "pending" && <button onClick={() => decide("denied")}>却下</button>}
            {a.status === "approved"
              ? (
                  <button className="danger" onClick={() => decide("paused")}>
                    利用を停止する
                  </button>
                )
              : (
                  <button className="primary" onClick={() => decide("approved")}>
                    {a.status === "paused" ? "利用を再開" : "承認する"}
                  </button>
                )}
          </div>
        </article>
      );
    })}
  </div>
);
const Dashboard = ({ model, run, auth }: { model: Model; run: Run; auth: Auth }) => {
  const { user, page, id, view, to } = model;
  const manage = page === "meal" || page === "weight" || (page === "sync" && user.linked);
  const ranged = manage || ["me", "person", "preview", "feed"].includes(page);
  const datePath = (v: string) => "#" + page + "/" + (id ?? "") + "/" + v;
  const links = [
    ["feed", "タイムライン", House],
    ["meal", "食事", Utensils],
    user.linked ? (["sync", "連携", RefreshCw] as const) : (["add", "追加", Plus] as const),
    ["weight", "体重", Scale],
    ["me", "自分", UserRound],
  ] as const;
  const content = () => {
    if (manage) return <History model={model} run={run} ai={auth.ai} />;
    if (page === "new" || page === "edit") return <Editor model={model} run={run} ai={auth.ai} />;
    if (page === "privacy") return <Privacy model={model} run={run} />;
    if (page === "name") return <ProfileForm user={user} run={run} />;
    if (page === "people") return <Directory model={model} />;
    if (page === "me" || page === "person" || (page === "preview" && id)) return <Profile model={model} run={run} />;
    if (page === "admin" && user.admin) return <Admin model={model} run={run} />;
    if (page === "add" && !user.linked)
      return (
        <div className="stack">
          <a className="button hot" href="#new/meal">
            <Utensils />
            食事を記録
          </a>
          <a className="button primary" href="#new/weight">
            <Scale />
            体重を記録
          </a>
        </div>
      );
    if (page === "sport")
      return (
        <div className="stack">
          <div className="mint">
            <b>自分だけの運動記録</b>
            <p>ほかの会員や食事の解析には共有しません。</p>
          </div>
          {!auth.stravaAvailable
            ? (
                <p>Strava の接続設定がまだありません。</p>
              )
            : !user.strava
                ? (
                    <a className="button primary" href="/api/strava">
                      Strava に接続
                    </a>
                  )
                : (
                    <>
                      <button
                        onClick={() => {
                          if (confirm("このアプリに保存した接続情報を削除しますか？"))
                            run(() => request("strava", { method: "DELETE" }));
                        }}
                      >
                        接続情報を削除
                      </button>
                      <a href="https://www.strava.com/settings/apps" rel="noreferrer">
                        Strava でアクセス許可を管理
                      </a>
                      {model.sport?.error && <p role="alert">{model.sport.error}</p>}
                      {model.sport?.activities?.length === 0 && <p>運動記録はありません。</p>}
                      {model.sport?.activities?.map((a, i) => (
                        <section className="soft" key={i}>
                          <small>{stamp(a.start_date)}</small>
                          <h3>{a.name}</h3>
                          <b>
                            {(a.distance / 1000).toFixed(2)}
                            {" "}
                            km
                            {Math.round(a.moving_time / 60)}
                            {" "}
                            分
                          </b>
                        </section>
                      ))}
                    </>
                  )}
        </div>
      );
    return (
      <>
        <EntryList model={model} items={view.feed} run={run} feed />
        {!view.feed.length && (
          <a className="button" href="#people">
            <UsersRound />
            仲間を探す
          </a>
        )}
      </>
    );
  };
  return (
    <>
      <header className="row">
        {!links.some(([key]) => page === key) && (
          <button className="clear" aria-label="戻る" onClick={() => (history.length > 1 ? history.back() : go("feed"))}>
            <ChevronLeft />
          </button>
        )}
        <h2>
          {page === "sync" && !user.linked
            ? "タイムライン"
            : page === "new"
              ? id === "meal"
                ? "食事を記録"
                : "体重を記録"
              : (titles[page] ?? titles.feed)}
        </h2>
        <span className="push" />
        {page === "feed" && (
          <a aria-label="メンバー一覧" className="icon" href="#people">
            <UsersRound />
          </a>
        )}
        {ranged && (
          <a aria-label="公開範囲" className="icon" href="#privacy">
            <SlidersHorizontal />
          </a>
        )}
      </header>
      {view.sourceFailed && (
        <div role="alert" className="error">
          {user.linked ? "Life Console の記録を取得できません。" : "一部の記録を取得できません。"}
        </div>
      )}
      {content()}
      {ranged && (
        <div className="row between period">
          <a className="icon" aria-label="前の 31 日間" href={datePath(shift(to, -31))}>
            <ChevronLeft />
          </a>
          <label>
            表示終了日
            <input
              type="date"
              value={to}
              max={today()}
              onChange={(e) => {
                if (e.target.value) go(datePath(e.target.value));
              }}
            />
          </label>
          {to < today() ? <a href={datePath(today())}>今日へ</a> : <ChevronRight aria-hidden="true" />}
        </div>
      )}
      <nav>
        {links.map(([key, title, Icon]) => (
          <a key={key} aria-current={page === key ? "page" : undefined} href={"#" + key}>
            <Icon />
            {title}
          </a>
        ))}
      </nav>
    </>
  );
};
const App = () => {
  const [hash, setHash] = useState(location.hash.slice(1) || "feed");
  const [state, setState] = useState<Awaited<ReturnType<typeof load>>>();
  const [version, bump] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(
    location.search.includes("error=") ? "認証を完了できませんでした。再度お試しください。" : "",
  );
  const [failure, setFailure] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    const navigate = () => {
      setHash(location.hash.slice(1) || "feed");
      setState(undefined);
      document.querySelector("main")?.scrollTo(0, 0);
    };
    const refresh = () => {
      if (!lock.current) bump((v) => v + 1);
    };
    window.addEventListener("hashchange", navigate);
    window.addEventListener("focus", refresh);
    const timer = setInterval(() => {
      if (!document.hidden && location.hash !== "#sport") refresh();
    }, 60000);
    return () => {
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("focus", refresh);
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    let alive = true;
    void load(hash)
      .then((next) => {
        if (alive) {
          setFailure(false);
          setState(next);
        }
      })
      .catch((err: Error) => {
        if (alive) {
          setState(undefined);
          setFailure(true);
          setMessage(err.message);
        }
      });
    return () => {
      alive = false;
    };
  }, [hash, version]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 4500);
    return () => clearTimeout(timer);
  }, [message]);
  const run: Run = (work, next, notice) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    void work()
      .then((result) => {
        const warning = result && typeof result === "object" && "warning" in result ? result.warning : null;
        setMessage(typeof warning === "string" ? warning : (notice ?? ""));
        if (next && hash !== next) go(next);
        else bump((v) => v + 1);
      })
      .catch((e: Error) => setMessage(e.message))
      .finally(() => {
        lock.current = false;
        setBusy(false);
      });
  };
  return (
    <div className="layout">
      <aside>
        <a href="#feed">
          <Brand />
        </a>
        <p>毎日の食事と体重の記録</p>
      </aside>
      <main>
        {message && (
          <button role="status" className="notice" onClick={() => setMessage("")}>
            {message}
            {" ×"}
          </button>
        )}
        <fieldset disabled={busy}>
          {state
            ? (
                state.session
                  ? (
                      <Dashboard key={hash + state.session.user.id} model={state.session} auth={state.auth} run={run} />
                    )
                  : (
                      <Account auth={state.auth} run={run} />
                    )
              )
            : failure
              ? (
                  <div className="stack">
                    <button onClick={() => bump((v) => v + 1)}>再試行</button>
                    <a href="#feed">タイムラインへ</a>
                  </div>
                )
              : (
                  <p aria-live="polite">読み込み中…</p>
                )}
        </fieldset>
        {busy && <div className="notice">処理中…</div>}
      </main>
    </div>
  );
};
createRoot(document.getElementById("root")!).render(<App />);
