# システム構成と設計判断

記録の保存は Cloudflare で完結します。本人の Mac が停止しても、体重や食事を記録し、保存済みの実績を確認できます。Mac が必要なのは、ローカルのファイルや CLI を使う処理、エージェントによる作業などです。

```mermaid
flowchart LR
  web["本人の Web 画面"]
  android["Android アプリ"]
  share["共有先"]

  subgraph cloud["Cloudflare"]
    api["Worker"]
    db[("D1 / 記録とジョブ")]
    photos[("R2 / 食事写真")]
    cron["Cron"] -->|"定期処理"| api
    api <-->|"読み書き"| db
    api <-->|"保存・取得"| photos
  end

  subgraph mac["本人の Mac"]
    runner["runner"]
    runner -->|"実行"| cli["外部 CLI"]
    runner -->|"読み取り"| csv["事業の販売 CSV"]
  end

  web -->|"記録・閲覧"| api
  android -->|"食事・同期"| api
  share -->|"健康の閲覧"| api
  runner -->|"取得・報告"| api
```

## 記録と外部処理を分ける

食事の保存を栄養解析の完了まで待つと、Mac が止まっている間は食事を記録できません。写真は R2 に保存します。自動解析の対象なら、食事の記録と初回の解析予約を [D1 の同じバッチ](../packages/db/README.md#実行時のクエリと確認) で保存します。runner は後からジョブを取得します。解析中に本人が入力したカロリーは[解析結果で上書きしません](../tests/nutrition-flow.test.ts)。

[Worker の定期処理](../apps/api/src/index.ts) は予約、期限の確認、通知を担当します。Mac の runner から API に接続するため、Mac に外部からの接続を受け付けるサーバーは不要です。[連絡の取得に使う CLI](operations.md#外部サービスとファイル連携) の認証情報は Mac に置きます。[Strava との連携](strava-integration.md#接続設定) は Worker 側で認可を扱います。

## 返信の二重送信を防ぐ

送信先が投稿を受け付けた直後に Mac が停止すると、Life Console には成功の報告が届きません。ここで同じ本文を再送すると、相手に 2 通届く可能性があります。

1. runner がジョブを取得すると、API はその runner に期限付きの実行権を与えます。
2. 返信送信の実行権が切れた場合は、[期限切れの処理](../apps/api/src/repositories/d1-life-console-repository.ts) が結果不明を表す `lost` にします。自動で実行待ちに戻しません。
3. 本人が投稿先で送信の有無を確かめ、次の操作を決めます。

[再実行の要件](requirements.md#74-実行権と重複防止) と [送信結果が不明な場合のテスト](../tests/job-storage.test.ts) を参照してください。

## 事業の目標ごとに集計方法を分ける

[読者数の目標](requirements.md#69-事業) は最初の観測だけでも評価できます。一方、今月の注文数を評価するには期間を揃える必要があります。

- [目標の型](../packages/contracts/src/business.ts) は `basis` で「最新値」「暦月」「公開後」を区別します。開始日と日数を持つのは期間を指定する目標です。
- [集計処理](../packages/contracts/src/business-metrics.ts) は目標と実績から達成率を計算します。取得順が前後しても「最新値」は集計の終了日で決まります。
- [一覧の表示処理](../apps/web/src/pages/businesses/business-portfolio.ts) は期間が合わない値や暫定値を参考として表示できます。参考値を選んでも目標の計算対象は変わりません。

[集計のテスト](../packages/contracts/src/business.test.ts) と [表示のテスト](../apps/web/src/pages/businesses/business-portfolio.test.ts) で別々に確かめられます。

## Web と API の接続

Web は静的な SPA として Worker から配信します。サーバー側で画面を生成する必要がなく、Worker の処理時間を抑えられるため、TanStack Start の導入は見送りました。画面 URL は [TanStack Router](../apps/web/README.md#ルーティング)、取得したデータと再取得は TanStack Query が管理します。

[Hono の API](../apps/api/src/app.ts) は `/api/v1` 以下にあります。[Web のクライアント](../apps/web/src/api.ts) は Hono RPC で入出力の型を共有します。Android は [食事](../clients/android/app/src/main/java/dev/kokoichi/lifeconsole/MealApiRepository.kt) と [ウィジェット](../clients/android/app/src/main/java/dev/kokoichi/lifeconsole/WidgetSyncService.kt) から HTTP で API を呼びます。接続先と認証方法は [Android の設定](../clients/android/README.md) を参照してください。
