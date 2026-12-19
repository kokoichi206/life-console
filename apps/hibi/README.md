# hibi

参加に管理者の承認が必要な健康記録アプリです。Life Console とは別の Worker・D1・非公開 R2 を使います。ブラウザからは同じオリジンの `/api/*` だけにアクセスします。既存の本人用 Cloudflare Access と健康共有リンクには変更を加えません。

## ローカルで試す

リポジトリのルートで Node.js と pnpm のバージョンを [開発環境](../../README.md#開発環境) に合わせます。

```sh
pnpm install --frozen-lockfile
pnpm local:setup
pnpm --filter @life-console/hibi migrate:local
pnpm dev:api
```

別のターミナルで `pnpm dev:hibi` を起動し、[hibi](http://127.0.0.1:8791/) を開きます。[Life Console の健康画面](http://127.0.0.1:8788/health) の入力にはローカル DB を使います。runner は不要です。hibi の Web は起動時にビルドします。フロントを変更したら再起動してください。

- 「はる」はローカルの管理者兼連携本人です。「自分」から「参加の管理」を開きます。
- 別のブラウザコンテキストで「あおい」「悠」「なつ」のいずれかを選び、表示名を入力して申請します。承認後に「状態を確認」で開始できます。
- ローカルログインは `APP_ENV=local` かつループバックのホスト名でのみ利用できます。ローカル用 Worker は外部公開せず、実データや本番の認証情報を設定しないでください。
- `pnpm --filter @life-console/hibi test:e2e` は Chromium と検証専用の一時 D1・R2 を使います。ポート 8792 と 9252 を空け、初回は `pnpm --filter @life-console/hibi exec playwright install chromium` を実行してください。
- `pnpm exec vitest run tests/hibi-storage.test.ts tests/meal-deletion-storage.test.ts` は署名付きの架空 ID トークン、外部 API の架空応答、SQLite による保存検証を含みます。実アカウントには接続しません。

## 会員と公開範囲

Google の `sub` を安定した識別子とし、表示名・メールと分けます。セッションは 30 日。管理者も本人限定の健康記録は閲覧できません。申請を却下・承認・停止・再開でき、停止時に既存セッションを失効させて公開設定を非公開に戻します。再開後の共有には再設定が必要です。

記録の公開は初期オフです。プロフィールとタイムラインはアカウント共通の掲載先です。対象の種類・項目と、閲覧者の条件を変更すると過去分にも適用されます。相互フォローはどちらかが外すと解除されます。「フォロワー」では相手からの一方的なフォローで見えるようになります。承認済みメンバーには表示名とひとことを表示します。

記録は表示終了日を含む日本時間の 31 日間を取得します。食事の集計は終了日単位です。未入力の食事がある日や基準消費量が未設定の日は収支を未確定とします。PFC は解析済みの記録だけを集計します。収支・PFC・運動は本人専用です。

## 配置と接続設定

既存の deploy workflow は hibi を配置しません。`wrangler.jsonc` はローカル専用です。配置時は別途 hibi 用の HTTPS ホスト、環境別 Worker、専用 D1 と非公開 R2 を用意し、設定を `apps/hibi/wrangler.development.jsonc` または `apps/hibi/wrangler.production.jsonc` に分けます。secret は Wrangler の secret として環境単位で設定し、クライアントに埋め込みません。

| 設定 | 用途 |
| --- | --- |
| `APP_ENV` | `development` または `production` |
| `ADMIN_SUB` | 初回登録で承認済みにする管理者本人の Google `sub`。最初に登録した人を管理者にはしない |
| `OWNER_SUB` | 任意。Life Console の本人と確認した Google `sub` を初回ログイン前に指定。管理者と独立した指定 |
| `GOOGLE_CLIENT_ID` と `GOOGLE_CLIENT_SECRET` | hibi 用の [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) クライアント。コールバックは `/api/google/callback` |
| `DB` と `PHOTOS` | hibi 専用の D1 と R2。D1 の migration は `apps/hibi/migrations` を使用 |
| `HEALTH` | 本人連携時の [Service Binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc/)。接続先を同じ環境の Life Console の名前付き `HibiHealth` に限定 |
| `OPENAI_API_KEY` | 任意。食事推定専用の OpenAI API キー。未設定時は外部送信せず手入力を利用 |
| `STRAVA_CLIENT_ID` と `STRAVA_CLIENT_SECRET` と `STRAVA_TOKEN_KEY` | 任意。hibi 専用の [Strava OAuth](https://developers.strava.com/docs/authentication/) と 32 バイトの暗号鍵を 64 桁の 16 進数で指定。コールバックは `/api/strava/callback` |

Life Console 側には `0027_restored_meal.sql` を適用し、名前付きの読み取り口を含むバージョンを配置します。hibi のビルドは `pnpm --filter @life-console/hibi build` です。出力先の `dist/web` を配信し、`/api/*` を Worker 優先にします。通常の Life Console の HTTP エンドポイントや共有用トークンを hibi に渡す必要はありません。

本人の食事・写真・体重・栄養の解析結果・基準消費量は参照時に取得します。原本はコピーせず、変更と削除は Life Console で行います。画面の再表示時や表示中の定期取得時に反映します。連携開始前、CSV 取り込み、削除後に復元した食事は本人だけに表示します。ぼかし済みの写真はぼかし版を取得します。既存の共有リンクは別経路なので、hibi の公開設定では制限されません。

一般会員の自動推定は初期オンです。初回の送信前に本人に確認し、同意後はカロリー未入力の食事を保存するときに料理名・メモ・添付写真を OpenAI に送ります。オフにすると送信同意をリセットします。失敗時は食事を保存して警告し、再保存で再試行できます。外部送信には利用料が発生し得ます。利用開始前に料金と提供元のデータ取り扱いを確認してください。

Strava は [API 契約](https://www.strava.com/legal/api?hl=en) に合わせて hibi 専用の登録と鍵を使用します。Life Console の接続枠や API トークンは流用しません。`activity:read` の範囲で本人の直近 20 件を取得し、他の会員の画面、タイムライン、食事推定、収支に含めません。接続情報の削除は hibi 内の暗号化済みトークンを削除します。Strava 側の許可は [接続アプリ設定](https://www.strava.com/settings/apps) から管理できます。
