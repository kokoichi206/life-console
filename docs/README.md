# Life Console のガイド

## ローカルで試す

[Node.js](../.node-version) と [pnpm](../package.json) の指定バージョンを用意し、リポジトリ直下で実行します。

```sh
pnpm install --frozen-lockfile
pnpm local:setup
pnpm dev
```

[ホーム](http://localhost:5173/) を開きます。初回の `local:setup` でローカル DB に架空のタスクや家計の記録が入ります。次回からは `pnpm dev` で Web と API が起動します。

画面を試すだけなら Mac の runner は不要です。[runner を起動する](operations.md#mac-runner-の接続) と、接続先にあるジョブを取得して外部操作を実行します。

## 機能を調べる

[機能と操作](features.md) から画面を探せます。記録の扱いや連携の条件は次の資料にまとめています。

| 知りたいこと | 参照先 |
| --- | --- |
| 予定と準備の変更が通知にどう影響するか | [収集カレンダー](calendar.md) |
| GitHub での対応が必要な依頼をどう取り込むか | [仕事の確認待ち](work-confirmations.md) |
| 事業の達成率をどう計算し、いつ実績を更新するか | [事業の記録と振り返り](businesses.md) |
| 食事の写真と栄養の推定値をどう保存するか | [栄養解析](nutrition-analysis.md)、[写真の背景ぼかし](meal-photo-blur.md) |
| 運動や体重を外部サービスとどう同期するか | [Strava からの運動の取得](strava-integration.md)、[Obsidian への体重の書き出し](weight-obsidian-export.md) |

## 変更を検討する

- [要件定義](requirements.md) で、誰が何を判断するか、どの記録を優先するかを確認します。[用語と判断例](glossary.md) では、混同しやすい操作や集計を具体例で比較できます。
- [システム構成と設計判断](architecture.md) で、どこで処理し、失敗時に何が残るかを確認します。実装の詳細は [Web](../apps/web/README.md)、[Android](../clients/android/README.md)、[DB](../packages/db/README.md)、[共通型](../packages/domain/README.md) を参照してください。
- [運用上の注意](operations.md) では、同期が止まったときの調べ方、配置、認証、依存関係の更新を扱います。[開発用 AI の設定](agent-configuration.md) には [健康記録を読むスキルの配布手順](agent-configuration.md#健康記録を読む-skill-の配布) もあります。

変更を記録するときは、利用者が必要とする結果と、それを実現する手段を分けます。たとえば「読者数を初回から目標と比較したい」は[要件](requirements.md#69-事業)に、「最新値と期間合計をどう区別するか」は[設計判断](architecture.md#事業の目標ごとに集計方法を分ける)に残します。操作手順は該当機能の資料、検証した変更範囲は PR からたどれます。

## 検証する

Web・API・runner の一括検査は `pnpm check` です。健康記録の読み取りテストには Python 3.11 以降と uv、[Storybook](../apps/web/README.md#storybook) のブラウザテストには Chromium が必要です。[Android の検証](../clients/android/README.md) は Gradle で個別に行います。
