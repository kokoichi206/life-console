import { CheckCircle2, ChevronRight, Eye, Heart, LockKeyhole, Scale, Utensils, UsersRound } from "lucide-react";
import { useState, type ReactNode } from "react";

import { canSee, scopes, type Entry, type Member, type Policy, type Session } from "../shared";

import { go, post, stamp, type Model, type Run } from "./client";

export const Brand = () => (
  <div className="brand">
    <span>
      <i />
      <i />
      <i />
      <i />
    </span>
    hibi
  </div>
);
export const Avatar = ({ person }: { person: Pick<Member, "id" | "name"> }) => (
  <span className={"avatar p" + (person.id.charCodeAt(0) % 4)}>{Array.from(person.name)[0]}</span>
);
export const Toggle = ({
  value,
  onChange,
  children,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
  children: ReactNode;
}) => (
  <label className="toggle">
    {children}
    <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
  </label>
);
const relation = (person: Member) =>
  person.following ? (person.follower ? "相互フォロー" : "フォロー中") : person.follower ? "フォロワー" : "未フォロー";
export const Directory = ({ model }: { model: Model }) => (
  <div className="stack">
    <small>名前を選ぶとプロフィールからフォローできます。</small>
    {model.view.members.map((person) => (
      <a className="row entry" key={person.id} href={person.id === model.user.id ? "#me" : "#person/" + person.id}>
        <Avatar person={person} />
        <b>{person.name}</b>
        <small className="push">{person.id === model.user.id ? "自分" : relation(person)}</small>
        <ChevronRight />
      </a>
    ))}
  </div>
);
export const Graph = ({ items }: { items: Entry[] }) => {
  const points = items
    .filter((r) => r.kg !== null)
    .slice(0, 31)
    .reverse();
  if (!points.length) return null;
  const ns = points.map((r) => r.kg!),
    min = Math.min(...ns),
    span = Math.max(...ns) - min;
  const coords = ns.map((v, i) => [8 + (304 * i) / Math.max(1, ns.length - 1), span ? 92 - (78 * (v - min)) / span : 53]);
  return (
    <section className="soft">
      <small>直近の体重</small>
      <div className="num">
        {ns.at(-1)}
        {" "}
        <small>kg</small>
      </div>
      {points.length > 1 && (
        <>
          <svg viewBox="0 0 320 108" className="graph" role="img" aria-label="体重の推移">
            {[14, 53, 92].map((y) => (
              <line key={y} x1="0" x2="320" y1={y} y2={y} />
            ))}
            <polyline points={coords.map((p) => p.join(",")).join(" ")} />
            {coords.map(([x, y], i) => (
              <circle key={points[i]!.id} cx={x} cy={y} r="3" />
            ))}
          </svg>
          <div className="row between">
            <small>{stamp(points[0]!.date)}</small>
            <small>
              {points.length}
              {" "}
              件
            </small>
            <small>{stamp(points.at(-1)!.date)}</small>
          </div>
        </>
      )}
    </section>
  );
};
export const Pictures = ({ item }: { item: Entry }) => (
  <div className="photos">
    {item.photos.map((src) => (
      <a href={src} key={src} target="_blank" rel="noreferrer">
        <img loading="lazy" src={src} alt={item.title} />
      </a>
    ))}
  </div>
);
export const EntryList = ({
  items,
  model,
  run,
  feed = false,
}: {
  items: Entry[];
  model: Model;
  run: Run;
  feed?: boolean;
}) => {
  const [filter, set] = useState("all");
  const visible = items.filter((r) => filter === "all" || r.kind === filter);
  return (
    <div>
      <div className="row chips">
        {[
          ["all", feed ? "すべて" : "概要"],
          ["meal", "食事"],
          ["weight", "体重"],
        ].map(([k, label]) => (
          <button key={k} className={k === filter ? "primary" : ""} onClick={() => set(k!)}>
            {k === "meal" ? <Utensils /> : k === "weight" ? <Scale /> : null}
            {label}
          </button>
        ))}
      </div>
      {!feed && filter !== "meal" && <Graph items={items} />}
      {!visible.length && <div className="empty">この期間に表示できる記録はありません。</div>}
      {visible.map((item) => {
        const person = model.view.members.find((p) => p.id === item.author)!;
        return (
          <article className="post" key={item.id}>
            <div className="row">
              <a className="row name" href={item.author === model.user.id ? "#me" : "#person/" + item.author}>
                <Avatar person={person} />
                <span>
                  <b>{person.name}</b>
                  <small>{stamp(item.date)}</small>
                </span>
              </a>
              <span className="tag push">
                {item.kind === "meal"
                  ? (
                      <>
                        <Utensils />
                        {" "}
                        食事
                      </>
                    )
                  : (
                      <>
                        <Scale />
                        {" "}
                        体重
                      </>
                    )}
              </span>
            </div>
            {item.kind === "meal"
              ? (
                  <>
                    <Pictures item={item} />
                    <div className="row between">
                      <h3>{item.title}</h3>
                      {item.calories !== null && (
                        <b className="accent">
                          {item.calories}
                          {" "}
                          kcal
                        </b>
                      )}
                    </div>
                    {item.memo && <p>{item.memo}</p>}
                  </>
                )
              : (
                  <div className="mint">
                    <b className="row">
                      <CheckCircle2 />
                      体重を記録しました
                    </b>
                    {item.kg !== null && (
                      <div className="num">
                        {item.kg}
                        {" "}
                        kg
                      </div>
                    )}
                    {item.bodyFat !== null && (
                      <p>
                        体脂肪率
                        {item.bodyFat}
                        %
                      </p>
                    )}
                  </div>
                )}
            {feed && model.page !== "preview" && (
              <button
                className={item.liked ? "clear accent" : "clear"}
                aria-label={item.liked ? "ハートを取り消す" : "ハートを送る"}
                onClick={() =>
                  run(() => post("heart/" + encodeURIComponent(item.id), { enabled: !item.liked, to: model.to }))}
              >
                <Heart fill={item.liked ? "currentColor" : "none"} />
                {item.hearts}
              </button>
            )}
          </article>
        );
      })}
    </div>
  );
};
export const destination = (p: Policy) =>
  (!p.feed && !p.profile) || (!p.meal && !p.weight)
    ? "自分だけ"
    : scopes[p.scope] + " ・ " + (p.profile && p.feed ? "両方に掲載" : p.profile ? "プロフィール" : "タイムライン");
