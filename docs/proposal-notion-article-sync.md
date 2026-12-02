# Notion記事連携の設計案

2026-12-02。提案段階。実Notionへの接続、同期処理、公開設定の有効化は未実施。

## 1. 目的と接続点

Notionの指定親ページ配下で作成した記事を、既存の「記事・お知らせ」一覧（/about/#articles）へ掲載する。Hugoは既存の `content/about/` の記事と共通テンプレートでHTMLを生成する。/change-log/ のカタログ更新履歴や手動記事は管理対象外とする。

## 2. 比較

| 案 | 処理 | 評価 |
| --- | --- | --- |
| A | GitHub ActionsでNotion取得・変換し、記事用MarkdownをPRで連携 | 推奨。差分レビュー、既存CI、ロールバックを利用 |
| B | Hugo/Pagesのビルド中にNotion APIを直接参照 | ビルドの外部依存が増える。取得失敗がサイト全体のビルドに影響。公開履歴の管理が難しい |
| C | Cloudflare Worker等がアクセス時にNotionから取得 | API応答・キャッシュ・可用性を別途管理する。静的サイトの運用から離れる |

案Aを初期構成とする。Notion APIはCIの取得処理だけが利用し、Hugoおよび閲覧者はGit内の公開用成果物を参照する。

```mermaid
flowchart LR
  A[運営者] --> N[Notion 指定親ページ]
  N -->|読取専用API| S[同期ジョブ]
  S --> V[変換・検査・差分]
  V -->|公開可能な内容のみ| P[staging向けPR]
  P --> T[Hugo / CI / Preview]
  T -->|運営者承認| M[main向けPR]
  M --> C[Cloudflare Pages Production]
```

## 3. 取得対象と承認

- 初期案は指定親ページの直接の子ページ。親の直下に公開候補専用ページを配置する。階層の再帰取得、リンク先の別ページ、リンクされたデータベースは初期対象外。
- Notion connectionを読取専用とし、対象親にのみ共有する。親IDは変数、トークンはActions Secret。実ID・秘密値は公開repoに記録しない。
- 単なる下書きや公開未承認の内容は取得処理の内部に留める。現行Frontendは公開repositoryで、Previewもnoindexであってアクセス制御ではない。公開可能と明示した記事だけをGit・PR・CIログ等へ出す。公開予定の確定と本番昇格の承認は分ける。
- 通常ページ方式では「公開候補」親への移動と運営者確認の組合せを想定する。公開・下書き・予定日時・slug・説明などの属性を編集する必要があれば、親内のNotionデータベース方式を採用する（data source IDを指定し、statusが公開許可済みの行だけ検索）。
- どちらの方式も親IDの許可リスト、ページ単位の親・状態確認を行う。削除や移動を直ちに公開削除へ反映せず、候補差分をPRで明示する。

## 4. API

現行の公式仕様で Markdown取得APIが提供される。APIバージョンを固定（候補: 2026-12-01）し、取得テストを経て採用する。

| API | 用途 |
| --- | --- |
| GET /v1/blocks/{parent_id}/children | 直接の子ページIDを列挙。カーソルによるページング |
| GET /v1/pages/{page_id} | タイトル、親、編集時刻、アーカイブ状態等の確認 |
| GET /v1/pages/{page_id}/markdown | Notion-flavored Markdown v2を取得 |
| GET /v1/blocks/{block_id}/children | Markdown APIで欠落するブロックを必要な範囲で確認 |

Markdown APIの truncated、unknown_block_ids、未対応ブロックを検査する。不可視・取得不能な内容を欠落したまま上書きしない。必要ならBlock APIで明示的に対応する。初期は段落、見出し、リスト、コード、引用、表、リンク、画像を対象にし、その他は変換エラーとしてレビューする。Notion固有MarkdownとHugoのMarkdownの差をフィクスチャで検証する。

## 5. 生成物と同期

- 公開時の安定URL: /about/<slug>/。slugを初回に決定し、タイトル変更でURLを変えない。ページIDとslugの対応は公開サイトで露出しても差し支えない不透明ID等で管理する。Notion内部URLや内部ページIDを生成物へ不要に出さない。既存手動記事のパスと衝突した場合は失敗させる。
- 公開記事を `content/about/<slug>/index.md` と隣接の画像資産（leaf bundle）として出力する案。front matterはtitle、date（初回公開日）、lastmod（公開版更新時刻）、description、slugを生成する。既存の .RegularPages により一覧へ表示される。
- NotionホストのファイルURLは期限付き。許可された画像などを取得・検査し、内容hashを用いた相対パスへ書き換える。許可形式・サイズ上限・パストラバーサル・外部取得先・メタデータの個人情報を確認する。署名URLやトークンを成果物・ログに残さない。
- raw HTML、埋込、JS、Hugo shortcode、front matter注入、危険なURL等を許可しない。Markdown ASTによる許可型の変換とエスケープ、Goldmarkのunsafe無効維持を検証する。
- 生成対象の一覧と公開済みhashに基づき追加・更新・削除候補を明示し、同一内容ではPRを生成しない。人手管理ファイル・カタログ生成物を更新しない。並行データ更新は最新先端に対して検査し、競合時に停止する。

## 6. 実行・失敗時

初期は手動workflow_dispatchによるdry-run、明示的に公開可能な記事のPR作成、自動テストを行う。定期同期は承認後に、必要に応じて1時間または日次で追加する。即時性が要件となる場合は署名検証済みNotion webhook → Cloudflare Worker → repository_dispatchを検討し、定期照合も残す。

同期ジョブはread-onlyを既定とする。書込みジョブでは対象ブランチやファイルパスを許可リストへ限定する。Notion TokenとGitHub書込み権限は別に管理する。PR作成主体がGITHUB_TOKENの場合のWorkflow起動条件を事前に実証し、必要なら限定GitHub App等を選ぶ。

認証不良、HTTP429（Retry-Afterに従う）、タイムアウト、権限欠落、部分取得、変換エラーでは前回正常版を保持する。削除候補を含む差分は人間がレビューする。公開後は対象SHA・記事URL・画像・一覧表示・リンクを確認し、障害時はRevert PRで復旧する。

## 7. 実装前に確認する事項

1. Notionの親ページのURL、接続アカウント、記事編集者。
2. 通常子ページ方式か、親内のデータベース方式か。
3. 公開可能状態の明示方法、公開日時、slugルール、公開終了時の扱い。
4. 同期頻度と本番公開の承認手順。
5. 画像・ファイル対応範囲。公開許諾、個人情報の確認責任者。

## 参照

- https://developers.notion.com/reference/retrieve-page-markdown
- https://developers.notion.com/reference/get-block-children
- https://developers.notion.com/reference/retrieve-a-page
- https://developers.notion.com/reference/file-object
- https://developers.notion.com/reference/webhooks

公式仕様確認日：2026-12-02。実API・実ファイル同期は未検証。人間の読後評価：未実施。
