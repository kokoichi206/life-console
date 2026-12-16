import { LockKeyhole, Plus, RefreshCw, Scale, Utensils } from "lucide-react";
import { useState } from "react";

import { localDay, summarize, type Personal } from "../shared";

import { jpeg, post, request, stamp, today, type Model, type Run } from "./client";
import { destination, Graph, Pictures, Toggle } from "./social";

const fieldNumber = (form: FormData, key: string) => (form.get(key) ? Number(form.get(key)) : null);
const Nutrition = ({ model, items, run, ai }: { model: Model; items: Personal[]; run: Run; ai: boolean }) => {
  const {
    user,
    to,
    view: { baseline },
  } = model;
  const stats = summarize(
    items.filter((m) => localDay(m.date) === to),
    baseline,
  );
  const energy = stats.macros.map((g, i) => g * (i === 1 ? 9 : 4)),
    total = energy.reduce((s, n) => s + n, 0);
  return (
    <>
      <section className="soft stack">
        <div>
          <div className="row between">
            <b>{to === today() ? "今日の摂取量" : to + " の摂取量"}</b>
            <small>
              {"計算済み " + stats.recorded + " / " + stats.total + " 食"}
            </small>
          </div>
          <div className="num">
            {stats.calories?.toLocaleString("ja-JP") ?? "—"}
            {" "}
            <small>kcal</small>
          </div>
          <small>
            カロリー収支
            {" "}
            {stats.balance === null ? "未確定" : (stats.balance > 0 ? "+" : "") + stats.balance + " kcal"}
            <br />
            {baseline ? "基準消費量 " + baseline + " kcal − 摂取量（運動分を除く）" : "基準消費量は未設定です。"}
          </small>
        </div>
        <div className="line" />
        <div>
          <div className="row between">
            <b>PFC バランス</b>
            <small>
              {"解析済み " + stats.analyzed + " / " + stats.total + " 食"}
            </small>
          </div>
          {total > 0
            ? (
                <>
                  <div className="bar">
                    {energy.map((v, i) => (
                      <i key={i} style={{ flex: v }} />
                    ))}
                  </div>
                  <div className="macros">
                    {stats.macros.map((n, i) => (
                      <div key={i}>
                        <small>{["たんぱく質", "脂質", "炭水化物"][i]}</small>
                        <b>
                          {Number(n.toFixed(1))}
                          {" "}
                          g
                        </b>
                        <small>
                          {Math.round((100 * energy[i]!) / total)}
                          %
                        </small>
                      </div>
                    ))}
                  </div>
                </>
              )
            : (
                <small>解析済みの食事から栄養の比率を表示します。</small>
              )}
        </div>
      </section>
      {user.linked
        ? (
            <div className="mint">Life Console の解析結果を使用します。</div>
          )
        : (
            <div className="panel">
              <Toggle value={user.auto} onChange={(auto) => run(() => post("nutrition", { auto, baseline }))}>
                カロリーと PFC を自動推定
              </Toggle>
              <small>
                {user.auto
                  ? ai
                    ? user.consent ? "カロリー未入力の食事を OpenAI に送信します。" : "初回の外部送信前に確認します。"
                    : "自動推定の接続先が未設定です。手入力で記録できます。"
                  : "食事を外部に送信しません。"}
              </small>
              <details>
                <summary>基準消費量の設定</summary>
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const value = fieldNumber(new FormData(e.currentTarget), "baseline");
                    run(
                      () => post("nutrition", { auto: user.auto, baseline: value }),
                      undefined,
                      "基準消費量を保存しました。",
                    );
                  }}
                >
                  <label>
                    1 日の基準消費量（kcal）
                    <input name="baseline" type="number" defaultValue={baseline ?? ""} min={1} max={10000} />
                  </label>
                  <button>基準を保存</button>
                </form>
              </details>
            </div>
          )}
    </>
  );
};
export const History = ({ model, run, ai }: { model: Model; run: Run; ai: boolean }) => {
  const { user, view, page, to } = model;
  const list = view.own.filter((item) => page === "sync" || item.kind === page);
  const meal = page === "meal";
  return (
    <section className="stack">
      <div className="row between">
        <small>
          {to}
          {" "}
          までの 31 日間
        </small>
        <span className="tag">
          <LockKeyhole />
          本人用
        </span>
      </div>
      {page === "sync"
        ? (
            <div className="mint">
              <b>Life Console から自動反映</b>
              <p>追加・修正・削除は Life Console で行います。連携前と CSV の記録は自分だけに表示します。</p>
              <a className="button" href="#privacy">
                公開範囲
              </a>
            </div>
          )
        : (
            <>
              {meal ? <Nutrition model={model} items={list} run={run} ai={ai} /> : <Graph items={list} />}
              {user.linked
                ? (
                    <a href={"#sync//" + to} className="button">
                      <RefreshCw />
                      Life Console から自動反映
                    </a>
                  )
                : (
                    <a href={"#new/" + page} className="button hot">
                      <Plus />
                      {meal ? "食事" : "体重"}
                      を記録
                    </a>
                  )}
            </>
          )}
      <h3>記録履歴</h3>
      {!list.length && <p className="empty">この期間の記録はありません。</p>}
      <div>
        {list.map((r) => (
          <a className="row entry" href={"#edit/" + encodeURIComponent(r.id) + "/" + to} key={r.id}>
            {r.photos[0]
              ? (
                  <img loading="lazy" src={r.photos[0]} alt="" />
                )
              : (
                  <span className="avatar">{r.kind === "meal" ? <Utensils /> : <Scale />}</span>
                )}
            <div>
              <b>{r.kind === "meal" ? r.title : r.kg + " kg"}</b>
              <small>
                {stamp(r.date)}
                {" "}
                {r.kind === "meal"
                  ? r.calories === null
                    ? "未入力"
                    : r.calories + " kcal" + (r.manual === null ? "（推定）" : "")
                  : r.bodyFat !== null
                    ? "体脂肪率 " + r.bodyFat + "%"
                    : ""}
              </small>
              <small>{!r.archived && user.policy[r.kind] ? destination(user.policy) : "自分だけ"}</small>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
};
export const Editor = ({ model, run, ai }: { model: Model; run: Run; ai: boolean }) => {
  const { user, page, id, view, to } = model;
  const previous = page === "edit" ? view.own.find((r) => encodeURIComponent(r.id) === id) : undefined;
  const [image, setImage] = useState<string>();
  const [remove, setRemove] = useState(false);
  if (page === "edit" && !previous) return <p>記録が見つかりません。</p>;
  if (user.linked)
    return previous
      ? (
          <section className="stack">
            <h2>{previous.title}</h2>
            <small>{stamp(previous.date)}</small>
            <Pictures item={previous} />
            <p>{previous.memo}</p>
            {previous.calories !== null && (
              <b>
                {previous.calories}
                {" "}
                kcal
              </b>
            )}
            {previous.kg !== null && (
              <b>
                {previous.kg}
                {" "}
                kg
              </b>
            )}
            {previous.bodyFat !== null && (
              <b>
                体脂肪率
                {previous.bodyFat}
                %
              </b>
            )}
            <div className="mint">修正・削除は Life Console で行います。</div>
          </section>
        )
      : null;
  const kind = previous?.kind ?? (id === "meal" ? "meal" : "weight");
  const photo = image ?? (!remove ? previous?.photos[0] : undefined);
  const endpoint = "entries" + (previous ? "/" + previous.id : "");
  const back = kind + "//" + (previous ? to : today());
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        const manual = fieldNumber(fields, "manual");
        const consent
          = kind === "meal"
            && ai
            && user.auto
            && manual === null
            && !user.consent
            && confirm(
              "今回から自動推定をオフにするまで、カロリー未入力の食事の料理名・メモ・写真を OpenAI に送って推定しますか？ キャンセルすると今回は送信せずに保存します。",
            );
        const entry
          = kind === "meal"
            ? { kind, title: fields.get("title"), memo: fields.get("memo"), manual, removePhoto: remove, consent }
            : { kind, kg: fieldNumber(fields, "kg"), bodyFat: fieldNumber(fields, "bodyFat") };
        run(
          async () => {
            const form = new FormData();
            const file = fields.get("photo");
            if (file instanceof File && file.size && !remove) form.set("photo", await jpeg(file), "meal.jpg");
            form.set("entry", JSON.stringify(entry));
            if (previous) form.set("revision", previous.revision);
            return request(endpoint, { method: "POST", body: form });
          },
          back,
          "記録を保存しました。",
        );
      }}
    >
      {previous && <small>{stamp(previous.date)}</small>}
      {kind === "meal"
        ? (
            <>
              {photo && <img className="cover" src={photo} alt="食事の写真" />}
              <label>
                写真（任意）
                <input
                  type="file"
                  accept="image/*"
                  name="photo"
                  id="photo"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    setRemove(false);
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = () => setImage(String(reader.result));
                      reader.readAsDataURL(file);
                    }
                  }}
                />
              </label>
              {photo && (
                <button
                  type="button"
                  onClick={() => {
                    setImage(undefined);
                    setRemove(true);
                    const file = document.getElementById("photo");
                    if (file instanceof HTMLInputElement) file.value = "";
                  }}
                >
                  写真を外す
                </button>
              )}
              <label>
                料理名
                <input name="title" maxLength={64} required defaultValue={previous?.title} placeholder="例　卵のトースト" />
              </label>
              <label>
                メモ
                <textarea
                  name="memo"
                  rows={3}
                  maxLength={500}
                  defaultValue={previous?.memo ?? ""}
                  placeholder="量や味付けなど"
                />
              </label>
              <label>
                カロリー（kcal）
                <input
                  type="number"
                  min={0}
                  max={50000}
                  name="manual"
                  defaultValue={previous?.manual ?? ""}
                  placeholder={previous?.estimate ? "推定 " + previous.estimate.calories + " kcal" : "任意"}
                />
              </label>
              <small>
                {!user.auto
                  ? "自動推定はオフです。"
                  : ai
                    ? user.consent ? "空欄の場合は料理名・写真・メモを OpenAI に送って推定します。" : "空欄の場合は初回の送信前に確認します。手入力の値が優先されます。"
                    : "推定の接続先が未設定のため外部には送信しません。"}
              </small>
            </>
          )
        : (
            <>
              <label>
                体重（kg）
                <input
                  name="kg"
                  required
                  inputMode="decimal"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={600}
                  defaultValue={previous?.kg ?? ""}
                />
              </label>
              <label>
                体脂肪率（%）
                <input
                  name="bodyFat"
                  inputMode="decimal"
                  type="number"
                  step="0.1"
                  min={0}
                  max={100}
                  placeholder="任意"
                  defaultValue={previous?.bodyFat ?? ""}
                />
              </label>
            </>
          )}
      <div className="mint">{user.policy[kind] ? destination(user.policy) : "自分だけ"}</div>
      <button className="hot">保存する</button>
      {previous && (
        <button
          className="danger"
          type="button"
          onClick={() => {
            if (confirm("記録と掲載内容を削除しますか？"))
              run(
                () => request(endpoint, { method: "DELETE", headers: { "If-Match": previous.revision } }),
                back,
                "削除しました。",
              );
          }}
        >
          この記録を削除
        </button>
      )}
    </form>
  );
};
