# 初期の開発計画

[要件定義](../requirements.md) に記載していた実装順、測定項目、当初の対象範囲を残しています。計画当時の候補には、後から実装した機能も含まれます。現在の操作は [機能と操作](../features.md)、Android の対応範囲は [クライアントの説明](../../clients/android/README.md) を参照してください。

## MVP の実装順

1. monorepo、Vite、React、TanStack Router、TanStack Query、Hono、Hono RPC、Zod、Drizzle の土台
2. Workers Static Assets、Cloudflare Access、D1、`/api/v1`
3. タスクの手入力と一覧
4. モバイル Web からの食事写真・メモ、体重手入力
5. 体重のグラフ
6. local runner の登録、claim、fencing、heartbeat、job 状態表示
7. Slack と Chatwork の取込と分類
8. 会話ソースと一つの作業リポジトリの選択・記憶
9. Orca 経由の agent 起動、明示的完了、`waiting_for_user`、状態監視
10. GitHub Issue / Project 4 への一方向の任意昇格
11. 収支、残高、純資産の取込とグラフ

PWA の追加機能、複数リポジトリ UI、高度な provider 切り替え、Android native は MVP 後に実装する。Talknote と返信下書きは 2026-09-06 の追加要件として実装対象に含める。

## 実装中に実測して決めること

実装中に確認する項目として以下を挙げた。

- runner の poll 間隔
- lease の長さと heartbeat 間隔
- schedule ごとの coalescing と deadline
- Slack / Chatwork の 1 時間間隔が実用上十分か
- Pixel 上の写真登録時間と操作数
- Web Share Target の Pixel / Chrome / Google Photos での動作
- offline outbox の欠損率
- Cloudflare Access の再ログイン頻度
- Workers の CPU time と request 数
- D1 の read / write 数
- R2 の写真容量
- Mac の稼働率とスリープ頻度
- launchd から local secret store と Orca CLI を安定して利用できるか
- 金融データの最初の取込元とファイル形式
- Talknote の認証維持と取得上限（`tn` の本人ブラウザセッションを使用）

## MVP の対象外

- 他人向けアカウント
- role と権限管理
- SaaS 提供
- Android native client
- iOS native client
- SSR
- 任意 cron expression の editor
- Cloudflare Queues、Workflows、Durable Objects を使った汎用 workflow engine
- GitHub との双方向同期
- agent session と worktree の自動削除
- Orca 以外への暗黙的 fallback

## モバイルの段階的な導入

最初はレスポンシブ Web だけを作る。写真入力は保存済み写真の選択用の `<input type="file" accept="image/*">` と、カメラ撮影用の `capture="environment"` を付けた入力を使い分け、実際の記録時間と操作数を測る。

必要になった順に次を追加する。

1. Web App Manifest と install 対応
2. 食事、体重、支出への home screen shortcut
3. Web Push
4. Web Share Target
5. IndexedDB を使った offline outbox

モバイルでは、食事、体重、支出、メモの入力と最小限の確認だけを扱う。会話分類、リポジトリ設定、agent 起動、金融の突合はデスクトップ画面で行う。

次のいずれかが実際に問題になった場合、Android native の薄い記録 client を追加する。

- PWA の撮影または共有導線が原因で、週単位の記録漏れが起きる。
- offline outbox で再現可能な欠損が起きる。
- home screen widget が shortcut では代替できない。
- 体重などの source of truth を Health Connect に移す。
- Cloudflare Access の再ログインが日常利用を妨げる。

Android native を追加する場合、TypeScript の Hono RPC 型は直接使えない。`packages/contracts` の schema から OpenAPI を生成し、Kotlin client を作る。MVP では OpenAPI 生成まで実装しない。

## 初期の実行間隔

| 対象 | 初期値 |
|---|---|
| runner の job poll | 1〜5 分。実測後に固定 |
| Slack / Chatwork | 1 時間ごと |
| GitHub | 1 時間ごと |
| 体重 | 手動または日和見実行 |
| 食事の登録 | 即時 |
| 食事の栄養解析 | 写真またはメモのある食事の保存時に予約。runner の次回ポーリングで実行 |
| Strava の消費 kcal | 2 時間ごとに直近 30 日。初回は下限日まで 90 日ずつ遡る。『運動を同期』で明示的に予約。画面表示は DB 読み取りだけ |
| 金融取引 | 1 日ごと |
| 資産残高 | 1 週間ごと、または手動 |
| ローカルリポジトリ一覧 | 1 日ごと |

## 設計レビュー

- [Grok の設計レビュー](../reviews/grok-design-review-2026-09-01.md)
- [Claude Code / Fable の設計レビュー要約](../reviews/claude-code-fable-summary-2026-09-01.md)
