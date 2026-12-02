# Hugoテンプレートの再利用条件

2026-12-02 開発候補。公開サイトの昇格は別途承認する。

## 責務

| 配置 | 内容 |
| --- | --- |
| layouts/ | HTML構造、schema v2を表示する処理とUI。コメントは英語・日本語併記 |
| i18n/ja.toml、i18n/en.toml | 固定UI文言、アクセシビリティラベル、表示用記号。翻訳キーは共通 |
| content/ | 記事、サイトの説明、ヘルプ、更新履歴 |
| data/public/catalog.json | schema_version: 2 の公開カタログ |
| data/taxonomy.json | 分類定義・表示名・ナビ設定 |
| config/、static/、assets/ | サイト名、説明、外部リンク、ブランド素材、環境別公開設定 |

catalog/list.html と catalog-data/list.html は site/catalog-page.html を共有する。前者は分割JSONを利用し、後者はJavaScriptなしで参照できるHTMLを出力する。カードは catalog-cards.html を共有する。

設定値はサイト運営者が置換する。タイトル、ロゴ、OGP、SNS、GA4、投稿フォームの値はテンプレートの個別サイト名に依存させない。未設定の画像・SNS・計測は出力しない。welcome がないサイトではホームの本文を表示する。about、help、change-log がない場合は該当するナビリンクを表示しない。公開カタログがない場合はカタログ依存UIを隠し、カタログページに準備中の表示を出す。

## 検証と制約

- 別サイトでは、YuruLinkのconfig、content、data、ブランド素材を別サイト用に置換する。環境別ビルドのスクリプトは現行YuruLinkのPages運用用である。
- カタログはschema v2の安定ID、HTTPS URL、published状態、kind/platformなどの契約を維持する。YouTube、SNS、分類ID、5分未満のショート判定、Google Formsの埋込許可ホストなどはドメイン機能の契約である。
- taxonomyがない場合でも全件を閲覧できる。既知のナビIDはi18n、未知のIDはtaxonomyのラベルを使用する。ただし新しい分類の絞り込み条件はJavaScript側契約の追加が必要。
- 英語UI辞書を追加した。既存日本語のMarkdown記事、分類データ、ブランド素材を自動翻訳する機能ではない。複数言語の同時配備、画像のホスト許可拡張、完全なHugo Module化は今回の対象外。
- 現行の日付絞り込み・掲載履歴はJSTを維持する。日本語以外の場合のタイトル検索、比較、数値表示はHTMLの言語を参照する。単一言語サイトと異なるbaseURLパスを検証する。

`npm run css:build` 後に `python3 scripts/template-portability-verify.py` を実行する。隔離した一時ディレクトリで英語の別サイトを生成し、カタログなし、別データ、taxonomyなし、programsなしのケースを検証する。既存の site-smoke-test.sh でも実行する。