export const Privacy = ({ model, run }: { model: Model; run: Run }) => {
  const { user, view } = model;
  const [p, set] = useState(user.policy);
  const visible = (p.profile || p.feed) && (p.meal || p.weight);
  const readers = view.members.filter((m) => m.id !== user.id && canSee(p, m.following, m.follower));
  const toggle = (key: Exclude<keyof Policy, "scope">, name: string) => (
    <Toggle value={p[key]} onChange={(v) => set({ ...p, [key]: v })}>
      {name}
    </Toggle>
  );
  const summary
    = destination(p)
      + "\n"
      + (visible
        ? "現在の閲覧者　"
        + (readers.map((m) => m.name).join("・") || "なし")
        + "\n過去と今後の対象記録すべてに適用します。"
        : "すべての記録を非公開にします。");
  return (
    <section className="stack">
      <div className="mint">
        <b className="row">
          {visible ? <UsersRound /> : <LockKeyhole />}
          {destination(p)}
        </b>
        <p>
          {visible
            ? "現在の閲覧者 "
            + readers.length
            + " 人 ・ 表示期間内の対象 "
            + view.own.filter((i) => !i.archived && p[i.kind]).length
            + " 件"
            : "表示名とひとことは承認済みの全員に見えます。"}
        </p>
      </div>
      <div className="panel">
        <h3>
          掲載先
          <span className="tag">アカウント共通</span>
        </h3>
        {toggle("profile", "プロフィール")}
        {toggle("feed", "タイムライン")}
        <label>
          記録を見られる人
          <select value={p.scope} onChange={(e) => set({ ...p, scope: e.target.value as Policy["scope"] })}>
            {Object.entries(scopes).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <small>
          {
            {
              mutual: "お互いにフォローしている間だけ見えます。",
              following: "自分がフォローしている人だけに見えます。",
              followers: "相手があなたをフォローするだけで読めます。",
              all: "今後承認された人も対象です。",
            }[p.scope]
          }
        </small>
      </div>
      <div className="panel">
        <h3>見せる内容</h3>
        <small>日時と表示名は共通。PFC と収支は自分だけ。</small>
        {toggle("meal", "食事の記録と料理名")}
        {p.meal && (
          <div className="indent">
            {toggle("photo", "写真")}
            {toggle("memo", "メモ")}
            {toggle("calories", "カロリー")}
          </div>
        )}
        {toggle("weight", "体重を測定したこと")}
        {p.weight && (
          <div className="indent">
            {toggle("kg", "体重と推移")}
            {toggle("bodyFat", "体脂肪率")}
          </div>
        )}
      </div>
      <small>
        今後条件を満たす人には過去の対象記録も見えます。
        {user.linked && "連携前の記録と CSV 取り込み分は本人だけに表示します。"}
      </small>
      <button
        className="primary"
        onClick={() => {
          if (confirm(summary + "\n保存しますか？")) run(() => post("policy", p), "me", "公開範囲を保存しました。");
        }}
      >
        設定を保存
      </button>
    </section>
  );
};

export const ProfileForm = ({ user, run }: { user: Session; run: Run }) => (
  <form
    className="stack"
    onSubmit={(e) => {
      e.preventDefault();
      const fields = Object.fromEntries(new FormData(e.currentTarget));
      run(() => post(user.status === "new" ? "apply" : "profile", fields), "me");
    }}
  >
    <label>
      表示名
      <input name="name" required maxLength={20} defaultValue={user.name} />
    </label>
    <label>
      ひとこと
      <textarea rows={3} name="bio" maxLength={80} defaultValue={user.bio} />
    </label>
    <small>承認済みのメンバーに表示されます。ログイン用メールは管理者だけが確認できます。</small>
    <button className="primary">{user.status === "new" ? "参加を申請" : "変更を保存"}</button>
  </form>
);

export const Profile = ({ model, run }: { model: Model; run: Run }) => {
  const { view, user, page, id } = model;
  const me = page === "me",
    preview = page === "preview";
  const person = view.members.find((m) => m.id === (me || preview ? user.id : id));
  if (!person) return <p>メンバーが見つかりません。</p>;
  const others = view.members.filter((m) => m.id !== user.id);
  const follow = () => {
    if (
      !person.following
      && (user.policy.feed || user.policy.profile)
      && !canSee(user.policy, false, person.follower)
      && canSee(user.policy, true, person.follower)
      && !confirm("過去と今後の共有記録がこの人に見えるようになります。フォローしますか？")
    )
      return;
    run(() => post("follow/" + person.id, { enabled: !person.following }));
  };
  return (
    <section className="stack">
      {preview && (
        <>
          <label>
            見る人
            <select value={id} onChange={(e) => go("preview/" + e.target.value + "/" + model.to)}>
              {others.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {" "}
                  ／
                  {relation(m)}
                </option>
              ))}
            </select>
          </label>
          <details>
            <summary>
              タイムライン
              {" "}
              {view.feed.length}
              {" "}
              件
            </summary>
            <EntryList items={view.feed} model={model} run={run} feed />
          </details>
        </>
      )}
      <div className="row">
        <Avatar person={person} />
        <div>
          <h2>{person.name}</h2>
          <p>{person.bio}</p>
        </div>
        {me && (
          <a href="#name" className="button push">
            編集
          </a>
        )}
      </div>
      {me
        ? (
            <>
              <div className="pair">
                <a href="#privacy" className="button primary">
                  公開範囲
                </a>
                {others[0] && (
                  <a href={"#preview/" + others[0].id} className="button">
                    <Eye />
                    見え方を確認
                  </a>
                )}
              </div>
              <a href="#people" className="button">
                <UsersRound />
                フォローとメンバー
              </a>
              <a href="#sport" className="button">
                Strava 連携
                <LockKeyhole />
                {" "}
                自分だけ
              </a>
              {user.linked && (
                <a className="button" href="#sync">
                  Life Console 連携
                </a>
              )}
              {user.admin && (
                <a className="button" href="#admin">
                  参加の管理
                </a>
              )}
              <button className="clear" onClick={() => run(() => post("logout"), "feed")}>
                ログアウト
              </button>
              <small>プロフィールに掲載中の記録です。自分の全記録は「食事」「体重」で確認できます。</small>
            </>
          )
        : (
            !preview && (
              <div className="row between">
                <span className="tag">{relation(person)}</span>
                <button className={person.following ? "" : "primary"} onClick={follow}>
                  {person.following ? "フォローを外す" : "フォローする"}
                </button>
              </div>
            )
          )}
      <EntryList items={view.profiles.filter((r) => r.author === person.id)} model={model} run={run} />
    </section>
  );
};
