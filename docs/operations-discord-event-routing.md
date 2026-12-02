# Discord通知：暫定直接送信

2026-11-29。通知ルーターの導入前は、各GitHub ActionsからDiscord Forum Webhookを直接呼び出す。最終構成の正本は[Infrastructureの定義](https://github.com/yurulinkdev/yurulink-Infrastructure/blob/develop/notifications/routes.json)。このリポジトリの `ops/notifications/routes.json` は暫定の送信先部分集合。イベントコードと論理番号は維持する。

| 番号 | イベント | 発火条件 |
| --- | --- | --- |
| 30 | catalog.content.published | Productionの対象SHAのPages成功とブラウザ検証後、カタログ＋月別更新履歴だけが変更され、対象デプロイURLとwwwの対象月ページHTMLが一致した場合 |
| 40 | deploy.staging.completed | StagingのSHA一致デプロイ・ブラウザ検証結果 |
| 50 | deploy.production.completed | ProductionのSHA一致デプロイ・ブラウザ検証結果。30番の条件を満たさない公開候補は要確認として通知 |
| 90 | ops.cloudflare.inventory.completed | Cloudflare Pages棚卸しの読取Workflowの結果。アクセス解析ではない |

30/40/50は `staging-browser.yml` のみ接続し、Preview単独・Smoke・ChatOpsから重複発火させない。正常なデータのみの更新は原則60番へ集約。30番送信時は50番を送らない。pushのbefore SHAが取得不能な場合は40/50だけ。月別ページのHTML比較が失敗した場合、公開完了とは通知しない。連続pushによってキャンセルされた検証は通知対象外。再実行による重複や中間公開の取りこぼしは将来のルーターで解消する。

## 初回設定

- 開発・運用Forum所属のWebhook URLをRepository Secret `DISCORD_WEBHOOK_DEVELOPMENT_URL` に登録する。
- 利用統計Forum所属のWebhook URLをRepository Secret `DISCORD_WEBHOOK_ANALYTICS_URL` に登録する。
- 旧 `DISCORD_WEBHOOK_URL` は参照しない。新Secret未設定の場合は通知なし。変数 `DISCORD_DIRECT_ENABLED=false` で直接通知を停止できる。ルーターへの移行前に直接経路を停止する。
- 送信前はWebhook所属Forum ID、送信時は固定thread_idとwait=true、応答はthread IDとメッセージIDを照合する。HTTPS discord.comのみ、リダイレクトなし。生ログ、個人情報、Secret、投稿原文、メンションは送らない。本文はイベント、状態、ブランチ、SHA、Run URLのみ（30番は公開更新履歴URLも付ける）。
- 送信失敗は主処理と区別する。通信断等で配送不明の場合は自動POST再送しない。成功HTTPだけで配送成功と扱わない。
- 新Webhookを登録後、stagingのブラウザ検証、棚卸し手動実行で実配送・一般メンバー閲覧を確認する。mainへの昇格は別承認。

## 利用統計

GA4測定IDは本番設定にあるが、GA4 Data APIでの集計コード・週次実行は未実装。数値Property ID、Data APIの有効化と既存SAの閲覧認可、実データ照合が必要。Cloudflare Pagesの棚卸しは既存Workflowで読取可能だが、RUMの週次取得コードは未実装。Cloudflare Web Analyticsの実計測・Analytics権限、サイト識別子の確認が必要。New Relic Browser設定口のみ、Synthetics/Heartbeatは別工程。旧設計は[観測設計](history-20261121-entrypoints-monitoring-plan.md)参照。
