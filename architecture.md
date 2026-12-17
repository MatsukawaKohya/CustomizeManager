# GrowOne財務会計 カスタマイズ照会システム アーキテクチャ設計書

| 項目 | 内容 |
| --- | --- |
| 文書 | アーキテクチャ設計書（architecture.md） |
| 対象 | 財務会計システム カスタマイズ照会システム（内部名：CustomizeManager）、付帯の取込ツール（CustomizeListIntegrator）、配布・サーバー操作スクリプト |
| 版／更新日 | 1.3 ／ 2026-12-17 |
| 情報基準日 | 基礎解析は2026-12-03。0.4・0.5節は12月15日の実DB・本番反映、0.6節は12月17日の会議対応を反映。旧行番号・規模・取込ツール解析は当時の記録 |
| 前提資料 | [system-overview.md](./system-overview.md)（版1.4）。業務・利用者・画面・テーブル・運用状況はそちらを正とし、本書は実装の構造をソースから記載する |
| 位置付け | AI及び保守担当者向けの正本（アーキテクチャ・実装構造） |

---

## 0. 本書について

### 0.1 記載ルール

- 本書は、ソースコード・SQL・設定ファイル・スクリプトから確認できる事実だけを記載する。**推測は記載しない。**
- ソースから判断できない事項は「要確認」とし、第10章に `Q-nn` として一覧化する。本文では「要確認（Q-nn）」と参照する。
- README・DESIGN_REVIEW・ソース内コメントなど文書の記載は、実装そのものと区別するため「README記載」「コメント記載」と出典を明示する。実装と文書が食い違う場合は実装を正とし、第11章に記載する。
- 根拠は `ファイル:行` で示す（行番号は2026-12-03時点の物理行）。複数行は `行-行`。
- 本番サーバーの実状態（ACL・IISの設定・稼働プロセスなど）と実DBの内容は、ソースからは判断できないため本書の対象外とする。それらは [system-overview.md](./system-overview.md) の9.3節・第7章を参照する。
- 秘密情報（パスワード・APIキー・接続情報の値）は記載しない。キー名・変数名だけを記載する。

### 0.2 根拠の略記

| 略記 | 実際の場所 |
| --- | --- |
| `app/…` | `C:\CustomizeManager\frontend\app\…` |
| `deployment/…` | `C:\CustomizeManager\frontend\deployment\…` |
| `scripts/…` | `C:\CustomizeManager\frontend\scripts\…` |
| `tests/…` | `C:\CustomizeManager\frontend\tests\…` |
| `db/…` | `C:\CustomizeManager\database\…` |
| `backend/…` | `C:\CustomizeManager\backend\…` |
| `IT/…` | 取込ツールのソリューション `\\172.16.41.193\c$\Users\matsukawa_ko\test\CustomizeListIntegrator\…` |
| `REG/…` | 初回DB登録スクリプトの保管場所 `C:\Users\matsukawa_ko\.copilot\session-state\4ab6f85d-7bc3-4eca-a40d-858744ff965d\files\…`（AIアシスタントの作業領域。プロジェクト外） |
| 上記以外 | `C:\CustomizeManager` からの相対パス（例：`Build-Deployment.cmd:14`） |

### 0.3 解析対象

| 対象 | 場所 | 規模 | 備考 |
| --- | --- | --- | --- |
| Webアプリ（画面・API・共通ライブラリ） | `frontend/app/` | 33ファイル（TypeScript/TSX 31、CSS 1、アイコン 1） | 全行を解析 |
| 配布・サーバー操作 | `frontend/deployment/`、`frontend/scripts/`、`Build-Deployment.cmd` | 実行スクリプト 10、設定 1、README 2 | 全行を解析 |
| テスト | `frontend/tests/` | 5ファイル・18テスト | 全行を解析。実行はしていない |
| DB移行SQL | `database/` | 3本 | 全行を解析 |
| backend雛形 | `backend/` | `main.py`・`requirements.txt`・`.env`（キー名のみ） | 全行を解析 |
| 設定ファイル | `frontend/` 直下ほか | 第7章参照 | 全行を解析 |
| 取込ツール | `IT/` | ソースと設定38ファイル（`bin`・`obj`・`.vs` を除く）。第3.5節・第4.6節・第5.2節・第6.1節ほか | 全文を解析。ビルド・テスト・実行はしていない。配布セットはファイル一覧だけを確認 |
| 初回DB登録スクリプト | `REG/` | Python 3本（計1,134行）、計画・実行記録のJSONとCSV | スクリプトの全行を解析（第4.7節・第5.3節・第6.1.4項）。実行していない。計画・実行記録は、件数と構造だけを確認 |
| 対象外 | 本番サーバー、実DB、Redmine、共有フォルダー上のExcel・CSVの実体 | — | ソースから判断できない事項は「要確認」 |

---

### 0.4 2026-12-14の実装更新

**本節を最新実装とし、後続章の旧コード・編集範囲・ファイル規模等と異なる箇所は本節を優先する。**
基礎解析の行番号と外部取込ツールの記録は、2026-12-03時点のスナップショットとして残す。

実DB適用・最終配布版更新・公開起動確認は2026-12-15に完了。19区分168件・74編集可否、144法人・19,172明細と全元キー保持、孤立0件を確認。
型・lint・ユニット・ビルド、移行／全機能の実DBROLLBACK、19,178行12列CSVの独立パース、公開名称／favicon／全配布ハッシュを検証した。
`getMetadata`はPoolでは並列、トランザクションの単一Clientでは直列取得し、pgの同時query警告を避ける。

- `customizations.ts`はヘッダ40／明細34項目を編集コード001～074へ明示対応させる。検索は63追加項目＋3基本条件。
- `FieldGrid`と入力検証は`m_kbn`019の機能コード1を参照する。`updateRecord`／`createCorporation`は設定行を共有ロックし、権限・設定・型・マスター有効値をサーバーで再確認する。
- `m_kbn`に`func_code1`～`func_code5`を追加。区分001～019、コード3桁へ移行。国公立／私学の稼働Verは004／005を使い分ける。
- 移行は[基本設計対応SQL](./database/20261214_align_basic_design_categories.sql)の単一DOで原子的に行う。既知の参照と承認済み拠点だけ変換し、未対応の原文を保持。件数・非区分項目・外部キーを検証し、異常時は中止する。
- 編集は法人特定後の一覧からヘッダまたは明細へ進み、1対象のみ保存する。新規はヘッダのみで、管理者・編集者を許可。明細新規・複製・削除は提供しない。
- `POST /api/corporations/search`でJSON検索／全件CSVを提供。20件・各1000文字の有効条件がIISで414となる実測を受け、URLに条件を載せない。従来GET検索は互換維持。
- 検索条件はAND、拠点の複数値はIN。型別の完全／部分／以上／以下をパラメーター化し、登録更新日時は日付へ比較変換する。
- 一覧と全件出力は同じ検索・並び順生成を使用。ソート項目は許可リスト、同順位は法人・年度・項番・明細IDで安定化。JSON集約も行番号で順序を保証する。
- CSVは読取専用・REPEATABLE READのスナップショットから生成。UTF-8 BOM、同12列、引用符・改行保持、数式保護。クライアントはJSONエラーや異なるMIMEをダウンロードしない。
- アプリ名はGrowOne財務会計、faviconは提供NCNU.ico。ローカル担当者認証・権限・セッション・配布／サーバー操作基盤は維持。AI・定期取込は保留。AD認証の追加は次節を参照。

詳細な仕様・確認結果・検証方法は[frontend/README.md](./frontend/README.md)と[DESIGN_REVIEW.md](./frontend/DESIGN_REVIEW.md)を参照。

### 0.5 2026-12-15 AD認証追加（本番反映済み）

認証については本節を最新仕様とし、後続の行番号・ファイル規模・旧認証経路のスナップショットより優先する。

- ログインは従来の`POST /api/auth/login`とボタン1つを使用する。Microsoftアカウントの未実装ボタンとAPIは削除した。
- [ad.server.ts](./frontend/app/lib/ad.server.ts)を追加し、`ldapts`で本人の`NetBIOSドメイン\ログオンID`をバインドする。
  設定したBase DNから同じ`sAMAccountName`のperson/userを取得し、一致を確認する。検索用のサービスアカウントは使わない。
- [AD認証追加SQL](./database/20261215_add_ad_authentication.sql)は`m_tanto.auth_provider`を追加する。既存行の認証は`local`のままで、パスワード・権限・セッションを変更しない。
  AD行の`password_hash`はNULL、`password_change_required`はfalseとするCHECK制約を持つ。
- 未登録IDでAD認証に成功すると、既存の担当者管理ロック・10桁自動採番・変更履歴を使い、編集者として自動登録する。
  既存のローカルIDをADで上書きしない。無効・期間外・停止中のAD担当者を自動復活させない。
  管理者が後から変更した権限は再ログイン時にも保持する。
- ローカル認証はscrypt、AD認証は入力パスワードを正規化せずADへ渡す。AD障害時のローカルフォールバックはなく、接続・TLS・検索の障害は503で明示する。
- ADパスワードの変更・再設定とADログオンIDの変更を本アプリでは拒否する。自動登録には有効なローカル管理者を必要とし、最後の有効なローカル管理者も保護する。
- LDAPS、またはLDAP＋StartTLSを既定とし、TLS 1.2以上・証明書検証を有効にする。
  `CUSTOMIZE_MANAGER_AD_ALLOW_INSECURE=1`を明示したLDAP URLだけは平文接続を許可する。ブラウザー側のHTTP許可とは独立している。
- セッション・認可・監査の仕組みは共通で、AD側の無効化を既存セッションへ即時同期しない。緊急時は担当者マスタも無効化する。
- 専用DBでの検証後、承認済みの本番DBへ追加SQLと指定管理者のID変更を反映し、本アプリのみ更新・起動した。
  既存のパスワード・担当者コード・権限・他の担当者のセッションは保持する。接続設定と導入順は[frontend/README.md](./frontend/README.md)を参照。

専用DBと検証版で、利用者本人の実ADログイン・編集者自動登録・セッション発行・ADパスワード非保存を確認した。
認証テスト10件（実DB・通信回帰を含む）、型・lint・ビルド・ZIP検証は成功。分離検証環境は片付け済み。
本番では1ボタン画面・Microsoft経路404・未認証API拒否と、利用者本人のADログイン・初回編集者登録・ローカル管理者ログインを確認した。
ADアカウントの初回編集者登録と、その後の管理者による権限変更を変更履歴で区別して確認している。本番アプリの実DB接続先も既存の`postgres`である。
実認証には承認済みの平文LDAP389を使用し、LDAPS／StartTLSの実接続成功は未確認である。

### 0.6 2026-12-17 検索・一覧の会議対応

本節を検索・一覧・新規登録・マスタ表示の最新実装とし、過去の記録より優先する。本番反映は別途必要。

- 編集・照会の法人識別子は手入力可能。共通の候補抽出・法人選択処理を使用し、複数候補は入力済み条件の選択ダイアログで確定する。
- 編集検索だけ法人区分・ヘッダ追加条件を除く。照会の条件・既存の法人／明細編集は維持。
- [customizations.ts](./frontend/app/lib/customizations.ts)の表示列定義はヘッダ40／明細34項目を区別し、既定の12列を維持する。
  [corporation-table.tsx](./frontend/app/components/corporation-table.tsx)のチェックで表示列を変更・保存する。CSVは全74項目・全検索結果を出力する。
- 列の順序・幅は表示項目と独立して保存。移動ハンドルはネイティブのドラッグ、列境界の幅変更はポインターキャプチャで操作する。
  幅はドラッグ中に画面へ反映し、確定時に保存する。固定テーブルレイアウトと列幅で実寸を制御し、CSVの項目順には影響させない。
- 検索の件数・ページを同じSQLで取得し、全項目の文字列JSON化はページ選択後に行う。追加列のソートは許可リストを使い、CSVと同じ並び順を維持。
- `CORPORATION_CREATION_ENABLED=false`を画面とAPIで共有し、法人の新規登録を停止。担当者マスタは管理者だけ表示し、APIも管理者のみ許可。
- DBプール最大5、認証同時4、接続待ち5秒・SQL15秒の既存制御を維持。全社一斉利用の性能は未検証。
  メタデータの共有キャッシュとCSVストリーミングは未実装であり、[公開前の負荷確認](./frontend/README.md#全社公開前の負荷確認)を別途行う。

## 1. 全体構成図

### 1.1 システム構成図

実装（ソース・SQL・設定・スクリプト）から確認できる構成を示す。実環境の配置（サーバー名・IPアドレス・稼働状況）は system-overview.md の第9章を参照する。

```mermaid
flowchart LR
  subgraph UPC["利用者・運用担当者の端末"]
    BR["ブラウザー<br/>画面（React 19）"]
    IT["取込ツール<br/>01_設定.exe・02_統合版を作成.exe<br/>VB.NET・.NET 8・Excel COM"]
    CLI["管理者CLI<br/>npm run create-admin／reset-admin-password"]
  end
  subgraph APP["アプリケーションサーバー（Windows）"]
    IIS["IIS サイト CustomizeManager<br/>URL Rewrite＋ARR"]
    subgraph PROC["タスクスケジューラー CustomizeManager_App（LOCAL SERVICE）"]
      RUN["run-server.mjs<br/>（常駐。子プロセスを起動して終了を待つ）"]
      NEXT["Next.js standalone（server.js）<br/>127.0.0.1:backendPort<br/>画面配信＋Route Handlers /api/*"]
    end
    FILES["config：app.env・server.json<br/>logs：server.log・操作ログ"]
  end
  SH["入力・出力フォルダー<br/>個別一覧 .xls／.xlsx<br/>統合版 .xlsx・スキップレポート .csv"]
  WIKI["Redmine Wiki<br/>ユーザ識別ID一覧"]
  DB[("PostgreSQL<br/>Cus一覧DB")]
  BR -->|"HTTP：画面・JSON API"| IIS
  IIS -->|"リバースプロキシ"| NEXT
  RUN -->|"子プロセスとして起動"| NEXT
  FILES -.->|"app.env を --env-file で読込み"| RUN
  NEXT -->|"pg：SQL"| DB
  CLI -->|"pg：SQL"| DB
  IT -->|"読込み・出力（COM）"| SH
  IT -->|"HTTP GET"| WIKI
  SH -.->|"DB登録：手順は未定"| DB
```

- 配布ZIPの作成（開発PC）とサーバーへの反映（ZIPの転送・展開は手動、`Update-App.cmd` で更新）は、第6.5節に示す。

- 破線は、手順が人手である、またはプロジェクトにプログラムがない経路である。統合版からDBへの登録（`SH` → `DB`）は、手順もプログラムも未定で、2026-12-01に初回専用のスクリプトで一度だけ実施された（第6.1.4項）。
- Webアプリは1つのNode.jsプロセス（`server.js`）で、画面の配信とAPIの両方を担う。独立したバックエンドのサービスはない。`backend/` のFastAPI雛形はどこからも参照されない（Q-03）。
- DBサーバーの配置（アプリケーションサーバーと同一ホストか）は、ソースから判断できない。DBの接続先は `app.env` の `DB_HOST` で決まる（実環境の確認結果は system-overview.md 9.1節）。
- IISとNode.jsは同じサーバーで動作する（IISの転送先は `127.0.0.1` 固定。第7.2.3項）。

### 1.2 通信・連携の一覧

| # | 経路 | 方式 | 認証・保護 | 根拠 |
| --- | --- | --- | --- | --- |
| 1 | ブラウザー → IIS | HTTP（`server.json` の `iisAddress`・`iisPort`・`publicHost`）。HTTPSのバインドは、スクリプトは作成しない（Q-14） | 匿名認証が有効、Windows認証は無効（サイト単位）。利用者の認証はアプリ側（#3） | `windows.mjs:114-129` |
| 2 | IIS → Next.js | URL Rewriteによる転送（`http://127.0.0.1:<backendPort>/{R:1}`）。ARRのプロキシを有効にし、ホストヘッダーを保持。`HTTP_X_FORWARDED_PROTO` を付与 | Node.jsは `127.0.0.1` だけで待ち受ける（`HOSTNAME`） | 第7.2.3項、`server.mjs:318-319` |
| 3 | ブラウザー ↔ Next.js | 画面は `/` の1ページ。データは `/api/*` のJSON（12ファイル）。画面側の呼出しは15箇所（`requestJson`） | セッションCookie `customize_session`（`HttpOnly`・`SameSite=Lax`）。更新系は `Content-Type`・`Origin`・本文サイズを検証。権限はサーバーで判定 | 第4.2節、第6.4節 |
| 4 | Next.js → PostgreSQL | `pg` の接続プール（最大5）。SQLは `lib/*.server.ts` に直接記述（ORMなし） | `DB_*`（`app.env`）の資格情報。SSLは `DB_SSLMODE` が `require`・`verify-ca`・`verify-full` のときだけ（既定 `disable`） | `customizations-db.server.ts:25-59` |
| 5 | 管理者CLI → PostgreSQL | `manage-admin.mts` が同じ `getDatabasePool` を使う。対話端末だけで動作し、パスワードは引数・環境変数で受け取らない | 接続設定は `DB_*` 環境変数または `backend/.env` | 第4.4節、第6.6節 |
| 6 | 取込ツール → 入力フォルダー | Excel COM（入力ブックを一時コピーして読取り専用で開く）。入力フォルダーの既定は共有フォルダー（UNC） | ツールを実行するWindowsユーザーの権限 | 第6.1.2項 |
| 7 | 取込ツール → Redmine Wiki | HTTP GET（`ncnu`・`ncsc` の2ページ）、ヘッダー `X-Redmine-API-Key`、タイムアウト30秒。URLはソース内のリテラル（HTTP） | APIキーは設定ツールでDPAPI暗号化して保存、または環境変数。通信は暗号化されない（HTTP） | 第6.1.2項、第7.1.4項 |
| 8 | 取込ツール → 出力フォルダー | Excel COM（`SaveAs`）で統合版xlsx、CSV（UTF-8 BOMあり）でスキップレポート | 同上 | 第6.1.2項 |
| 9 | 統合版 → DB | **手順・プログラムとも未定**。初回は、Pythonスクリプトがxlsxを直接読み、`psycopg` でDBへ接続して登録した（参考） | `backend\.env` の `DB_*` | 第6.1.4項 |
| 10 | 開発PC → サーバー | 配布ZIPを作成（`Build-Deployment.cmd`）。ZIPの転送・展開は自動ではない（README記載）。サーバーで `Update-App.cmd` を実行 | 管理者権限（UAC昇格）、SHA-256による配布物の照合 | 第6.5節 |
| 11 | タスクスケジューラー → `run-server.mjs` → `server.js` | 起動時（`AtStartup`）に `node.exe run-server.mjs --home <配置先>`。`run-server.mjs` が `node --env-file=config\app.env server.js` を起動 | 実行ユーザーは `LOCALSERVICE`（`ServiceAccount`・`RunLevel Limited`） | `windows.mjs:73-77`、`server.mjs:316-317` |

### 1.3 技術スタック

| 層 | 技術 | 版 | 根拠 |
| --- | --- | --- | --- |
| 画面 | React・React DOM | 19.3.0 | `frontend/package.json` |
| 画面・サーバー | Next.js（App Router、`output: "standalone"`） | 16.4.6 | 同、`next.config.ts:4` |
| スタイル | Tailwind CSS（`@tailwindcss/turbopack`）と手書きCSS | 4.3.3 | 同、`app/globals.css` |
| 言語 | TypeScript（`strict`） | ^5（ロック済み 5.9.3） | `package.json`、`package-lock.json` |
| DBドライバー | node-postgres（`pg`） | 8.23.1（ロック済み） | 同 |
| 実行環境 | Node.js | 22.18以上（`build-deployment.mjs` が検査。README記載も同じ。`engines` は未定義：Q-11） | `scripts/build-deployment.mjs` |
| テスト | `node:test`・`node:assert/strict` | — | `package.json:18-34` |
| 本番基盤 | Windows、IIS（URL Rewrite・ARR）、タスクスケジューラー、Windows PowerShell 5.1 | — | `deployment/operations/windows.mjs` |
| DB | PostgreSQL | 18.4（実DBの照会結果。system-overview.md 9.1節） | — |
| 取込ツール | VB.NET・.NET 8（Integrator：`net8.0`、設定ツール：`net8.0-windows`）、Excel COM Interop（`Microsoft.Office.Interop.Excel` 1.9）、Windows Forms、Windows DPAPI。ランチャーはC#（.NET Framework 4系の `csc.exe` でコンパイル） | — | 第7.2.4項 |
| 初回DB登録スクリプト | Python 3.14.2の仮想環境（`backend\.venv`）に `psycopg` 3.3.8・`python-dotenv` 1.2.4。実行に使った環境は要確認（Q-29） | — | 第4.7節 |
| 未使用の雛形 | FastAPI 0.162.4・SQLAlchemy 2.1.8・Alembic 1.20.1 ほか（`backend/requirements.txt`） | — | Q-03 |

---

## 2. コンポーネント構成

### 2.1 コンポーネント一覧

| コンポーネント | 実体（場所） | 実行場所・起動方法 | 主な入出力 |
| --- | --- | --- | --- |
| **Frontend** | `frontend/app/page.tsx`・`components/*.tsx`（8）・`layout.tsx`・`globals.css`・`lib/client-api.ts`、画面と共用の `lib/customizations.ts`・`lib/staff.ts` | 利用者のブラウザー。`/` を表示すると、Next.jsが配信したJavaScriptが動作する | 入力：利用者の操作。出力：`/api/*` へのHTTP要求。ブラウザー保存は `localStorage` のログオンIDだけ |
| **Backend** | `frontend/app/api/**/route.ts`（12）と、サーバー専用の `lib/*.server.ts`（5）・`lib/transport.ts`。`next build` で `server.js`（standalone）になる | アプリケーションサーバーのNode.jsプロセス（本番：タスクスケジューラーの常駐起動、開発：`next dev`） | 入力：HTTP要求・環境変数（`DB_*` ほか）。出力：JSON応答、PostgreSQLへのSQL、`console.error`（3箇所） |
| **DB** | PostgreSQL（`public` スキーマ）。DDL・移行SQLは `database/` の3本。基本3表のDDLはソースにない（Q-02） | DBサーバー。SQLの適用は手動（適用順の記載なし：Q-01） | 入力：Webアプリ・管理者CLI・（初回のみ）登録スクリプトからのSQL |
| **Import Tool（取込ツール）** | `IT/` の4プロジェクト（Integrator・設定ツール・Tests・Benchmark）、`Shared/`、`build/` | 利用者のWindows PC。配布セットの `01_設定.exe`・`02_統合版を作成.exe`。DBへは接続しない | 入力：個別カスタマイズ一覧（Excel）、Redmine Wiki、`settings.json`。出力：統合版（国立・私学のxlsx）、スキップレポート（CSV）、ログ |
| 配布・運用スクリプト | `Build-Deployment.cmd`、`frontend/scripts/`、`frontend/deployment/` | 開発PC（ビルド）、アプリケーションサーバー（`Update-App.cmd`・`Start-App.cmd`・`Stop-App.cmd`） | 入力：ソース、`config\server.json`・`app.env` の存在。出力：配布ZIP・ログ、IIS・タスク・ACLの設定 |
| 初回DB登録スクリプト（プロジェクト外） | `REG/` のPython 3本 | 開発PC。手動実行（初回のみ） | 入力：統合版xlsx、`backend\.env`。出力：DB（法人ヘッダ・ボディ）、実行記録（JSON・CSV）、結果xlsx |

### 2.2 Frontend の責務

| 責務 | 実装（実装から読み取れる事実） | 根拠 |
| --- | --- | --- |
| 画面の表示と切替 | 1ページ（`/`）の中で、認証状態により3種のトップ画面（ログイン・初期パスワード変更・メイン）を切り替え、メインでは8種の画面（`home`・`editSearch`・`inquiry`・`searchResults`・`detail`・`editDetail`・`history`・`master`）を `state` で切り替える。URLは変わらず、`next/link`・`next/navigation`・router・Server Actionsは使わない | `page.tsx:20-26,262-442` |
| 項目定義による画面の組立て | ヘッダ40項目・ボディ34項目・追加検索63項目。区分019の機能コード1で編集を制御し、キー・登録更新情報は常時保護 | `lib/customizations.ts`、`components/customization-form.tsx` |
| API呼出し | `requestJson`（`fetch` のラッパー）経由の15箇所（`cache: "no-store"`）。応答の検証、エラーの変換、401時の `customize-session-invalid` イベント通知 | `lib/client-api.ts`、`page.tsx` ほか |
| 入力の補助と形式チェック | HTML属性（`required`・`maxLength`・`pattern`・`min`・`max`・`step`）とJavaScript（保存時に無効な入力欄のタブへ移動して `reportValidity()`）。**最終的な検証はサーバーが行う** | `page.tsx:364-374`、第9.2節 |
| 変更項目の抽出と送信 | 保存時に、元の値と下書きを比較して変更のあった編集可能な項目だけを `PATCH` で送る。空白のみはNULL、数値は数値として比較する | `page.tsx:39-48` |
| 未保存の変更の保護 | 画面移動・再検索の前に確認ダイアログ（`window.confirm`）。変更中・保存中は `beforeunload` を登録する | `page.tsx:126-131,141-158` |
| セッションの管理（ブラウザー側） | 初回表示で `GET /api/auth/session`。`session_expires_at` までのタイマーで、期限が来たら未保存の変更を確認なしで破棄してログイン画面へ戻す。401を受けても同様に戻す | `page.tsx:95-122`、`lib/client-api.ts:15-16` |
| 権限に応じた表示制御 | `canEdit`（admin・editor）、`role === "admin"` で、メニュー・ボタンを無効にし、操作を中止する。**表示上の制御であり、認可の最終判断ではない** | `page.tsx:84,150-153,161,198,284,310-312,354,425` |
| 非同期処理の中断 | 検索・詳細・履歴の取得に `AbortController` を使い、画面移動・ログアウト・アンマウントで中断する | `page.tsx:79,87,155,164` |
| 状態の保持 | 画面の状態はすべてReactの `state`（メモリ）。URL・`sessionStorage`・Cookieには保存しない。ブラウザーへ保存するのは `localStorage` のキー `customize-manager-logon-id`（ログオンIDだけ）。画面層のフック：`useState` 28・`useRef` 2・`useCallback` 1・`useEffect` 7 | `components/login-form.tsx:5,47-51` |
| 責務外 | 認可の最終判断・DBへの直接接続・秘密情報の保持はしない。画面層からは `GET /api/masters`（区分マスタは `/api/metadata` から取得）、`/api/corporations` の `POST`・`PUT`・`DELETE` を呼ばない | UI解析 |

要確認：画面の対象ブラウザー（Q-06）、日時の表示形式・`beforeunload`・再ログイン後の状態の実機での挙動（Q-30）、画面の自動テストと受入確認の方法（Q-31）、CSS・型生成まわりの意図（Q-32）。

### 2.3 Backend の責務

Backendは、Next.jsのRoute Handler（`app/api`）とサーバー専用ライブラリ（`app/lib`）で、画面と同じNode.jsプロセスの中にある（`'use client'` のないサーバー側コード）。FastAPIの `backend/` は含まない（Q-03）。

| 責務 | 実装（実装から読み取れる事実） | 根拠 |
| --- | --- | --- |
| HTTP要求の受付と応答 | 12のRoute Handler。処理全体を `try/catch` で囲み、エラーを `apiFailure` の1か所でHTTP応答（JSON）へ変換する。成功・失敗とも `Cache-Control: no-store` | 第4.2節、`lib/api.server.ts:13-31` |
| 認証 | パスワード照合（scrypt）、ログイン失敗5回で15分停止、セッションの発行（32バイト乱数・SHA-256で保存・8時間）・検証・失効、本人のパスワード変更。ログイン失敗の応答は、原因によらず同じ固定文言 | `lib/auth.server.ts`、`lib/password.server.ts`、第6.4節 |
| 認可 | 権限（admin・editor・viewer）の判定、初期パスワード未変更の担当者の制限。更新系はトランザクションの外と中の2回、セッションと権限を検証する | `lib/auth.server.ts:107-116`、`lib/staff.ts:62-68` |
| 入力の検証 | 受信時（`Content-Type`・`Origin`・本文サイズ・UTF-8・JSON構文）と、許可項目・型・文字数・形式・列挙値・必須の検査。検索条件の項目IDも許可リストで照合する | `lib/api.server.ts:33-63`、`lib/customizations.ts`、`lib/staff.ts`、第9.2節 |
| データの参照 | 検索（法人×ボディの結合、条件・ページ指定）、詳細、メタデータ（区分マスタ・法人の選択肢・件数）、更新履歴、区分マスタ一覧、担当者一覧のSQL | `lib/customizations-db.server.ts`、`lib/staff-db.server.ts` |
| データの更新 | 許可項目のヘッダ／明細別更新、ヘッダのみ新規登録、区分マスター（機能コード1～5を含む）と担当者の保守。明細新規・複製・削除は行わない | `createCorporation`・`updateRecord`・`saveMaster`・`saveStaff`、`app/api/corporations/route.ts` |
| 更新の整合性 | トランザクション、行ロック（`FOR UPDATE`・`FOR SHARE`）、楽観ロック（`xmin`・`record_version`）、アドバイザリーロック、ロック待ち5秒・SQL実行15秒のタイムアウト | 第9.3節 |
| 変更履歴の記録 | 更新と同じトランザクションの中で、変更した項目ごとに `wg_cust_change_history` へ記録する。パスワードの値は記録しない | 第8.1節 |
| 接続設定の解決 | 接続文字列、または `PGHOST`／`DB_HOST` などの個別変数。未設定なら、開発時は `backend/.env` を読む。不足は `DatabaseConfigurationError`（503） | `customizations-db.server.ts:18-52`、第7.1.1項 |
| 責務外 | Excelなどのファイルの処理、DBスキーマの変更（`database/` のSQLの手動適用）、ログの保管・ローテーション、IIS・Windowsの設定 | 第7.3節、第8章 |

### 2.4 DB の責務

| 項目 | 内容 |
| --- | --- |
| 実体 | PostgreSQLの `public` スキーマ。Webアプリが使うテーブルは6つ（下表）。DBに残る旧テスト用のテーブルなど、アプリが使わないテーブルは system-overview.md の第7章を参照 |
| DBが担うこと | データの永続化、主キー・外部キー（ボディ→ヘッダ、セッション→担当者）・一意・CHECK制約、IDENTITY列による採番（ボディ・変更履歴）。`xmin` による版管理（Webアプリが楽観ロックに使う） |
| DBが担わないこと | 区分値の参照整合性（外部キーなし。アプリが `m_kbn` で検証）、更新日時・更新者の自動設定（トリガーなし。アプリが設定。初回登録スクリプトも、ユーザートリガーがあれば中止する：第9.6節） |
| スキーマ管理 | マイグレーションの仕組み（Alembicなど）は使っていない。`database/` のSQLを手動で適用する（Q-01）。基本3表のDDLはソースにない（Q-02） |

| テーブル | 役割 | Webアプリでの操作 | 根拠 |
| --- | --- | --- | --- |
| `wg_houzin_cust_head` | 法人ごとのヘッダ（法人・環境情報） | 参照、許可項目更新、新規登録。削除なし | `customizations-db.server.ts` |
| `wg_houzin_cust_body` | カスタマイズ1件ごとのボディ（明細） | 参照、FSE項目の更新（新規登録・削除なし） | 同:105-111,163,191,246,274 |
| `m_kbn` | 区分マスタ（画面の選択肢） | 参照、追加・更新（削除なし。無効化は `del_flg`） | 同:88,229,318-353 |
| `wg_cust_change_history` | 画面からの変更の履歴 | 追加（更新と同じトランザクション）、参照（新しい順に最大20行） | 同:85,208,294、`staff-db.server.ts:48` |
| `m_tanto` | 担当者（認証情報・権限・有効期間・ログイン停止） | 参照、追加・更新、パスワード設定、停止解除 | `staff-db.server.ts`、`auth.server.ts` |
| `wg_auth_session` | ログインセッション（トークンのSHA-256） | 追加（ログイン）、参照（検証）、削除（ログアウト・失効・期限切れの一括削除） | `auth.server.ts:65-72,98,119`、`staff-db.server.ts:55` |

テーブルの列・制約・件数・区分種別コードは system-overview.md の第7章・付録A（実DBの照会結果）、DDLのうちソースにあるものは第7.3節を参照する。

### 2.5 Import Tool（取込ツール）の責務

取込ツールは、個別のカスタマイズ一覧（Excel）を統合して、国立・私学の統合版を作る。**DBへは接続せず、DBへの登録は取込ツールの責務に含まれない**（ソースにDB接続のコードがない。第6.1節）。

| 構成要素 | 責務 | 根拠 |
| --- | --- | --- |
| 設定ツール（`01_設定.exe` → `CustomizeListIntegrator.Settings.exe`） | 入力フォルダー・出力フォルダー・出力の基準名・RedmineのAPIキー・表記ゆれリストの入力、検証、`settings.json` への保存（APIキーはDPAPIで暗号化）、操作手順の表示。RedmineにもExcelにも接続しない | 第6.1.1項 |
| Integrator（`02_統合版を作成.exe` → `CustomizeListIntegrator.exe`） | 設定の読込み、Redmine Wikiの取得（法人名・識別ID・区分の辞書。キャッシュあり）、入力フォルダー直下のExcelの読込み（対象判定・法人判定・シート選別・見出し検出・列の対応付け・行の抽出）、空明細・重複の除外、国立・私学への振分け、統合版xlsxとスキップレポートCSVの出力、ログの出力 | 第6.1.2項〜第6.1.3項 |
| ランチャー（C#） | `app\` 配下のexeを起動する（統合版は `--pause` 付き）。本体がなければ `MessageBox` | `build/Launcher.cs` |
| 共有ライブラリ（`Shared/`） | 設定データ・設定の読込／保存／検証（`ToolSettings.vb`）、DPAPIによる暗号化（`UserSecretProtector.vb`）。Integrator・設定ツール・Testsへソースリンクで共有 | 第4.6節 |
| Tests・Benchmark | 自作のテストランナー（模擬Wikiとxlsxフィクスチャを使用）、BenchmarkDotNetによる測定。通常運用では使わない | 第4.5節、Q-23 |
| 責務外 | DBへの書込み、元のExcelの変更（入力ブックは一時コピーを読取り専用で開く）、Webアプリへの連携、DB登録の手順 | 第6.1節 |

### 2.6 配布・運用基盤の責務

| 構成要素 | 責務 | 根拠 |
| --- | --- | --- |
| ビルド（`Build-Deployment.cmd` → `scripts/build-deployment.mjs`） | 本番ビルド、配布物のコピー（環境設定ファイルの除外）、ZIP作成と別フォルダーへの展開・全ファイルのSHA-256照合、展開物の起動確認、検証済みZIPの出力 | 第6.5節 |
| 更新（`Update-App.cmd` → `manage-server.mjs update`） | 配布物の検証、一時フォルダーでの起動確認、旧アプリの停止・退避、差替え、`installation.json`・ACL・タスク・IISの設定、失敗時の巻き戻し | 第9.4節 |
| 起動・停止（`Start-App.cmd`・`Stop-App.cmd`） | タスクの起動と起動待機、公開URLの確認／自アプリのプロセスだけの停止 | `server.mjs:251-294` |
| 常駐プロセス（`run-server.mjs`） | `config\app.env` を読ませて `server.js` を起動し、出力を `logs\server.log` へ追記し、終了を待つ | `server.mjs:296-340` |
| 管理者CLI（`manage-admin.mts`） | 初回管理者の作成と、管理者パスワードの再設定（実行する場所は要確認：Q-12） | 第6.6節 |
| 責務外 | DBの定義・データの変更とDBのバックアップ、Windowsの再起動、既存のIISサイト（Default Web Site）の変更・停止、ファイアウォール・DNS・証明書の信頼設定の変更、ログの削除。README記載（`deployment/README-server.md:54-59,77`）があり、`deployment/operations` にこれらを行うコードはない（`firewall`・`Certificate`・`dnscmd`・`Default Web Site`・`psql`・`DROP`・`ALTER TABLE` を検索して該当なし）。DB移行SQLの適用も手動（第7.3節） | `deployment/README-server.md`、第8章 |

### 2.7 初回DB登録スクリプトの責務（プロジェクト外）

統合版xlsxを読み、DBの現況と突き合わせて分析し、法人ヘッダの修正・追加とボディの登録を1つのトランザクションで行い、結果を検証して記録する（第6.1.4項）。DB登録の手順は未定であり、これは初回専用の参考実装である。ボディが空でなければ実行を拒否するため、2回目以降の登録・差分反映には使えない。

---

## 3. ディレクトリ構成

プロジェクトルート `C:\CustomizeManager` をローカルGitリポジトリ（ブランチ `main`）として管理する。ソース・設計書・DB移行SQL・配布用スクリプトを同一リポジトリに含め、配布ZIP・ログ・抽出データを含む `output/`、依存ライブラリ・仮想環境・ビルド生成物・接続設定は除外する。リモートリポジトリは未設定（2026-12-04確認）。

### 3.1 プロジェクト全体

```text
C:\CustomizeManager\
  .gitignore                 12行。output・frontend/node_modules・frontend/.next・frontend/.venv・backend/.venv・backend/.env・app.env などを除外
  .vscode\                    tasks.json（タスク「配布ZIP作成（ビルド・検証）」）・settings.json（Python指定）・CustomizeManager.code-workspace
  app.env                     DB接続設定のキー6個（DB_HOST・DB_PORT・DB_NAME・DB_USER・DB_PASSWORD・DB_SSLMODE）。スクリプトからは参照されない（Q-16）。2026-12-04時点では存在せず、Git除外対象
  Build-Deployment.cmd        19行。配布ZIP作成（scripts\build-deployment.mjs）の起動ラッパー
  README-server.md            78行。deployment\README-server.md（90行）の先頭78行と同一内容のコピー。どのスクリプトからも参照されない
  system-overview.md          システム概要設計書
  architecture.md             本書
  モックアップV1_修正版.html   画面モックアップ（DESIGN_REVIEW.md:3-5 がレビュー対象として記載）
  backend\                    FastAPI雛形（main.py 7行・requirements.txt 27行・.env キー6個）。他からの参照なし（3.4節）
  database\                   DB移行SQL 3本（3.4節）
  frontend\                   Next.js アプリ本体（3.2・3.3節）
  output\                     成果物・中間データ（3.4節）
```

- `.vscode\tasks.json:5,15-18`：タスクは1件で、`node.exe` で `frontend\scripts\build-deployment.mjs` を実行する。ビルドタスクの既定（`isDefault: true`）である。
- `.vscode\settings.json:2`：Pythonの既定インタープリターは `frontend\.venv\Scripts\python.exe`（`backend\.venv` ではない）。

### 3.2 frontend\app（画面・API・共通ライブラリ）

```text
frontend\app\
  layout.tsx                   19行  ルートレイアウト（<html lang="ja">、metadata、globals.css の読込）
  page.tsx                    443行  唯一のページ（"/"）。'use client'（page.tsx:1）
  globals.css                 142行  グローバルCSS（@import "tailwindcss"＋手書きルール）
  favicon.ico
  api\                              Route Handlers（12ファイル）
    auth\login\route.ts        13行  POST   ログイン
    auth\logout\route.ts       11行  POST   ログアウト
    auth\password\route.ts     13行  POST   本人のパスワード変更
    auth\session\route.ts       8行  GET    ログイン状態の取得
    corporations\route.ts      31行  GET・PATCH（POST・PUT・DELETE は405）
    history\route.ts           12行  GET    更新履歴
    masters\route.ts           24行  GET・POST・PATCH
    metadata\route.ts           8行  GET    区分マスタ・法人選択肢・件数
    staff\route.ts             27行  GET・POST・PATCH
    staff\password\route.ts    21行  POST   パスワード再設定（管理者）
    staff\unlock\route.ts      18行  POST   ログイン停止解除（管理者）
  components\                       画面部品（8ファイル）
    corporation-dialog.tsx     78行  Modal・CorporationPicker
    corporation-table.tsx      45行  CorporationTable
    customization-form.tsx     53行  FieldGrid
    login-form.tsx             86行  LoginForm
    master-maintenance.tsx    105行  MasterMaintenance
    password-change-form.tsx   40行  PasswordChangeForm
    search-panel.tsx           87行  SearchPanel
    staff-maintenance.tsx     180行  StaffMaintenance
  lib\                              共通ライブラリ（規模は旧スナップショット）
    ad.server.ts                     AD認証・本人情報の取得
    api.server.ts              94行  API共通処理（応答・エラー変換・入力受信・Cookie）
    auth.server.ts            139行  認証・セッション
    client-api.ts              38行  ブラウザー側のfetchラッパー
    customizations.ts         394行  型・項目定義・入力検証・表示整形（クライアントとサーバーの両方が使用）
    customizations-db.server.ts 365行 DB接続・トランザクション・検索・更新・履歴・区分マスタ
    password.server.ts         38行  パスワードハッシュ・セッショントークン
    staff-db.server.ts        175行  担当者マスタのDB操作
    staff.ts                  178行  担当者・認証の型・定数・入力検証
    transport.ts                9行  HTTP許可とSecure Cookieの判定
```

- `app` 直下にあるのは上記のファイルとフォルダーだけである。`error.tsx`・`global-error.tsx`・`not-found.tsx`・`loading.tsx`、画面ごとの `page.tsx`、`middleware.ts`・`proxy.ts` は存在しない（UI解析の確認）。
- `import "server-only"` を持つのは `api.server.ts`・`auth.server.ts`・`customizations-db.server.ts`・`password.server.ts`・`staff-db.server.ts` の5ファイル（各ファイルの1行目）。`customizations.ts`・`staff.ts`・`client-api.ts`・`transport.ts` にはない。

### 3.3 frontend の配布・スクリプト・テスト・設定

```text
frontend\
  deployment\                       配布物の一部になるサーバー操作一式（ZIPのルートへ入る）
    Update-App.cmd              10行  更新（operations\manage-server.mjs update --interactive）
    Start-App.cmd               12行  起動
    Stop-App.cmd                12行  停止
    server-defaults.json        11行  server.json の初期値（9キー）
    README-server.md            90行  サーバー操作手順（README記載）
    operations\
      manage-server.mjs        182行  update・start・stop の統括CLI
      server.mjs               340行  設定検証・ポート・プロセス・タスク・IIS・起動停止・常駐プロセス本体
      windows.mjs              180行  Windows PowerShell 5.1 を呼ぶ操作（ACL・タスク・IIS・UAC昇格）
      files.mjs                 91行  配布物の列挙・コピー・ハッシュ照合・JSON入出力
      run-server.mjs            12行  タスクスケジューラーから起動される常駐プロセスのエントリ
  scripts\                          配布物には入らない開発・保守用スクリプト
    build-deployment.mjs       327行  配布ZIPの作成・検証
    manage-admin.mts            63行  管理者アカウントの作成・パスワード再設定（CLI）
    register-server-only.mjs    10行  CLI・テスト用に `server-only` の解決先を差し替えるフック
  tests\                            node:test によるテスト（5ファイル・18テスト）
    management.test.mts        160行  6テスト
    authentication.test.mts    246行  5テスト
    auth-http.test.mts         216行  1テスト
    build-deployment.test.mjs   94行  3テスト
    server-operations.test.mjs 208行  3テスト
  public\                           静的資材（file.svg・globe.svg・next.svg・vercel.svg・window.svg・geist-latin.woff2・geist-mono-latin.woff2）。appの画面コードからは参照されない（UI解析の確認）
  package.json                35行  scripts 11件・依存 4件・開発依存 9件
  package-lock.json                  lockfileVersion 3
  next.config.ts              21行  output: "standalone" ほか
  tsconfig.json               35行
  eslint.config.mjs           18行
  next-env.d.ts                7行  Next.js 生成（編集不可のコメントあり）
  tsconfig.tsbuildinfo               生成物（incremental ビルド情報）
  AGENTS.md                   30行  Next.js が自動書込みするAIエージェント向け記載（next dev が書込み・再追加すると記載）
  DESIGN_REVIEW.md            52行  基本設計書との差異と採用した補完仕様
  README.md                  254行  Webアプリ説明書
  .gitignore                  41行
  .next\                            ビルド成果物（生成物）
  node_modules\                     依存パッケージ（生成物）
  .venv\                            Python仮想環境（Python 3.14.2。導入済みのパッケージは pip のみ）。用途は要確認（Q-04）
```

### 3.4 database・backend・output

```text
database\                           DB移行SQL（手動適用。適用順の記載なし：Q-01）
  20261201_add_screen_change_history.sql          39行  変更履歴テーブル wg_cust_change_history ＋ インデックス2本
  20261201_unify_category_codes_and_versions.sql 131行  区分値の統一（有無11列・製品バージョン2列）、m_kbn への 0013・0014 追加
  20261202_add_staff_authentication.sql           60行  担当者テーブル m_tanto ＋ セッションテーブル wg_auth_session
backend\                            FastAPI雛形（稼働有無は要確認：Q-03）
  main.py                      7行  GET /health だけを返す
  requirements.txt            27行  依存パッケージ27件（alembic・fastapi・psycopg・SQLAlchemy ほか。すべて == 固定）
  .env                         6行  キー名: DB_HOST・DB_PORT・DB_NAME・DB_USER・DB_PASSWORD・DB_SSLMODE
  .venv\ ・ __pycache__\            生成物。`.venv` はPython 3.14.2の仮想環境で、requirements.txt の27パッケージ（`psycopg`・`python-dotenv` を含む）と pip が導入済み（`pyvenv.cfg`・`site-packages` で確認）
output\                             成果物・中間データ
  deployments\                      配布ZIP（CustomizeManager_<UTC日時>_<6桁hex>.zip）と同名の .log（6組）
  HEAD_DATA.csv                     134行×20列。ヘッダ行なし（Q-17）
  KBN_DATA.csv                      43行×6列。ヘッダ行なし（Q-17）
  BODY_DATA.csv                     約10.6MB。ヘッダ行なし。列数が1・6・14・19の行が混在（Q-17）
  customization_import_result_20261201.xlsx   2026-12-01の初回DB登録の結果（Excel）
  NCNU_NAR.MA_TANTO_ORG.sql         Oracle用DDL（スキーマ NCNU_NAR、テーブル MA_TANTO_ORG）。README.md:125・DESIGN_REVIEW.md:48 が「参考」と記載するのみで、コードからの参照はない（Q-17）
```

- ルートの `.gitignore` は `output/`・`frontend/.venv/`・`backend/.env`・`app.env` などを除外し、`frontend/.gitignore` は `.env*` などを除外する。`git check-ignore` で除外を確認する。`output/` の参考資料は設計書から参照されるが、Gitには含めず別途保管する。
- `backend/main.py` を参照するファイルはない（`package.json`・`deployment`・`.vscode`・`Build-Deployment.cmd` を確認）。`backend/.env` を参照するのは `app/lib/customizations-db.server.ts:30-31`（接続環境変数がないときの読込み）と `scripts/build-deployment.mjs:195`（ビルド検証の起動時）。

### 3.5 取込ツール（CustomizeListIntegrator）

ソリューションのルート（以下 `IT/`）は `\\172.16.41.193\c$\Users\matsukawa_ko\test\CustomizeListIntegrator\` である（`bin`・`obj`・`.vs` は除く）。ソースの文字コードは、UTF-8（BOMなし／BOMあり）と cp932（BOMなし）が混在する（cp932は `.vb` 10ファイル、`.ps1` 2ファイル、`README.md`）。

```text
IT\
  CustomizeListIntegrator.sln       4,227B  Visual Studio 17。登録は Integrator・Settings・BenchmarkSuite1 の3つ（Tests は未登録：Q-23）
  Directory.Build.targets            36行   Release ビルドの後に配布セットを自動生成するMSBuildターゲット
  .editorconfig                             html は utf-8-bom、vbproj は utf-8 の2規則だけ（.vb の文字コードは規定なし）
  README.md                        14,143B  cp932
  ツール仕様・操作手順.html        45,311B  UTF-8 BOM。配布セットにも同梱される
  カスタマイズ一覧_統合版_国立.xlsx  2,439,910B ／ カスタマイズ一覧_統合版_私学.xlsx  337,330B
                                            出力規則と同名の統合版（内容は未解析。生成元・保管の意図は要確認：Q-22）
  assets\                                   IntegratorCat.ico・SettingsCat.ico
  CustomizeListIntegrator\                  統合ツール本体（VB・net8.0・Exe）
    Program.vb                2,418B  エントリポイント（Module Program）
    Common.vb                 2,223B  出力列・見出し検出語・見出し別名の定数（Module Common）
    CustomizeRecord.vb        1,050B  明細1行の型
    ImportRowFilter.vb          613B  取込行・値の有無の判定
    RecordOutputFilter.vb     1,234B  空明細・重複の判定
    Logger.vb                 1,953B  ログ出力
    ImportSkipReport.vb       2,576B  取込スキップレポート（CSV）
    ExcelImporter.vb         29,251B  Excel COM による入力ブックの読込み
    ExcelExporter.vb          8,542B  Excel COM による統合版ブックの作成
    UserIdentifierMap.vb     19,601B  Redmine Wikiの取得・解析・キャッシュ・法人照合・区分判定（Module）
    CustomizeListIntegrator.vbproj    COMReference Microsoft.Office.Interop.Excel（型を埋め込み）
    My Project\launchSettings.json    Visual Studio用の起動プロファイル（環境変数の値を含む：Q-27）
  CustomizeListIntegrator.Settings\         設定ツール（VB・net8.0-windows・WinExe。Windows Forms）
    Program.vb                  327B  Main
    SettingsForm.vb          13,609B  設定画面
    FileOverridesForm.vb      4,363B  表記ゆれリスト編集画面
  CustomizeListIntegrator.Tests\            自作テストランナー（VB・net8.0・Exe。フレームワークなし）
    Program.vb               73,285B  テストと模擬Wiki
    ExcelImportFixture.vb     9,876B  xlsxフィクスチャ生成（OpenXMLを直接組立て）
  Shared\                                   Integrator・Settings・Tests へソースリンクで共有
    ToolSettings.vb          10,142B  設定データ・設定の読込／保存／検証
    UserSecretProtector.vb    4,617B  Windows DPAPI による暗号化
  BenchmarkSuite1\                          ベンチマーク（C#・net9.0・BenchmarkDotNet）。ExcelInteropBenchmark.vb は csproj から参照されない
  build\                                    配布用ランチャーと生成・検証スクリプト
    Launcher.cs・New-DistributionLaunchers.ps1・Test-DistributionLaunchers.ps1・Generate-AppIcons.ps1・Distribution-README.html・tests\LauncherProbe.cs
  artifacts\distribution\Release\           配布セットのステージ（dist\Release\ と同一の472ファイル）
  dist\Release\CustomizeListIntegrator\     配布セット（利用者へ配布するもの）
    01_設定.exe・02_統合版を作成.exe・README.html・ツール仕様・操作手順.html
    app\                                    468ファイル：CustomizeListIntegrator.exe/.dll・CustomizeListIntegrator.Settings.exe/.dll・
                                            *.deps.json・*.runtimeconfig.json・.NETランタイム一式（自己完結）・13言語のフォルダー
```

- 配布セットには、`launchSettings.json`・`settings.json`・`logs`・`cache`・xlsx・csv は含まれない（`IT/dist\Release` と `artifacts\distribution\Release` の一覧）。
- 実行時に作成されるもの：`app\logs\yyyyMMdd.log`、`app\cache\user-identifiers.json`（いずれも `AppContext.BaseDirectory` 基準）、`%LOCALAPPDATA%\CustomizeListIntegrator\settings.json`、出力フォルダー（既定は `app\`）の統合版xlsx 2ファイルとスキップレポートCSV、入力ブックの一時コピー `%TEMP%\<GUID>.<拡張子>`（削除処理はない：Q-20）。
- プロジェクト間に `ProjectReference` はなく、共有は `Shared\` のソースリンクで行う（`IT/CustomizeListIntegrator/CustomizeListIntegrator.vbproj:11-12`、`IT/CustomizeListIntegrator.Settings/CustomizeListIntegrator.Settings.vbproj:13-14`、`IT/CustomizeListIntegrator.Tests/CustomizeListIntegrator.Tests.vbproj:10-11`）。Testsは、Integratorの一部のソース（`UserIdentifierMap`・`Logger`・`ImportSkipReport`・`ImportRowFilter`・`CustomizeRecord`・`RecordOutputFilter`）もソースリンクで取り込み、Excel実機を使うときだけ本体DLLを `Assembly.LoadFrom` で呼ぶ。

### 3.6 本番サーバーの配置構成（スクリプトが定める構成）

配置先 `<home>` の既定は `C:\Apps\CustomizeManager`（`deployment/operations/server.mjs:12`）である。次はスクリプトが作成・参照するフォルダーとファイルで、本番サーバーの実状態ではない（実状態は system-overview.md 9.3節）。

```text
<home>\
  app\                  配布物の本体。update が staging を rename して差し替える（manage-server.mjs:75）
                        Next.js standalone（server.js・.next・node_modules・public）と operations\*.mjs・*.cmd・server-defaults.json・README-server.md
  config\               app.env（利用者が一度だけ配置。update は存在を確認するだけで作成しない。manage-server.mjs:46-48）
                        server.json（update が不在のときだけ server-defaults.json から作成。manage-server.mjs:50-55）
  iis\                  web.config（update が毎回生成。windows.mjs:110）。IISサイトの物理パス
  logs\                 operation_<ミリ秒>_<action>.log、server.log
  runtime\              process.json
  backups\              旧アプリ app_<日時17桁>_<6桁hex>、失敗した配布物 failed_<16桁hex>、IIS設定の退避 iis_<GUID>.config
  app-staging-XXXXXX\   update 中だけ存在する一時フォルダー（終了時に削除）
  installation.json     { "application": "CustomizeManager", "version": 1 }。update が書込み、start・stop・常駐プロセスが読む
  Start-App.cmd・Stop-App.cmd   update が app\ から複製（Update-App.cmd は複製しない。manage-server.mjs:81-82）
```

- `incoming\`（配布ZIPの展開先）をスクリプトは作成も参照もしない。`Update-App.cmd` は展開先の `operations\manage-server.mjs` を固定で実行し、展開先が `<home>\app` と同じ場合は中止する（`Update-App.cmd:6`、`manage-server.mjs:32`）。
- 配布ZIPのルートは、`.next`（244エントリ）・`node_modules`（1,416）・`operations`（5）・`public`（7）と、`deployment-info.json`・`deployment-manifest.json`・`package.json`・`README-server.md`・`server.js`・`server-defaults.json`・`Start-App.cmd`・`Stop-App.cmd`・`Update-App.cmd` である（最新ZIP CustomizeManager_20261203003223_da32bc の実物。1,681エントリ）。`scripts\`（管理者CLI・ビルド）、`tests\`、`backend\`、環境設定ファイルは含まれない。

---

## 4. モジュール構成

「モジュール」は、TypeScript/JavaScriptではソースファイル、VB.NETでは `Module` 宣言を含むソースファイル単位とする。「利用箇所」は、`import`（静的・動的）で確認した呼び出し元である。

### 4.1 Webアプリ：共通ライブラリ（app/lib）

| モジュール | 責務（実装から読み取れる事実） | 主な定義（行） | 利用箇所 |
| --- | --- | --- | --- |
| `lib/customizations.ts`（394行） | 項目定義（ヘッダ40項目・ボディ34項目・検索項目59）、画面とAPIで共通の型、入力の検証と正規化（検索条件・明細更新・区分マスタ入力・書込み元の確認）、表示値の整形、入力エラー型。`server-only` なし（ブラウザーも使用） | `HEADER_FIELDS`(14)・`BODY_FIELDS`(63)・`SEARCH_FIELDS`(148)・`INITIAL_SEARCH`(143)、型 `FieldDefinition`(4)・`MasterRow`(106)・`Metadata`(124)・`SearchConditions`(134)・`SearchResult`(169)・`RecordKey`/`RecordDetail`/`RecordPatch`(176-188)・`HistoryRow`(190)・`MasterInput`(201)、`normalizeSearch`(210)・`displayValue`(214)・`InputError`(229)・`validateWriteOrigin`(238)・`objectInput`(252)・`productCode`(272)・`recordKey`(277)・`parseRecordPatch`(314)・`parseSearch`(327)・`parseMasterInput`(375) | 画面（page.tsx・corporation-dialog・corporation-table・customization-form・master-maintenance・search-panel・staff-maintenance）、lib（customizations-db.server・api.server・auth.server・staff・staff-db.server）、api（corporations・history・masters）、tests（management・authentication・server-operations） |
| `lib/customizations-db.server.ts`（365行） | DB接続プールの生成と接続設定の解決、トランザクション実行、メタデータ・検索・詳細・更新・履歴・区分マスタ保存のSQL。`server-only` | `DatabaseConfigurationError`(18)・`getDatabasePool`(25)・`inTransaction`(64)・`getMasters`(81)・`getMetadata`(93)・`searchWhere`(124)・`searchRecords`(152)・`getRecord`(179)・`updateRecord`(237)・`getHistory`(289)・`saveMaster`(314)。非export：`writeHistory`(202)・`changedValues`(216)・`validateMasters`(224)・`masterIsUsed`(301) | lib（api.server・auth.server・staff-db.server）、api（corporations・history・masters・metadata・staff・staff/password・staff/unlock）、scripts/manage-admin.mts、tests（management・authentication・auth-http） |
| `lib/api.server.ts`（94行） | Route Handler共通のHTTP処理：JSON応答（`Cache-Control: no-store`）、例外のHTTP応答への変換、更新系リクエスト本文の受信と検証（Content-Type・Origin・サイズ・UTF-8）、セッションCookieの読取・設定・削除、ログイン系操作のHTTPS要求、API認可の入口。`server-only` | `json`(13)・`apiFailure`(17)・`mutationInput`(33)・`sessionToken`(65)・`requireApiUser`(69)・`requireCredentialTransport`(74)・`setSessionCookie`(81)・`clearSessionCookie`(89) | api の全Route Handler |
| `lib/auth.server.ts`（139行） | ログイン認証（パスワード照合・失敗回数・15分停止・セッション発行）、セッション検証、ログアウト、本人のパスワード変更。`server-only` | `SESSION_COOKIE`(9)・`LoginAttempt`(24)・`attemptLogin`(54)・`loginWithPassword`(86)・`getSessionUser`(93)・`requireSession`(107)・`logoutSession`(118)・`attemptPasswordChange`(122)・`changeOwnPassword`(135) | lib/api.server（`SESSION_COOKIE`・`requireSession`）、api（auth/login・auth/logout・auth/password・auth/session）、tests/authentication.test.mts |
| `lib/password.server.ts`（38行） | scryptによるパスワードのハッシュ化と照合（N=32768・r=8・p=3、ソルト16バイト、鍵長64バイト）、セッショントークンの生成（32バイト乱数のbase64url）・SHA-256ハッシュ化・形式検査（43文字）。`server-only` | `PARAMETERS`(4)・`hashPassword`(15)・`verifyPassword`(21)・`createSessionToken`(34)・`sessionHash`(35)・`validSessionToken`(36) | lib（auth.server・staff-db.server）、tests（authentication・auth-http） |
| `lib/staff.ts`（178行） | 担当者・認証の型と定数（権限3種・セッション8時間・パスワード5〜128文字・ログイン失敗5回）、権限判定、担当者・ログイン・パスワードの入力検証。`server-only` なし（ブラウザーも使用） | `StaffRole`(3)・`ROLE_NAMES`(4)・`SESSION_SECONDS`(5)・`PASSWORD_MIN`(6)・`PASSWORD_MAX`(7)・`MAX_LOGIN_FAILURES`(8)・`SessionUser`(10)・`StaffRow`(19)・`StaffInput`(37)・`AuthError`(53)・`canEdit`(62)・`requireRole`(66)・`passwordValue`(101)・`parseLogin`(118)・`staffVersion`(126)・`staffCode`(134)・`parseStaff`(140)・`parseStaffAction`(167)・`parsePasswordChange`(174) | 画面（page.tsx・login-form・master-maintenance・password-change-form・staff-maintenance）、lib（api.server・auth.server・staff-db.server・customizations-db.server）、api（auth/login・auth/password・staff・staff/password・staff/unlock）、scripts/manage-admin.mts、tests（authentication・management・auth-http） |
| `lib/staff-db.server.ts`（175行） | 担当者マスタ（`m_tanto`）のDB操作：一覧・取得・登録（担当者コードの自動採番）・更新・パスワード設定／再設定・ログイン停止解除・初回管理者作成、担当者変更の履歴記録、セッション失効。`server-only` | `lockStaffManagement`(30)・`listStaff`(34)・`getStaff`(38)・`createInitialAdministrator`(94)・`saveStaff`(102)・`setStaffPassword`(141)・`resetStaffPassword`(157)・`unlockStaff`(163)。非export：`history`(44)・`revokeStaffSessions`(54)・`insertStaff`(58) | lib/auth.server（`lockStaffManagement`・`setStaffPassword`）、api（staff・staff/password・staff/unlock）、scripts/manage-admin.mts、tests/authentication.test.mts |
| `lib/transport.ts`（9行） | 本番でHTTPを許可するか、CookieにSecureを付けるかの判定。`CUSTOMIZE_MANAGER_ALLOW_HTTP` が未設定・`0`・`1` 以外ならエラー | `transportPolicy`(1) | lib/api.server.ts:9、tests/authentication.test.mts:19 |
| `lib/client-api.ts`（38行） | ブラウザー側の `fetch` ラッパー：JSON応答の検証、エラーの変換、401時のセッション無効イベント通知 | `requestJson`(1)・`errorMessage`(23)・`SESSION_INVALID_EVENT`(26)・`ApiError`(28) | 画面（page.tsx・login-form・master-maintenance・password-change-form・staff-maintenance） |

### 4.2 Webアプリ：Route Handlers（app/api）

すべてのRoute Handlerは、処理全体を `try { … } catch (error) { return apiFailure(error); }` で囲む。成功応答は `json()` を通り `Cache-Control: no-store` が付く。

| パス | メソッド | 認可 | 処理の流れ |
| --- | --- | --- | --- |
| `/api/auth/login` | POST | なし（認証前） | `requireCredentialTransport` → `parseLogin(mutationInput(request, 4096))` → `loginWithPassword(login, 現在のCookie)` → `setSessionCookie` |
| `/api/auth/logout` | POST | なし（Cookieのトークンを失効） | `mutationInput(request, 4096)` → `logoutSession` → `clearSessionCookie` |
| `/api/auth/password` | POST | セッション必須（全権限。初期パスワード未変更でも可） | `requireCredentialTransport` → `parsePasswordChange(mutationInput(request, 4096))` → `changeOwnPassword` → `clearSessionCookie` |
| `/api/auth/session` | GET | なし（未ログインは `user: null`） | `getSessionUser(Cookieのトークン)` → `{ user }` |
| `/api/corporations` | GET | admin・editor・viewer | `requireApiUser` → `detail=1` なら `getRecord(recordKey(クエリ))`、それ以外は `parseSearch` → `searchRecords` |
| `/api/corporations` | PATCH | admin・editor | `requireApiUser(["admin","editor"])` → `parseRecordPatch(mutationInput(request))` → `inTransaction`（内で `requireApiUser(…, client, true)` → `updateRecord`） |
| `/api/corporations` | POST・PUT・DELETE | — | 405と固定メッセージ（新規登録・全体更新・削除は不可） |
| `/api/history` | GET | admin・editor・viewer | `requireApiUser` → `getHistory(recordKey(クエリ))` |
| `/api/masters` | GET | admin | `getMasters()` |
| `/api/masters` | POST・PATCH | admin | `requireApiUser(["admin"])` → `parseMasterInput(mutationInput(request), creating)` → `inTransaction`（内で `requireApiUser(…, client, true)` → `saveMaster`）。応答は POST が201、PATCH が200 |
| `/api/metadata` | GET | admin・editor・viewer | `getMetadata()` |
| `/api/staff` | GET | admin | `listStaff()` |
| `/api/staff` | POST・PATCH | admin | （POSTのみ `requireCredentialTransport`）→ `parseStaff(mutationInput(request, 16384), creating)` → `inTransaction`（`lockStaffManagement` → `requireApiUser(…, client, true)` → `saveStaff`）。応答は POST が201、PATCH が200 |
| `/api/staff/password` | POST | admin | `requireCredentialTransport` → `parseStaffAction(…, "password")` → `inTransaction`（`lockStaffManagement` → `requireApiUser` → `resetStaffPassword`） |
| `/api/staff/unlock` | POST | admin | `parseStaffAction(…, "unlock")` → `inTransaction`（`lockStaffManagement` → `requireApiUser` → `unlockStaff`） |

- `requireApiUser` の既定の権限は `admin`・`editor`・`viewer`（`api.server.ts:69`）。`requireSession` は、初期パスワード未変更の担当者（`password_change_required`）を `allowPasswordChange` 指定がない限り403（コード `PASSWORD_CHANGE_REQUIRED`）で拒否する（`auth.server.ts:107-116`）。
- 更新系の `PATCH`・`POST` は、トランザクションの外で1回、内で1回（`lock = true` ＝ `FOR SHARE OF t`）の計2回、セッションと権限を検証する。
- ファイル名と実装：`/api/metadata` の `route.ts` は、`import { NextRequest } from "next/server"` が7行目（ファイル末尾）にある（`app/api/metadata/route.ts:7`）。

### 4.3 Webアプリ：画面（page.tsx・components・layout）

| モジュール | 責務（実装から読み取れる事実） | 主な定義 | 利用箇所 |
| --- | --- | --- | --- |
| `layout.tsx`（19行） | `<html lang="ja">`・`<body>`、`metadata`（title「財務会計システム カスタマイズ照会システム」）、`globals.css` の読込 | `metadata`(4)・`RootLayout`(10) | App Router（他からのimportなし） |
| `page.tsx`（443行） | 唯一のページ（`/`）。認証状態の確認、3種のトップ画面（ログイン・初期パスワード変更・メイン）と8種の画面（`Page`）の切替、検索・詳細・保存・履歴・ログアウトのAPI呼出しと状態保持、未保存変更の破棄確認、セッション期限タイマー、ダイアログの起動。`useState` 28・`useRef` 2・`useCallback` 1・`useEffect` 7 | `Home`（既定export、50行）・`Page` 型(20)・`TITLES`(21)・`NAVIGATION`(26)・`recordParams`(33)・`changes`(39) | App Router |
| `components/corporation-dialog.tsx`（78行） | 共通モーダル（`<dialog>`）と、法人識別子の検索ポップアップ | `Modal`(7)・`CorporationPicker`(38) | page.tsx（両方）、master-maintenance（`Modal`）、staff-maintenance（`Modal`） |
| `components/corporation-table.tsx`（45行） | 検索結果の表とページ送り | `CorporationTable`(3) | page.tsx |
| `components/customization-form.tsx`（53行） | 項目定義（`FieldDefinition`）に基づく参照・編集フォーム | `FieldGrid`(3) | page.tsx |
| `components/login-form.tsx`（86行） | ログイン画面、ログオンIDの `localStorage` 保存 | `LoginForm`(24) | page.tsx |
| `components/master-maintenance.tsx`（105行） | マスタ種別の切替、区分マスタの追加・編集、取込値一覧の表示、担当者保守の呼出し | `MasterMaintenance`(8) | page.tsx |
| `components/password-change-form.tsx`（40行） | 本人のパスワード変更フォーム | `PasswordChangeForm`(5) | page.tsx |
| `components/search-panel.tsx`（87行） | 検索条件フォーム（固定4項目＋追加条件） | `SearchPanel`(3) | page.tsx |
| `components/staff-maintenance.tsx`（180行） | 担当者の一覧・検索・追加・編集・パスワード再設定・停止解除 | `StaffMaintenance`(25) | master-maintenance.tsx |
| `globals.css`（142行） | グローバルCSS（`@import "tailwindcss"`、`:root` 変数6個、手書きのルール、`@media` 2か所） | — | layout.tsx |

- `'use client'` の宣言は `page.tsx:1` だけである。`components/` のファイルに宣言はなく、`page.tsx` からimportされるため、Next.jsの規則によりクライアント側で動作する（ソースに明示の宣言はない）。
- 画面層が `import` する外部パッケージは `react` と `next`（型のみ）だけで、状態管理ライブラリ・ルーター・`next/link`・`next/image`・`next/font` は使用していない。
- 画面状態はすべてReactの `state`（メモリ）で、URL・`sessionStorage`・Cookieには保存しない。ブラウザーへ保存するのは `localStorage` のキー `customize-manager-logon-id`（ログオンIDのみ）だけである（`components/login-form.tsx:5,47-51`）。

### 4.4 配布・サーバー操作スクリプト

| モジュール | 責務（実装から読み取れる事実） | 主な定義（行） | 利用箇所 |
| --- | --- | --- | --- |
| `Build-Deployment.cmd`（19行） | 配布ZIP作成の起動ラッパー。`node.exe` を PATH、なければ `%ProgramFiles%\nodejs\node.exe` から探して `build-deployment.mjs` を実行する。`--no-pause` で最後の `pause` を省略 | — | 開発者の手動実行 |
| `scripts/build-deployment.mjs`（327行） | 配布ZIPの作成・検証・出力：本番ビルド→配布ファイルのコピー→ZIP作成と別フォルダーへの展開・全ファイルのハッシュ照合→展開後の起動・画面資材・認証APIの確認→検証済みZIPの出力 | `main`(234)・`acquireBuildLock`(33)・`stopChild`(46)・`startChild`(90)・`runCommand`(102)・`zipRoundTrip`(120)・`localGet`(132)・`verifyRunningServer`(151)・`availablePort`(180)・`smokeTest`(193) | `Build-Deployment.cmd:14`、`.vscode/tasks.json`、`npm run package:deployment`、tests/build-deployment.test.mjs |
| `deployment/Update-App.cmd`・`Start-App.cmd`・`Stop-App.cmd` | `manage-server.mjs` の `update`・`start`・`stop` を `--interactive` 付きで起動するラッパー。成否にかかわらず最後に `pause` する | — | サーバー運用者の手動実行 |
| `deployment/operations/manage-server.mjs`（182行） | `update`・`start`・`stop` の統括CLI：管理者確認とUAC昇格、同時実行の排他、操作ログ、更新と旧版への巻き戻し | `operationLock`(18)・`updateApplication`(28)・`main`(119) | `*.cmd`、tests/server-operations.test.mjs（`updateApplication`・`operationLock`） |
| `deployment/operations/server.mjs`（340行） | 設定の検証、ポート・プロセス・タスクスケジューラー・IISの操作、起動・停止、常駐プロセス本体（`runServer`） | `DEFAULT_HOME`(12)・`validateHome`(14)・`validateSettings`(21)・`settingsAt`(36)・`taskArguments`(40)・`assertOwnedTask`(44)・`requestLocal`(54)・`freePort`(89)・`ensurePortFree`(101)・`waitForServer`(113)・`smokePackage`(139)・`ownedProcesses`(173)・`WindowsBackend`(194)・`iisXml`(227)・`startApplication`(251)・`stopApplication`(282)・`runServer`(296) | manage-server.mjs、run-server.mjs、tests/server-operations.test.mjs |
| `deployment/operations/windows.mjs`（180行） | Windows PowerShell 5.1 を子プロセスとして呼び、管理者判定・プロセス・タスク・ACL・IIS・UAC昇格を実行する（アクション9個） | `powershell`(4)・`powershellScript`(11)・`windowsOperation`(137)・`processInfo`(156)・`stopProcess`(157)・`elevate`(159) | manage-server.mjs（`elevate`・`windowsOperation`）、server.mjs（`windowsOperation`・`processInfo`・`stopProcess`）、tests/server-operations.test.mjs |
| `deployment/operations/files.mjs`（91行） | 配布物の列挙・コピー・ハッシュ照合・JSON入出力・検証 | `isEnvironmentFile`(6)・`hashFile`(11)・`inventory`(17)・`copyDeployment`(34)・`verifyInventory`(41)・`readJson`(47)・`writeJson`(55)・`inside`(63)・`writeManifest`(68)・`verifyPackage`(74) | manage-server.mjs、server.mjs（`readJson`・`writeJson`）、scripts/build-deployment.mjs、tests。`inside` は呼び出し元がない |
| `deployment/operations/run-server.mjs`（12行） | タスクスケジューラーから起動される常駐プロセスのエントリ（`--home <配置先>` が必須）。`runServer` を実行する | — | タスク `CustomizeManager_App`（`windows.mjs:73`、`server.mjs:40-42`）、tests/server-operations.test.mjs |
| `scripts/manage-admin.mts`（63行） | 初回管理者の作成と管理者パスワードの再設定（対話端末だけで動作。パスワードは引数・環境変数で受け付けない） | `main`(24) | npm scripts `create-admin`・`reset-admin-password` |
| `scripts/register-server-only.mjs`（10行） | `node:module` の `registerHooks` で、`server-only` の解決先を `next/dist/compiled/server-only/empty.js` へ差し替える | — | `package.json:13-16` の4つのnpm script（`node --import`） |

### 4.5 テスト

ランナーはNode.js組込みの `node:test`、アサーションは `node:assert/strict`。jest・vitest・playwrightは使用していない（`package.json:18-34`）。モックライブラリもなく、ローカルの `http.createServer` とテスト内クラス `DirectBackend`（`server-operations.test.mjs:48-81`）を自作している。

| テストファイル | テスト数 | 検証対象 | 使用するモジュール | 前提 |
| --- | --- | --- | --- | --- |
| `tests/management.test.mts`（160行） | 6 | 入力検証（`parseRecordPatch`・`parseSearch`・`parseMasterInput`・`validateWriteOrigin`・`searchWhere`）、実DBでの更新・履歴・競合・ロールバック | customizations.ts、customizations-db.server.ts、staff.ts（型） | 6件目だけ `CUSTOMIZE_MANAGER_DB_TESTS=1` と実DB接続 |
| `tests/authentication.test.mts`（246行） | 5 | `transportPolicy`、パスワード・担当者の入力検証、ハッシュ、自動採番の入力規則、実DBでのログイン・停止・権限・パスワード変更・セッション失効 | customizations-db.server.ts、auth.server.ts、staff-db.server.ts、password.server.ts、staff.ts、customizations.ts、transport.ts | 5件目だけ `CUSTOMIZE_MANAGER_DB_TESTS=1` と実DB接続 |
| `tests/auth-http.test.mts`（216行） | 1 | 稼働中の開発サーバーへHTTPで接続し、全データAPIの認証・Cookie属性・パスワード変更・権限・停止・失効を通しで検証 | customizations-db.server.ts（`getDatabasePool`）、password.server.ts、staff.ts（型） | `CUSTOMIZE_MANAGER_TEST_URL`（ループバックのhttpのみ）、サーバーとテストが同じDB、DBに `product=1`・`identifier=MR`・`bodyId=1` の明細が存在すること |
| `tests/build-deployment.test.mjs`（94行） | 3 | 配布コピーとZIP往復（隠しフォルダー保持・junction実体化・環境設定ファイル除外）、ビルドの排他、スモーク検証の判定 | scripts/build-deployment.mjs | 1・2件目はWindowsのみ |
| `tests/server-operations.test.mjs`（208行） | 3 | IIS起動確認プローブのOrigin・Host、PowerShellテンプレート9個の構文解析、更新・起動・停止・巻き戻しと所有プロセスだけの停止（代替バックエンド `DirectBackend`） | deployment/operations（manage-server・files・server・windows）、customizations.ts（`validateWriteOrigin`） | 2・3件目はWindowsのみ。IIS・タスクスケジューラーは操作しない |

- 実行：`npm test` は `management` と `authentication` の2ファイル（11テスト）だけを実行する。`test:auth-http`・`test:deployment`・`test:server-operations` は別のscriptで、5ファイルを一括で実行するscriptはない（`package.json:9-14`）。型検査（`tsc`）のscriptも定義されていない。
- `tests/` が `import` する `app/` 配下は `app/lib` の7ファイルだけで、画面（`page.tsx`・`components/`）をimportするテストはない。
- DBを使う3テスト（`management`#6・`authentication`#5・`auth-http`）は、接続先を切り替える仕組みを持たず、`getDatabasePool()` を引数なしで呼ぶ。後始末は、前2者が `ROLLBACK`、`auth-http` が `DELETE`＋`COMMIT` である。
- 実行結果（合否・最終実行日）はソースから判断できない（Q-10）。

### 4.6 取込ツール（CustomizeListIntegrator）

本節の根拠は、`IT/` 配下のファイル名と行で示す（`CustomizeListIntegrator/` 配下のファイルはファイル名のみ、`Shared/` 配下は `ToolSettings.vb`・`UserSecretProtector.vb`、同名の `Program.vb` は `Settings/Program.vb`・`Tests/Program.vb` と区別する）。型は、`Module`・`Class` 合わせて下表の単位で、`Interface`・`Enum`・`Delegate` はない。

| モジュール | 責務（実装から読み取れる事実） | 主な定義（行） | 利用箇所 |
| --- | --- | --- | --- |
| `Program.vb`（`Module Program`） | Integratorのエントリポイント。設定の読込 → Redmine識別ID一覧の取得 → 表記ゆれリストの設定 → 統合版の出力。引数（0個または2個）と先頭の `--pause`、終了コード | `Main`(10-67)、`ENABLE_SHEET_LIMIT`(7)・`SHEET_LIMIT`(8) | ランチャー `02_統合版を作成.exe` が `app\CustomizeListIntegrator.exe --pause …` を起動（`build/Launcher.cs:14-20`） |
| `Common.vb`（`Public Module Common`） | 出力列（19）・見出し検出語（17）・見出し別名（6キー）の定数 | `OUTPUT_COLUMNS`(3-23)・`SEARCH_COLUMNS`(25-43)・`COLUMN_ALIAS`(45-87) | ExcelImporter（`SEARCH_COLUMNS`・`COLUMN_ALIAS`）、ExcelExporter（`OUTPUT_COLUMNS`） |
| `CustomizeRecord.vb` | 明細1行の型（19項目。文字列16、`指図日`・`基本設計作成日`・`出荷日` はObject） | `CustomizeRecord`(3-23) | ExcelImporter（生成）、ExcelExporter（出力）、RecordOutputFilter |
| `ImportRowFilter.vb` | 取込行・値の有無の判定 | `HasValue`(3-5)・`ShouldImport`(7-15) | ExcelImporter（`ExcelImporter.vb:341,345`）、Tests |
| `RecordOutputFilter.vb` | 空明細と重複の判定（区分＋17値のキーを実行内で保持） | `HasOutputValues`(7-9)・`TryAdd`(11-15)・`BusinessValues`(17-25) | ExcelImporter（ファイル単位。`:34,71`）、ExcelExporter（出力時。`:30,67`）、Tests |
| `Logger.vb` | ログ出力（ファイル追記＋コンソール）。コンソールの QuickEdit を解除 | `Shared Sub New`(26-41)・`Write`(43-72) | Program・ExcelImporter・ExcelExporter・ImportSkipReport・UserIdentifierMap（呼出し41箇所。第8.3節） |
| `ImportSkipReport.vb` | 入力フォルダー直下のExcelを列挙し、取り込まなかったファイルとその理由をCSVに出力する | `New`(13-19)・`Files`(21-25)・`MarkSkipped`(27-30)・`MarkImported`(32-34)・`Write`(36-50)・`EscapeCsv`(52-58) | ExcelExporter（生成・`Write`）、ExcelImporter（`MarkSkipped`・`MarkImported`） |
| `ExcelImporter.vb` | Excel COMで入力ブックを読み、明細（`CustomizeRecord`）を抽出する：ファイルの対象判定、法人・区分の判定、シートの選別、見出し行の検出、列の対応付け、行の抽出 | `ImportFolder`(8-22)・`ImportFolderStreaming`(24-97)・`ImportFile`(99-286)・`ImportSheet`(288-396)・`FindHeaderRow`(667-719)・`IsTargetFile`(817-825)・`GetFiscalYear`(839-868)・`GetCorporationInfo`(870-905) ほか | ExcelExporter（`ImportFolderStreaming`、`ExcelExporter.vb:65`）、Tests（`--excel-import`） |
| `ExcelExporter.vb` | Excel COMで、国立・私学の統合版ブックを作成・保存する。空明細・重複の再判定と区分への振分けも行う | `ExportByUniversity`(7-16)・`ExportBatches`(18-128)・`AppendRecords`(130-182)・`Export`(184-190)・`SetTextFormats`(192-208)・`SetDateFormat`(210-232) | Program（`ExportByUniversity`、`Program.vb:43-47`）、Tests（`--excel-output`）、BenchmarkSuite1（`Export`） |
| `UserIdentifierMap.vb`（`Public Module`） | Redmine Wikiの取得・解析・キャッシュ、ファイル名から法人（識別子・正式名・区分）の判定、表記ゆれリストの検証 | `RefreshFromRedmine`(30-39,41-111)・`Resolve`(250-268)・`ResolveCorporation`(308-330)・`GetUniversityGroup`(332-341)・`ConfigureFileOverrides`(274-282)・`HasFileOverride`(270-272)・`EnsureLoaded`(343-345)・`AddIdentifiersFromWiki`(151-196)・`CleanCell`(198-216)・`Normalize`(347-354) | Program（取得・表記ゆれリスト設定）、ExcelImporter（`ResolveCorporation`・`HasFileOverride`）、ExcelExporter（`EnsureLoaded`・`GetUniversityGroup`）、Tests |
| `Shared/ToolSettings.vb`（名前空間 `CustomizeListIntegrator.Configuration`） | 設定データ（`ToolSettings`・`FileIdentifierOverride`）、区分定数（`UniversityGroups`）、設定の読込・保存・検証・引数による上書き・APIキー取得（`SettingsStore`） | `ToolSettings`(8)・`FileIdentifierOverride`(18)・`UniversityGroups`(29)・`SettingsStore`(45)：`Load`(59-67)・`Save`(69-80)・`Validate`(82-105)・`ForExecution`(112-128)・`GetApiKey`(130-135)・`ValidateFileIdentifierOverrides`(137-166)・`EncryptApiKey`(168-172) | Program、Settings（SettingsForm・FileOverridesForm）、UserIdentifierMap、ExcelImporter・ExcelExporter（`UniversityGroups`）、Tests |
| `Shared/UserSecretProtector.vb` | Windows DPAPIによる文字列の暗号化・復号（ユーザー単位） | `Protect`(32-43)・`Unprotect`(45-59)・`Transform`(61-89) | ToolSettings（`EncryptApiKey`・`GetApiKey`）、Program（`Program.vb:32` の例外処理）、Tests |
| `Settings/Program.vb`（`Module Program`） | 設定ツールのエントリポイント（STA・高DPI・ビジュアルスタイル → `SettingsForm`） | `Main`(5-11) | ランチャー `01_設定.exe` |
| `Settings/SettingsForm.vb` | 設定画面：入力・出力・基準名・APIキーの入力と保存、表記ゆれリスト編集の起動、手順書を開く、未保存の確認 | `New`(23-116)・`SaveSettings`(196-225)・`EditFileOverrides`(227-233)・`OpenGuide`(235-243)・`ConfirmClosing`(245-249) | `Settings/Program.vb` |
| `Settings/FileOverridesForm.vb` | 表記ゆれリストの編集画面（グリッド、ファイル追加、検証） | `New`(15-59)・`ApplyItems`(61-81)・`Items` | SettingsForm |
| `Tests/Program.vb`（`Module Program`） | 自作テストランナーと模擬Wiki（`WikiHandler`）。引数で `--wiki-snapshot`・`--excel-output`・`--excel-import` を実行 | `Main`(15-38)・`RunTests`・`Test*` 群 | 開発者の手動実行（README記載：`dotnet run --project …Tests…`） |
| `Tests/ExcelImportFixture.vb` | OpenXMLを直接組み立てるxlsxフィクスチャの生成（Excel COM不要） | `Create`(11-91) | Tests/Program.vb |
| `build/Launcher.cs` ほか | 配布用ランチャー（C#。`app\` 配下のexeを `Process.Start` で起動）と、その生成（`New-DistributionLaunchers.ps1`）・検証（`Test-DistributionLaunchers.ps1`、`tests/LauncherProbe.cs`）・アイコン生成（`Generate-AppIcons.ps1`）。後ろ2つは手動実行 | `Launcher.Main`(10-41)・`Quote`(43-59) | `Directory.Build.targets`（`New-DistributionLaunchers.ps1`） |
| `Directory.Build.targets` | Releaseビルドの後に、配布セットを自動生成するMSBuildターゲット：`Publish`（自己完結・win-x64）×2 → ステージへコピー → ランチャー生成 → `dist\Release\CustomizeListIntegrator\` へコピー。`GenerateDistribution=false` で省略可 | `CreateDistribution`(2-34) | MSBuild（Releaseビルド） |
| `BenchmarkSuite1/*` | BenchmarkDotNetによるExcel読み書きの測定（C#）。`ExcelInteropBenchmark.vb` は csproj から参照されない（Q-23） | `Program.cs:7-10` | 通常運用では使わない（README記載） |

取込ツール（実行時）の呼び出し関係：

```mermaid
flowchart LR
  LNC["02_統合版を作成.exe<br/>（Launcher.cs）"] --> PG["Program.vb（Main）"]
  PG --> TS["ToolSettings.vb（SettingsStore）"]
  TS --> USP["UserSecretProtector.vb（DPAPI）"]
  PG --> UIM["UserIdentifierMap.vb"]
  PG --> EE["ExcelExporter.vb"]
  EE --> EI["ExcelImporter.vb"]
  EE --> ISR["ImportSkipReport.vb"]
  EE --> ROF["RecordOutputFilter.vb"]
  EE --> UIM
  EE --> CM["Common.vb"]
  EI --> UIM
  EI --> IRF["ImportRowFilter.vb"]
  EI --> ROF
  EI --> ISR
  EI --> CM
  UIM --> TS
  EI --> TS
  PG --> LG["Logger.vb"]
  EE --> LG
  EI --> LG
  ISR --> LG
  UIM --> LG
  SNC["01_設定.exe<br/>（Launcher.cs）"] --> SPG["Settings/Program.vb"]
  SPG --> SF["SettingsForm.vb"]
  SF --> FOF["FileOverridesForm.vb"]
  SF --> TS
  FOF --> TS
```

### 4.7 初回DB登録スクリプト（プロジェクト外）

初回DB登録（2026-12-01）に使われたPythonスクリプト3本と、その入出力ファイルである。**プロジェクトの資材ではなく**、開発PC上のAIアシスタントの作業領域（`REG/`）にだけ存在する。DB登録の手順は未定であり（system-overview.md 4.4.1節）、これらは初回専用の実装の参考として記載する。Pythonの `class` 定義はなく、関数だけで構成される（第5.3節）。根拠は `REG/<ファイル名>:行` で示す。

| モジュール | 責務（実装から読み取れる事実） | 主な定義（行） | 利用箇所 |
| --- | --- | --- | --- |
| `inspect_customization_excel.py`（417行） | 統合版xlsx（国立・私学）を、標準ライブラリ（`zipfile`・`xml.etree`）でOOXMLとして直接読み、DBの現況（法人ヘッダ・列の最大長・ボディ件数）と突き合わせた分析結果を、JSONと問題一覧CSVに出力する。DBは読取り専用で接続する。19項目の定義（`FIELDS`）と、値の判定関数（日付・工数・空行・見出し行の混入）を持つ | `FIELDS`(21-27)・`DATE_FIELDS`(28)・`DASHES`(29)・`read_workbook`(56-141)・`parse_date`(166-185)・`parse_effort`(188-207)・`placeholder`(215-219)・`embedded_header`(222-226)・`inspect_workbook`(255-354)・`main`(357-413) | 単体で実行（CLI）。`import_customization_excel.py`が `import inspect_customization_excel as source` で定数・読込み・判定関数を使い、`export_import_report.py` が `NS`・`read_text` を使う |
| `import_customization_excel.py`（484行） | 登録の計画（ドライラン）と登録（`--apply`）。分析結果で確認済みのxlsxを再読込みして計画を作り、DBのスキーマ・状態を確認したうえで、法人ヘッダの修正・追加とボディの登録を1つのトランザクションで行い、検証と結果記録を出力する | `connect`(44-58)・`prepare_sources`(67-152)・`schema_snapshot`(154-211)・`normalize`(213-244)・`plan_headers`(246-271)・`verify`(273-303)・`write_reports`(305-368)・`run`(370-478) | 単体で実行（CLI。`--apply` なしはドライラン） |
| `export_import_report.py`（233行） | 登録の実行記録（`excel_import_receipt.json`）と3つのCSVから、4シートのxlsx（登録結果・未登録行・完全同一行統合・開発工数保留）を標準ライブラリだけで組み立てて出力し、出力後に再読込みして検証する | `load_csv`(32-45)・`column_name`(48-53)・`xml_text`(56-66)・`worksheet`(69-95)・`main`(98-229) | 単体で実行（引数なし） |

- 依存：外部パッケージは `psycopg`（v3）と `python-dotenv`（`inspect`・`import` のみ）。それ以外は標準ライブラリ。`backend/requirements.txt` にはどちらも固定版で含まれる（`psycopg` 3.3.8・`python-dotenv` 1.2.4。`backend/requirements.txt:13,18`）。`openpyxl`・`pandas` は使わない。
- 固定値：DB接続の設定ファイル `C:\CustomizeManager\backend\.env`（`REG/import_customization_excel.py:45`、`REG/inspect_customization_excel.py:364`）、出力先 `C:\CustomizeManager\output\customization_import_result_20261201.xlsx`（`REG/export_import_report.py:13`）、作業ファイルの置き場＝スクリプト自身のフォルダー（`FILES = Path(__file__).parent`）。
- 作業ファイル（スクリプトと同じフォルダー）：

| ファイル | 内容 | 作成元 | 読取り |
| --- | --- | --- | --- |
| `excel_import_analysis.json`（58,859B） | 統合版xlsx 2本の分析（パス・SHA-256・見出し・行数・重複・列長超過・日付や工数の変換不能・不足ヘッダ・法人名の相違）と、既存ボディ件数 | `inspect` | `import`（`prepare_sources`：統合版の場所とSHA-256の照合） |
| `excel_import_issues.csv`（998,117B、4,997行） | 問題行の一覧（重複・見出し行の混入・必須欠落・年度不正・列長超過・日付や工数の変換不能・項番の書式） | `inspect` | 読み込むコードはない |
| `excel_import_plan.json`（2,743B） | 登録計画（件数の内訳・追加するヘッダ・識別子の変更・KMC法人名・保留件数・取込元のパスとSHA-256） | `import`（ドライラン・`--apply`） | 読み込むコードはない |
| `headers_before_excel_import.json`（179,413B）・`schema_before_excel_import.json`（31,759B） | 登録前の法人ヘッダ全行、登録前のスキーマ（列・制約・インデックス・トリガー） | `import --apply` | 読み込むコードはない |
| `excel_import_receipt.json`（2,957B） | 実行記録（計画と同じ内訳、`committed`・`verified_persistent`、コミット時刻、ヘッダ件数の前後、`body_id` の最小・最大） | `import --apply`（2回書込み） | `export_import_report.py` |
| `unregistered_rows.csv`（747,211B）・`merged_identical_rows.csv`（121,366B）・`development_effort_pending.csv`（864,237B） | 未登録（保留）行、完全同一行の統合、開発工数の保留。UTF-8（BOMあり） | `import` | `export_import_report.py` |

（ファイルサイズ・行数は2026-12-03時点の実測）

### 4.8 モジュール依存関係

Webアプリ（`import` 関係）：

```mermaid
flowchart LR
  subgraph UI["画面（ブラウザーで動作）"]
    PAGE["page.tsx"]
    COMP["components/*.tsx（8）"]
    CAPI["lib/client-api.ts"]
  end
  subgraph API["Route Handlers（app/api/**/route.ts・12）"]
    RT["route.ts"]
  end
  subgraph SRV["サーバー専用（*.server.ts）"]
    APIS["api.server.ts"]
    AUTH["auth.server.ts"]
    DBS["customizations-db.server.ts"]
    STDB["staff-db.server.ts"]
    PWD["password.server.ts"]
  end
  subgraph SHARED["共有（サーバー・ブラウザー両方が使用）"]
    CUS["customizations.ts"]
    STF["staff.ts"]
    TRN["transport.ts"]
  end
  PAGE --> COMP
  PAGE --> CAPI
  COMP --> CAPI
  PAGE --> CUS
  PAGE --> STF
  COMP --> CUS
  COMP --> STF
  RT --> APIS
  RT --> AUTH
  RT --> DBS
  RT --> STDB
  RT --> CUS
  RT --> STF
  APIS --> AUTH
  APIS --> DBS
  APIS --> CUS
  APIS --> STF
  APIS --> TRN
  AUTH --> DBS
  AUTH --> STDB
  AUTH --> PWD
  AUTH --> CUS
  AUTH --> STF
  STDB --> DBS
  STDB --> PWD
  STDB --> CUS
  STDB --> STF
  DBS --> CUS
  DBS --> STF
  STF --> CUS
```

- `lib/api.server.ts` は `lib/auth.server.ts` を参照するが、逆方向の参照はない。`lib/auth.server.ts` は `lib/staff-db.server.ts` を参照するが、逆方向の参照はない。
- `lib/password.server.ts` は、Node.jsの `node:crypto` だけをimportする。
- `lib/transport.ts` は、画面側からはimportされない（`api.server.ts` とテストだけ）。

配布・サーバー操作スクリプト：

```mermaid
flowchart LR
  BCMD["Build-Deployment.cmd"] --> BD["scripts/build-deployment.mjs"]
  VSC[".vscode/tasks.json"] --> BD
  BD --> FILES["operations/files.mjs"]
  UCMD["Update-App.cmd<br/>Start-App.cmd<br/>Stop-App.cmd"] --> MS["operations/manage-server.mjs"]
  MS --> FILES
  MS --> SRV["operations/server.mjs"]
  MS --> WIN["operations/windows.mjs"]
  SRV --> FILES
  SRV --> WIN
  TASK["タスク CustomizeManager_App"] --> RS["operations/run-server.mjs"]
  RS --> SRV
  SRV -->|"spawn"| NEXT["app/server.js（Next.js standalone）"]
```

- `scripts/build-deployment.mjs` は `windows.mjs` をimportせず、PowerShellのパスを自身で再定義する（`build-deployment.mjs:19`）。
- `scripts/manage-admin.mts` は `app/lib` の `customizations-db.server.ts`・`staff-db.server.ts`・`staff.ts` を直接importする（`manage-admin.mts:3-5`）。`register-server-only.mjs` を `node --import` で先に読み込むことで、`server-only` のimportを解決する。

---

## 5. クラス構成

### 5.1 TypeScript・JavaScript

クラス定義は次の6件だけである（`frontend/app`・`scripts`・`deployment`・`tests` を検索）。Reactのコンポーネントはすべて関数で、クラスコンポーネントはない。

| クラス名 | 定義 | 継承 | 責務 | 主要メソッド・プロパティ | 利用箇所 |
| --- | --- | --- | --- | --- | --- |
| `InputError` | `app/lib/customizations.ts:229` | `Error` | 入力・業務上のエラーを、HTTP状態コード付きで表す | `constructor(message: string, status = 400)`、`readonly status: number`、`name = "InputError"` | 送出：`customizations.ts`・`staff.ts`・`customizations-db.server.ts`・`auth.server.ts`・`staff-db.server.ts`・`api.server.ts` の各関数。捕捉：`apiFailure`（`api.server.ts:19`） |
| `AuthError` | `app/lib/staff.ts:53` | `InputError` | 認証・認可のエラーを、エラーコード付きで表す | `constructor(message, code, status)`、`readonly code: "UNAUTHENTICATED" \| "FORBIDDEN" \| "PASSWORD_CHANGE_REQUIRED"`、`name = "AuthError"` | 送出：`requireRole`（`staff.ts:66`）、`requireSession`・`loginWithPassword`・`attemptPasswordChange`・`changeOwnPassword`（`auth.server.ts`）。応答に `code` を含める（`api.server.ts:19-21`） |
| `DatabaseConfigurationError` | `app/lib/customizations-db.server.ts:18` | `Error` | DB接続設定が揃っていないことを表す。メッセージは固定「サーバーのDB接続設定を利用できません。管理者に確認してください。」 | `constructor()`、`name = "DatabaseConfigurationError"` | 送出：`getDatabasePool`（25行）。`apiFailure` が503で応答（`api.server.ts:26-29`） |
| `ApiError` | `app/lib/client-api.ts:28` | `Error` | ブラウザー側で、APIの非2xx応答を表す | `constructor(message, status, code)`、`readonly status: number`、`readonly code: string \| null` | 送出：`requestJson`（`client-api.ts:17`）。画面コードは `status`・`code` を参照しない |
| `WindowsBackend` | `deployment/operations/server.mjs:194-225` | なし | Windows操作（タスクスケジューラー・IIS・公開URLの確認）の窓口 | `task(home, settings)`(195)・`configureTask`(196)・`startTask`(200)・`stopTask`(204)・`removeTask`(207)・`configureIis(home, settings, xml)`(210)・`verifyPublic(settings)`(214) | `manage-server.mjs:147`（`new WindowsBackend()`）、tests/server-operations.test.mjs |
| `DirectBackend` | `tests/server-operations.test.mjs:48-81` | なし | テスト用の代替バックエンド。IIS・タスクスケジューラーを操作せず、`WindowsBackend` と同名のメソッドを持つ | `task`・`configureTask`・`configureIis`・`removeTask`・`verifyPublic`・`startTask`（`node app/operations/run-server.mjs --home <home>` を起動：68行）・`stopTask` | テスト内だけ |

### 5.2 取込ツール（VB.NET）

`Interface`・`Enum`・`Delegate` はなく、`Structure` は `UserSecretProtector.DataBlob`（Private）だけである。コード中のコメントは、`.vb` 全ファイルで行コメント・行末コメントともにない。

| クラス名 | 種別・定義 | 責務（実装から読み取れる事実） | 主要メソッド・プロパティ |
| --- | --- | --- | --- |
| `Program` | `Module`（`Program.vb:5`） | Integratorのエントリポイント | `Sub Main(args)`(10-67) |
| `Common` | `Public Module`（`Common.vb:1`） | 出力列・見出し検出語・見出し別名の定数 | `OUTPUT_COLUMNS`(3-23)・`SEARCH_COLUMNS`(25-43)・`COLUMN_ALIAS`(45-87) |
| `CustomizeRecord` | `Public Class`（`CustomizeRecord.vb:1`） | 明細1行の保持。文字列16項目（既定 `""`）と、日付3項目（`指図日`・`基本設計作成日`・`出荷日`。`Object`） | `Public Property` 19個（3-23） |
| `ImportRowFilter` | `Friend NotInheritable Class`（`ImportRowFilter.vb:1`） | 取込行・値の有無の判定 | `Shared HasValue(value)`(3-5)：`Nothing`・空白のみは偽（0・False・日付は値あり）、`Shared ShouldImport(values, row, itemColumn)`(7-15)：項番セルに値があり、右側のいずれかに値があれば真 |
| `RecordOutputFilter` | `Friend NotInheritable Class`（`RecordOutputFilter.vb:3`） | 空明細・重複の判定。既出キーを `HashSet(Of String)`（Ordinal）で保持（実行内のみ） | `Shared HasOutputValues(record)`(7-9)、`TryAdd(record, group)`(11-15)：項番なし・出力値なしは偽、区分＋17値のJSONをキーに重複は偽、`BusinessValues`(17-25) |
| `Logger` | `Public Class`（`Logger.vb:4`） | ログのファイル追記とコンソール出力。静的コンストラクターでコンソールのQuickEditを解除（kernel32のP/Invoke 3つ） | `Shared Sub New`(26-41)、`Public Shared Sub Write(message)`(43-72) |
| `ImportSkipReport` | `Public Class`（`ImportSkipReport.vb:5`） | 取込スキップレポート（CSV）の集計と出力 | `New(inputFolder)`(13-19)、`Files`(21-25)、`MarkSkipped(filePath, reason)`(27-30)、`MarkImported(fileName)`(32-34)、`Write(outputFile)`(36-50)、`EscapeCsv`(52-58) |
| `ExcelImporter` | `Public Class`（`ExcelImporter.vb:6`。メンバーはすべて `Shared`） | Excel COMによる入力ブックの読込み | `ImportFolder(folderPath, maxSheetCount)`(8-22)、`ImportFolderStreaming(…, batchCompleted, report)`(24-97)、`ImportFile`(99-286)、`ImportSheet`(288-396)、`FindHeaderRow`(667-719)、`CreateColumnMap`(513-558)、`BuildFunctionContent`(468-511)、`IsTargetFile`(817-825)、`GetFiscalYear`(839-868)、`GetCorporationInfo`(870-905) ほか |
| `ExcelExporter` | `Public Class`（`ExcelExporter.vb:5`。メンバーはすべて `Shared`） | Excel COMによる統合版ブックの作成・保存 | `ExportByUniversity(inputFolder, outputFile, maxSheetCount)`(7-16)、`ExportBatches`(18-128)、`AppendRecords`(130-182)、`Export(records, outputFile)`(184-190)、`SetTextFormats`(192-208)、`SetDateFormat`(210-232) |
| `UserIdentifierMap` | `Public Module`（`UserIdentifierMap.vb:10`）。入れ子 `IdentifierMatches`（Private Class、12-15：区分→ID集合、`区分\|ID`→正式名） | Redmine Wikiの取得・解析・キャッシュ・法人照合・区分判定 | `RefreshFromRedmine(apiKey)`(30-39)・`Friend RefreshFromRedmine(client, cacheFile)`(41-111)、`Resolve(name, fallback, sourceFile)`(250-268)、`ResolveCorporation(sourceFile, fallback, ByRef id, ByRef name)`(308-330)、`GetUniversityGroup(name, sourceFile)`(332-341)、`ConfigureFileOverrides(items)`(274-282)、`HasFileOverride`(270-272)、`EnsureLoaded`(343-345) |
| `ToolSettings` | `Public Class`（`ToolSettings.vb:8`） | 設定データ | `Const DefaultInputFolder`、`Version`・`InputFolder`・`OutputFolder`・`OutputFileName`・`EncryptedApiKey`・`FileIdentifierOverrides`（10-15） |
| `FileIdentifierOverride` | `Public Class`（`ToolSettings.vb:18`） | 表記ゆれリスト1件（ファイル名→法人の指定） | `FileName`・`Identifier`・`UniversityGroup`・`UserName`、`Shared FileKey(value)`(24-26)：ファイル名のNFKC正規化・大文字化 |
| `UniversityGroups` | `Public NotInheritable Class`（`ToolSettings.vb:29`） | 区分の定数（国立・私学・区分未判定）と区分別の出力ファイル名 | `AllGroups()`(34-36)、`GetOutputFile(baseFile, group)`(38-42) |
| `SettingsStore` | `Public NotInheritable Class`（`ToolSettings.vb:45`） | 設定の読込・保存・検証、引数による上書き、APIキーの取得・暗号化 | `SettingsFilePath`(52-57)、`Load`(59-67)、`Save`(69-80)、`Validate`(82-105)、`GetOutputFile`(107-110)、`ForExecution`(112-128)、`GetApiKey`(130-135)、`ValidateFileIdentifierOverrides`(137-166)、`EncryptApiKey`(168-172) |
| `UserSecretProtector` | `Public NotInheritable Class`（`UserSecretProtector.vb:8`）。入れ子 `DataBlob`（Private Structure、10-14） | Windows DPAPIによる暗号化・復号 | `Protect(value)`(32-43)、`Unprotect(value)`(45-59)、`Transform`(61-89) |
| `Program` | `Module`（`Settings/Program.vb:3`） | 設定ツールのエントリポイント | `<STAThread> Sub Main()`(5-11) |
| `SettingsForm` | `Public Class`、`Inherits Form`（`Settings/SettingsForm.vb:7`） | 設定画面（コードだけで構築。Designer・resxはない） | `New`(23-116)、`SaveSettings`(196-225)、`EditFileOverrides`(227-233)、`OpenGuide`(235-243)、`ConfirmClosing`(245-249) |
| `FileOverridesForm` | `Public Class`、`Inherits Form`（`Settings/FileOverridesForm.vb:6`） | 表記ゆれリストの編集画面 | `New(items, inputFolder)`(15-59)、`ApplyItems`(61-81)、`Items` |
| `Program` | `Module`（`Tests/Program.vb:10`） | 自作テストランナー | `Main`(15-38)、`RunTests`、`Test*` 群、`Equal`・`Throws`・`Rejects` |
| `ExcelImportFixture` | `Friend NotInheritable Class`（`Tests/ExcelImportFixture.vb:5`） | xlsxフィクスチャの生成 | `Shared Sub Create(filePath)`(11-91) |
| `WikiHandler` | `Private Class`、`Inherits HttpMessageHandler`（`Tests/Program.vb:1021`） | 模擬Wiki応答（`{"wiki_page":{"text":…}}`）。失敗の注入（401・例外）と `Cache-Control` の記録 | `failFirst`・`failSecond`・`requestError`・`RequestedNoCache` |
| `Launcher` | `internal static class`（C#、`build/Launcher.cs:7`） | 配布用ランチャー（`app\` 配下のexeを起動） | `Main`(10-41)、`Quote`(43-59) |
| `LauncherProbe` | `internal static class`（C#、`build/tests/LauncherProbe.cs:5`） | ランチャー検証用プローブ（受け取った引数と作業ディレクトリーをファイルへ書く） | `Main`(7-13) |
| `Program`・`ExcelInteropBenchmark` | C# `internal class`（`BenchmarkSuite1/Program.cs:5`）、VB `Public Class`（`ExcelInteropBenchmark.vb:1`） | ベンチマーク。VB側は csproj から参照されない（Q-23） | `Main`(7-10)、`Setup`・`ImportAndExport` |

### 5.3 初回DB登録スクリプト（Python）

Pythonの `class` 定義はない（3ファイルで `class` 文を検索して該当なし）。処理は関数で構成され、データは辞書とタプルで受け渡す。根拠は `REG/<ファイル名>:行`（第4.7節）。

**`inspect_customization_excel.py`**

| 関数 | 責務 | 入力 → 出力 | 行 |
| --- | --- | --- | --- |
| `present` | 値が `None` でなく、空白のみでないかを判定 | 文字列 → bool | 37-38 |
| `read_text` | `<si>`・`<is>` の文字列（リッチテキストの断片を含む）を連結し、`_xHHHH_` のエスケープ（サロゲートを含む）を文字へ戻す | XML要素 → 文字列 | 41-53 |
| `read_workbook` | 統合版xlsxをZIP・XMLとして読む。ワークシートは1枚だけ・数式なし・列は19個以内・1行目の19列すべてに見出しがあること、のいずれかに反すれば `ValueError`。セルの種類は `s`・`inlineStr`・`n`・`str`・`d` だけを受け付け、数値は `Decimal` で正規化する。ファイルのSHA-256を計算する | パス・製品区分 → `book` | 56-141 |
| `source_ref` | 問題行の出所（製品区分・ファイル名・Excel行番号・先頭4項目・元ファイル名・元シート名）を作る | `row` → 辞書 | 144-153 |
| `serial_date` | Excelのシリアル値（1〜2958465。1900年方式は60未満に1を加算、`date1904` 方式にも対応）を日時へ換算。範囲外は `ValueError` | 文字列 → `datetime` | 156-163 |
| `parse_date` | 日付項目を分類する：`blank`・`dash`・`numeric`・`numeric_with_time`・`invalid_serial`・`text`（`yyyy[./-]m[./-]d` ＋任意の時刻）・`unparseable_text`・`invalid_calendar_date` | `row`・列番号 → (分類, ISO日付または `None`) | 166-185 |
| `parse_effort` | 開発工数を分類する：`blank`・`dash`・`numeric`・`nonnumeric`・`nonfinite`・`negative`・`overflow`（99999999.99超）・`excess_precision`（小数点以下2桁超）・`invalid_numeric` | 文字列 → (分類, 文字列または `None`) | 188-207 |
| `customization_key` | 重複判定のキー（製品区分・法人識別子・会計年度・項番。前後の空白を除く） | `row` → タプル | 210-212 |
| `placeholder` | 項目5〜17（プロジェクトコード〜出荷日）がすべて空の行（`allow_dashes` が真ならダッシュのみも空とみなす）を判定 | `row` → bool | 215-219 |
| `embedded_header` | 項目5〜17のうち、見出しと同じ文字列のセルが4個以上ある行（見出し行の混入）を判定 | `row`・見出し → bool | 222-226 |
| `duplicate_summary` | キーが重複する行の集計（グループ数・行数・余分な行数・内容が同一のグループ数・例） | 行の一覧 → (集計, グループ) | 229-252 |
| `inspect_workbook` | 1ブックの分析（空行・見出し行の混入・必須項目の欠落・年度の形式・列長超過・日付と工数の変換不能・項番の書式・重複・DBに存在しない法人ヘッダ・法人名の相違・項目別の最大長）を集計し、問題行を `issues` に追加する | `book`・DBの法人ヘッダ・列長の上限・`issues` → 集計 | 255-354 |
| `main` | CLI（`--national`・`--private`・`--output`。すべて必須）。DBへ読取り専用で接続して法人ヘッダ・列長の上限・ボディ件数を取得し、2つのブックを読み、見出しが一致することを確認して分析を出力 | 引数 → `excel_import_analysis.json`・`excel_import_issues.csv`・標準出力（JSON） | 357-413 |

**`import_customization_excel.py`**

| 関数 | 責務 | 行 |
| --- | --- | --- |
| `json_default`・`save_json` | 日付・`Decimal` を文字列にしてJSON（UTF-8・インデント2）をスクリプトのフォルダーへ保存 | 29-34、37-41 |
| `connect(read_only)` | `backend\.env` の `DB_*` 6キーを読み（欠けていれば `ValueError`）、接続先ホストとDB名が確認済みの値と一致することを検査して接続する（`connect_timeout=10`、行は辞書、`read_only` を設定） | 44-58 |
| `key_for(row)` | 重複判定のキー（製品区分・法人識別子・会計年度・項番）。`row` の `values` 形式と、登録値（`payload`）の両方に対応 | 61-65 |
| `prepare_sources` | 分析結果（`excel_import_analysis.json`）に記録した統合版を再読込みし、SHA-256が一致すること・2つのブックの見出しが同じこと・1つの法人識別子に法人名が1つであることを確認。空行・見出し行を除き、内容が同一の行をまとめ（`group`）、**項番が日付書式**の行と**同じキーで内容が異なる**行を保留、それ以外を登録対象（`accepted`）に振り分ける。件数の突合せ（元行数＝空行＋見出し行＋一意行＋同一の余分な行）を検査 | 67-152 |
| `schema_snapshot` | 対象2表の列・制約・インデックス・トリガーを取得。ユーザートリガーがない・`body_id` が `GENERATED ALWAYS`・一意制約 `uq_wg_houzin_cust_body_customize` の定義が想定どおり・NULL可の列に既定値がない・ボディのNOT NULL列（必須5項目と `body_id` を除く）が承認済みの既定値（流用 `'0'`・使用有無 `'1'`・削除フラグ `0`・登録日時 `CURRENT_TIMESTAMP`）を持つ、ことを検査 | 154-211 |
| `normalize` | 1グループを登録値（`payload`）へ変換する。空白のみはNULL、日付3項目は日付型（変換できなければNULLにして備考へ「取込保留 - 項目名: 元の値」）、開発工数は**常にNULL**（変換できない値は備考へ記録）、列長を超える値はNULLにして備考へ（必須項目の列長超過は `ValueError`）。必須5項目の存在・会計年度が数字4桁・NUL文字がないことを検査 | 213-244 |
| `plan_headers` | 法人ヘッダの修正計画を作る：法人識別子の変更2件（製品区分1の `KU,QU`→`QU`、製品区分2の `AM_SHI`→`AM`。DB現況との一致を検査）、製品区分1の法人 `KMC` の法人名の更新、不足ヘッダの追加（**10件であること**を検査） | 246-271 |
| `verify` | DB定義が登録前と同じこと、法人ヘッダ全行が計画どおりであること（無関係な列が変わっていないこと）、ボディの件数とキーが計画と一致すること、ボディの全列が登録値または既定値と一致することを検査し、キー→`body_id` を返す | 273-303 |
| `write_reports` | 未登録行（保留理由・項番の日付値・項番の修正候補）、完全同一行の統合、開発工数の保留の3つのCSV（UTF-8 BOMあり）を出力 | 305-368 |
| `run(apply)` | 全体の制御（第6.1.4項） | 370-478 |

**`export_import_report.py`**

| 関数 | 責務 | 行 |
| --- | --- | --- |
| `load_csv` | CSVを読み、列数が揃っていること・「planned」（未コミット）が残っていないことを検査して、見出しを日本語に置換し、`registered` を「登録済」に置換 | 32-45 |
| `column_name`・`xml_text` | 列番号→列記号、セル文字列のXMLエスケープ（制御文字は `_xHHHH_`、32,767文字超は `ValueError`） | 48-53、56-66 |
| `worksheet` | シートのXMLを組み立てる（全セルを文字列として書き、先頭行は枠固定・太字、2枚目以降はオートフィルタ） | 69-95 |
| `main` | 実行記録が `committed` かつ `verified_persistent` であること、件数が実行記録と一致することを検査し、4シート（登録結果・未登録行・完全同一行統合・開発工数保留）のxlsxをZIPとして生成（`"x"` モード＝既存ファイルがあれば失敗）。生成後にZIPの整合・XML構文・行数・列数・数式なし・文字列のまま、を再読込みで検査 | 98-229 |

**主なデータ構造**

| 構造 | 作成箇所 | 主なキー |
| --- | --- | --- |
| `book` | `read_workbook` | `path`・`sha256`・`headers`（19）・`dimension`・`rows` |
| `row` | `read_workbook` | `product_kbn`・`workbook`・`merged_sheet`・`excel_row`・`values`（19）・`types`・`number_formats`・`date1904` |
| `group` | `prepare_sources` | `members`（内容が同一の行）・`reason`（`None`・`item_number_date`・`different_content_same_key`）・`different_fields`・`payload`（`normalize` が設定） |
| `plan` | `prepare_sources` の戻り値 | `books`・`groups`・`accepted`・`held`・`summary`・`corporations`・`analysis` |
| `payload` | `normalize` | 登録列19個：`product_kbn`・`houzin_id` 〜 `shipment_date`（17項目）・`remarks` |
| `schema` | `schema_snapshot` | `columns`・`constraints`・`indexes`・`triggers` |
| `receipt` | `run` | 計画の内訳＋`committed`・`verified_persistent`・`transaction_time`・`header_count_before`・`header_count_after`・`body_id_min`・`body_id_max` |

関数の呼び出し関係：

```mermaid
flowchart LR
  subgraph INS["inspect_customization_excel.py"]
    I_MAIN["main"] --> I_RW["read_workbook"]
    I_MAIN --> I_IW["inspect_workbook"]
    I_IW --> I_PD["parse_date / parse_effort / placeholder / embedded_header / duplicate_summary"]
  end
  subgraph IMP["import_customization_excel.py"]
    M_RUN["run"] --> M_PS["prepare_sources"]
    M_RUN --> M_CN["connect"]
    M_RUN --> M_SS["schema_snapshot"]
    M_RUN --> M_PH["plan_headers"]
    M_RUN --> M_NM["normalize"]
    M_RUN --> M_VF["verify"]
    M_RUN --> M_WR["write_reports"]
    M_VF --> M_SS
  end
  subgraph EXP["export_import_report.py"]
    E_MAIN["main"] --> E_LC["load_csv"]
    E_MAIN --> E_WS["worksheet / xml_text"]
  end
  M_PS --> I_RW
  M_PS --> I_PD
  M_NM --> I_PD
  M_WR --> I_PD
  E_MAIN --> I_TX["read_text / NS"]
```

### 5.4 主要な型（TypeScript）

| 型 | 定義 | 内容 |
| --- | --- | --- |
| `ProductCode`・`FieldValues` | `customizations.ts:1-2` | `"1" \| "2"`（製品区分）、`Record<string, string \| null>` |
| `FieldDefinition` | `customizations.ts:4` | `label`・`editable?`・`kind?`（`text`・`multiline`・`year`・`decimal`・`date`・`datetime`）・`maxLength?`・`master?`（区分種別コード）・`required?`・`hint?` |
| `MasterRow` | `customizations.ts:106` | `kbn_type_code`・`kbn_type_name`・`kbn_code`・`kbn_name`・`disp_order`・`del_flg`・`version`（`xmin`）・`updated_at` |
| `CorporationOption`・`SearchRow` | `customizations.ts:117,157` | 法人の選択肢（`product_kbn`・`houzin_id`・`houzin_name`・`houzin_type_kbn`）、検索結果の1行（法人＋`body_id`・`fiscal_year`・`customize_no`・`project_code`・`gyoumu`・`function_content`・`program_name`・`function_type`・`status`） |
| `Metadata` | `customizations.ts:124` | `masters`・`corporations`・`importedChoices`（`function_type`・`status`）・`headerCount`・`bodyCount`・`latestRegistration` |
| `SearchFilter`・`SearchConditions`・`SearchResult` | `customizations.ts:133,134,169` | 追加条件（`field`・`value`）、検索条件（`product`・`corporationProduct`・`identifier`・`corporationName`・`corporationType`・`filters`）、検索結果（`rows`・`total`・`page`・`pageSize`） |
| `RecordKey`・`RecordDetail`・`RecordPatch` | `customizations.ts:176,177,183` | 法人・明細の特定（`product`・`identifier`・`bodyId`）、詳細（＋`header`・`body`・`headerVersion`・`bodyVersion`）、更新要求（＋版と変更項目） |
| `HistoryRow` | `customizations.ts:190` | `history_id`・`entity_type`（`head`・`body`・`master`）・`field_label`・`old_value`・`new_value`・`changed_at`・`changed_by`・`changed_by_name` |
| `MasterInput` | `customizations.ts:201` | `typeCode`・`code`・`name`・`displayOrder`・`state`（`"0"`・`"1"`）・`version` |
| `StaffRole`・`SessionUser`・`StaffRow`・`StaffInput` | `staff.ts:3,10,19,37` | 権限3種、ログイン中の担当者（`tanto_code`・`logon_id`・`tanto_name`・`role`・`password_change_required`・`session_expires_at?`）、担当者の行（`SessionUser`＋連絡先・有効期間・`version`・停止情報など）、担当者の入力 |
| `LoginAttempt` | `auth.server.ts:24` | ログイン試行の結果（成功：`user`・`token`・`expires`、失敗：`ok: false`） |
| `Page` | `page.tsx:20` | 画面の種別8値：`home`・`editSearch`・`inquiry`・`searchResults`・`detail`・`editDetail`・`history`・`master` |

### 5.5 クラス関係図

```mermaid
classDiagram
  class Error
  class InputError {
    +status number
  }
  class AuthError {
    +code string
  }
  class DatabaseConfigurationError
  class ApiError {
    +status number
    +code string
  }
  class WindowsBackend {
    +task(home, settings)
    +configureTask(home, settings)
    +startTask(home, settings)
    +stopTask(home, settings)
    +removeTask(home, settings)
    +configureIis(home, settings, xml)
    +verifyPublic(settings)
  }
  class DirectBackend
  Error <|-- InputError
  InputError <|-- AuthError
  Error <|-- DatabaseConfigurationError
  Error <|-- ApiError
  DirectBackend ..> WindowsBackend : テスト用の代替（継承なし）
```

取込ツール（VB.NET）の主要な型：

```mermaid
classDiagram
  class Form
  class HttpMessageHandler
  class SettingsForm
  class FileOverridesForm
  class WikiHandler
  class ToolSettings {
    +Version
    +InputFolder
    +OutputFolder
    +OutputFileName
    +EncryptedApiKey
    +FileIdentifierOverrides
  }
  class FileIdentifierOverride {
    +FileName
    +Identifier
    +UniversityGroup
    +UserName
  }
  class UniversityGroups
  class SettingsStore {
    +Load()
    +Save(settings)
    +Validate(settings)
    +ForExecution(settings, args)
    +GetApiKey(settings)
  }
  class UserSecretProtector {
    +Protect(value)
    +Unprotect(value)
  }
  class CustomizeRecord
  class RecordOutputFilter {
    +TryAdd(record, group)
  }
  class ImportSkipReport {
    +MarkSkipped(filePath, reason)
    +MarkImported(fileName)
    +Write(outputFile)
  }
  class ExcelImporter
  class ExcelExporter
  class Logger
  Form <|-- SettingsForm
  Form <|-- FileOverridesForm
  HttpMessageHandler <|-- WikiHandler
  ToolSettings o-- FileIdentifierOverride
  SettingsStore ..> ToolSettings
  SettingsStore ..> UserSecretProtector
  ExcelImporter ..> CustomizeRecord
  ExcelExporter ..> CustomizeRecord
  ExcelExporter ..> ExcelImporter
  ExcelExporter ..> ImportSkipReport
  ExcelImporter ..> RecordOutputFilter
  ExcelExporter ..> RecordOutputFilter
```

---

## 6. データフロー

### 6.1 Excel取込からDB登録まで

この流れは、①設定（`01_設定.exe`）→ ②統合版の作成（`02_統合版を作成.exe`）→ ③統合版Excelの内容をDBへ登録、の3段である。①②は取込ツール（VB.NET）の機能で、③のDB登録は、プロジェクト内にプログラムがなく手順も未定である（system-overview.md 4.4.1節）。取込ツールのソースにDB接続のコードはない（`Npgsql`・`SqlClient`・`ConnectionString`・`System.Data`・SQL文を検索して該当なし）。

```mermaid
flowchart TD
  subgraph SET["① 設定（01_設定.exe → CustomizeListIntegrator.Settings.exe）"]
    S1["入力フォルダー・出力フォルダー・基準名・APIキー・表記ゆれリストを入力"] --> S2["%LOCALAPPDATA%\CustomizeListIntegrator\settings.json<br/>（APIキーはDPAPIで暗号化）"]
  end
  subgraph RUN["② 統合版の作成（02_統合版を作成.exe → CustomizeListIntegrator.exe）"]
    R1["設定の読込・引数の確認"] --> R2["Redmine Wiki 2ページを取得（HTTP GET）<br/>成功時 cache\user-identifiers.json を更新"]
    R2 --> R3["入力フォルダー直下のExcelを列挙（ImportSkipReport）"]
    R3 --> R4["ファイルごと：対象判定 → 法人・区分の判定 → 一時コピー → Excel COMで読込"]
    R4 --> R5["シートごと：除外語・年度の判定 → 見出し行の検出 → 列の対応付け → 明細行の抽出"]
    R5 --> R6["空明細・重複の除外 → 国立／私学へ振分け"]
    R6 --> R7["統合版 *_国立.xlsx・*_私学.xlsx を保存（Excel COM）"]
    R6 --> R8["取込スキップレポート *_取込スキップレポート.csv"]
  end
  S2 --> R1
  WIKI["Redmine Wiki（ncnu・ncsc のユーザ識別ID一覧）"] --> R2
  IN["入力フォルダー（法人別のカスタマイズ一覧.xls／.xlsx）"] --> R3
  R7 -.-> REG["③ DB登録（手順は未定。プロジェクト内にプログラムなし）"]
  REG -.-> DB[("PostgreSQL")]
```

#### 6.1.1 設定（設定ツール）

| # | 処理 | 根拠 |
| --- | --- | --- |
| 1 | `Main`：STA・高DPI・ビジュアルスタイルを設定し、`SettingsForm` を起動 | `Settings/Program.vb:5-11` |
| 2 | `SettingsStore.Load()` で保存済み設定を表示する。読込みに失敗した場合は既定値で表示し、警告のMessageBoxを出す（保存すると設定ファイルを置き換える） | `Settings/SettingsForm.vb:94-100` |
| 3 | 利用者が、入力フォルダー・出力フォルダー・出力基準名（既定 `カスタマイズ一覧_統合版.xlsx`）・RedmineのAPIキー・表記ゆれリスト（`FileOverridesForm`）を編集する。表記ゆれリストの検証はソース内の構文検証だけで、Wikiへの存在確認はしない（Integrator実行時に行う） | `Settings/SettingsForm.vb:101-115,227-233`、`ToolSettings.vb:137-166` |
| 4 | 保存：画面値をTrimして `SettingsStore.Validate`。入力フォルダーが存在しなければ確認ダイアログ（No で中止）。APIキーは `EncryptApiKey`（DPAPI）で暗号化して保存、削除指定なら空にする。出力フォルダーを作成し、`SettingsStore.Save` | `Settings/SettingsForm.vb:196-225`、`ToolSettings.vb:69-80,168-172` |
| 5 | 保存形式：`%LOCALAPPDATA%\CustomizeListIntegrator\settings.json`（UTF-8・BOMなし・インデント付き・camelCase）。一時ファイルへ書いて `File.Move(…, True)` で置換する | `ToolSettings.vb:46-57,69-80` |

設定ツールはRedmineへ接続せず、Excelも使用しない（`Settings/` 配下にHTTP・Excel呼出しはない）。

#### 6.1.2 統合版の作成（Integrator）

| # | 処理 | 入力 | 出力・副作用 | 失敗時の挙動 | 根拠 |
| --- | --- | --- | --- | --- | --- |
| 1 | ランチャーが `app\CustomizeListIntegrator.exe --pause <引数>` を起動する。`app\` に本体がなければMessageBox | — | — | MessageBox・終了コード1 | `build/Launcher.cs:14-40` |
| 2 | `Main`：`--pause` の判定 → `SettingsStore.Load` → `ForExecution`（引数0個＝保存設定、2個＝入力フォルダーと出力ファイル。1個・3個以上は `ArgumentException`）→ `GetOutputFile` → 出力フォルダー作成 → ログ5行 | `settings.json`、引数 | — | 例外はMainの `Catch`（第9.5節）へ | `Program.vb:12-27`、`ToolSettings.vb:59-128` |
| 3 | APIキーの取得：保存キー（DPAPIで復号）、なければ環境変数 `CUSTOMIZE_LIST_REDMINE_API_KEY` | 設定 | — | 復号の `CryptographicException` は警告ログのうえ環境変数で継続 | `Program.vb:29-35`、`ToolSettings.vb:130-135` |
| 4 | `RefreshFromRedmine`：`http://172.16.41.66/redmine/projects/{ncnu,ncsc}/wiki/ユーザ識別ID一覧.json` をGET（ヘッダー `X-Redmine-API-Key`、タイムアウト30秒）。本文を表として解析して辞書を作る（Wikiの実際の応答形式は要確認：Q-25） | APIキー | 辞書（メモリ）。2ページとも成功したときだけ `cache\user-identifiers.json` を更新 | 失敗時は、同一プロセスの前回結果 → 保存ファイルの順に使用。どちらもなければ `InvalidOperationException`。2ページ目で失敗すると1ページ目の結果も破棄 | `Program.vb:36`、`UserIdentifierMap.vb:30-111` |
| 5 | `ConfigureFileOverrides`：表記ゆれリストを検証して設定（IDが指定区分のWiki一覧に存在すること等） | 表記ゆれリスト | `fileOverrides` | `ArgumentException`・`InvalidDataException` | `Program.vb:37`、`UserIdentifierMap.vb:274-306` |
| 6 | `ExportByUniversity`：`ImportSkipReport` を作成（入力フォルダー直下のExcel系7拡張子を理由「未処理」で登録）し、`ExportBatches` を呼ぶ。`EnsureLoaded` → Excel（出力用）起動 → 国立・私学のブックを作成（シート名＝区分、1行目に19列の見出し） | 入力フォルダー | Excel インスタンス#1 | 入力フォルダーがなければ `Directory.GetFiles` が例外 | `ExcelExporter.vb:7-63`、`ImportSkipReport.vb:13-19` |
| 7 | `ImportFolderStreaming`：ファイルをパス昇順に処理する。拡張子が `.xls`・`.xlsx` 以外、ファイル名規則に不一致かつ表記ゆれリスト未登録は、理由を付けてスキップ | `report.Files` | スキップ理由 | ファイル単位で `Catch` して継続 | `ExcelImporter.vb:24-97` |
| 8 | `ImportFile`：ファイル名から法人（識別子・正式名・区分）を判定し、**区分未判定ならExcelを開かずにスキップ**。入力ブックを `%TEMP%\<GUID><拡張子>` へコピーし、Excel（入力用）をファイルごとに起動して読取り専用で開く | ファイル | 一時コピー、Excel インスタンス#2 | Open失敗は理由を記録して次へ。それ以外の例外は、取得済みの明細を保持して終了 | `ExcelImporter.vb:99-286,870-905` |
| 9 | シートごと：除外語・年度の判定 → フィルターの解除（一時コピー上） → データ範囲の取得 → 見出し行の検出 → 列の対応付け → 項番列を4096行単位で読む → 項番に値があり右側にも値がある行を1行ずつ取得して `CustomizeRecord` を作る（出力13項目のいずれかに値があるものだけ） | シート | 明細（ファイル単位） | 見出し行・項番列が見つからないシートはスキップ | `ExcelImporter.vb:179-396` |
| 10 | ファイル単位の重複除去（`importedRecords.TryAdd`）。全件重複・0件ならスキップ理由を記録。1件以上あれば出力側のコールバック（`batchCompleted`）を呼び、`MarkImported` | 明細 | — | `batchCompleted`（Excel書込み）の例外もファイル単位で捕捉して次へ | `ExcelImporter.vb:70-93` |
| 11 | 出力側：`outputRecords.TryAdd` で区分付きの再判定 → 区分で振り分け（区分未判定は出力しない）→ `AppendRecords`（2次元配列を `Range.Value` で一括書込み）→ `MarkImported` | 明細 | ブックへの追記 | COM例外は10と同じ | `ExcelExporter.vb:66-85,130-182` |
| 12 | 保存：区分ごとに `SaveAs`（0件でも見出しのみで保存）→ `ImportSkipReport.Write`（CSV）→ Finallyで入れ子のTry/FinallyによりCOMを解放 | — | `<基準名>_国立.xlsx`・`_私学.xlsx`・`<基準名>_取込スキップレポート.csv` | `SaveAs`・`Write` の例外は後始末の後にMainの `Catch` へ | `ExcelExporter.vb:87-126`、`ImportSkipReport.vb:36-50` |
| 13 | 終了：ログ「Excel出力完了」。失敗時はログ2行・終了コード1。`--pause` かつ標準入力が未リダイレクトならキー待ち | — | 終了コード0／1 | — | `Program.vb:49-65` |

#### 6.1.3 入力Excelから統合版への変換規則

| 項目 | 規則 | 根拠 |
| --- | --- | --- |
| 取込対象ファイル | 入力フォルダー**直下のみ**（サブフォルダーは対象外）。拡張子 `.xls`・`.xlsx`。ファイル名が `^\d+.*カスタマイズ一覧\.xls(x)?$`（大文字小文字無視）に一致、または表記ゆれリストに登録済み。入力フォルダーの既定は `\\172.16.41.172\sv2\public_html\kokuritu\distfiles\FTP\ForSE\after\91 センタ\V2カスタマイズ` | `ExcelImporter.vb:40-55,817-825`、`ToolSettings.vb:8-9` |
| 法人名の抽出 | ファイル名（拡張子なし）から、先頭の数字と区切り（`^\d+[_\-－]?`）、`【…】`、`カスタマイズ一覧`、前後の `_`・`-`・`－` を除く | `ExcelImporter.vb:870-905` |
| 法人の判定 | ①表記ゆれリスト（キー＝ファイル名のNFKC・大文字化）→ ②Wikiの名称（正式名・備考の別名）との完全一致（名称の正規化：NFKC、空白・法人種別・中点の除去、末尾の「短大→短期大学」「大→大学」、大文字化）→ 未一致は「区分未判定」。前方一致はしない。未一致時は「ユーザー識別ID要確認」をログに出し、識別子の代わりにファイル名先頭の数字を使う | `UserIdentifierMap.vb:250-268,308-330,347-354` |
| 国立・私学の判定 | Wikiの取得元（`ncnu`→国立、`ncsc`→私学）だけで判定する。両方のWikiに存在する名称・未登録の名称は「区分未判定」。IDの値や法人種別の文字列からは推測しない | `UserIdentifierMap.vb:125-127,332-341` |
| シートの選別 | シート名に `質問表`・`進捗`・`参考`・`変更履歴`・`BK`・`bk` を含むものは除外。年度は、シート名の最初の `20\d{2}`、なければ `R(\d+)`（`2018＋数字`）。判定できなければ除外。非表示シートは除外しない。フィルターで非表示の行も取り込む（一時コピー上で解除） | `ExcelImporter.vb:179-217,827-868` |
| 見出し行 | 1〜1,000行×1〜100列を読み、`SEARCH_COLUMNS`（17語）に一致するセルが3個以上ある最初の行 | `ExcelImporter.vb:301-303,667-719` |
| 列の対応付け | 見出し文字列（CR・LFを除去しTrim）→最初の列番号。別名：`項番`→`カスタマイズ一覧項番`、`担当`→`FSE担当`、`詳細設計担当`→`開発担当`、`プロジェクトコード（OBPM）`→`プロジェクトコード`。次の4項目は、上段の親見出しと子見出しの組合せを優先する：`FSE担当`＝親（`基本設計`・`見積`・`指図`）×子（`担当`を含む）、`基本設計作成日`＝親（`基本設計`）×子（`実績`と`終了`の両方を含む）、`開発担当`＝親（`詳細設計`・`実装`・`単体テスト`）×子（`担当`を含む）、`出荷日`＝親（`出荷`）×子（`実績`を含む） | `Common.vb:45-87`、`ExcelImporter.vb:324-327,513-653,721-749` |
| 行の抽出 | 項番に値があり、項番より右のセルのいずれかに値がある行。0・False・日付は値あり、空白のみ・空文字は空。項番列は4096行単位で読み、候補行は1行ずつ取得する | `ImportRowFilter.vb:3-15`、`ExcelImporter.vb:336-345` |
| 値の正規化 | 文字列は `Trim` のみ（全半角・大小の正規化なし）。日付3項目は、数値なら `FromOADate`、それ以外は `DateTime.TryParse`、失敗時はTrimした文字列。項番は文字列のまま。`機能内容` は、機能と内容が同じならその値、異なれば改行（`vbCrLf`）で結合 | `ExcelImporter.vb:496-509,751-815` |
| 除外・重複 | 項番が空、または出力13項目（`プロジェクトコード`〜`出荷日`）がすべて空の行は出力しない。重複判定は、区分＋17値（`法人識別子`〜`出荷日`。`元ファイル名`・`元シート名`を除く）の一致。ファイル単位と出力時の2段で行う | `RecordOutputFilter.vb:7-25`、`ExcelImporter.vb:34,70-76`、`ExcelExporter.vb:30,66-72` |
| 出力 | `<出力フォルダー>\<基準名>_国立.xlsx`・`_私学.xlsx`。1シート（シート名＝区分）、19列（`法人識別子`〜`元シート名`）。列A・Dは文字列書式、列F・M・Qは `yyyy/m/d`。罫線・列幅・フォント・枠固定などの設定はない。0件でも見出しだけで保存し、既存ファイルは `SaveAs` で上書きする（退避・バックアップの処理はない）。既定シートの有無や、書式未指定の列への文字列の自動変換は要確認（Q-21） | `Common.vb:3-23`、`ExcelExporter.vb:41-62,87-91,192-232`、`ToolSettings.vb:38-42` |
| スキップレポート | `<基準名>_取込スキップレポート.csv`。UTF-8（BOM付き）、見出し `ファイル名,ファイルパス,スキップ理由`。入力フォルダー直下のExcel系7拡張子のうち、取込済み（ファイル名で判定）でないものを1行ずつ。値は常に `"` で囲み、先頭が `=`・`+`・`@`・`-`・タブの値には `'` を付ける。0件でもヘッダーのみ出力 | `ImportSkipReport.vb:7-58` |

#### 6.1.4 統合版Excelの内容をDBへ登録するまで

**DB登録の手順は未定である**（system-overview.md 4.4.1節）。プロジェクト内に統合版をDBへ登録するプログラムはなく、取込ツールはDBへ接続しない。Webアプリがボディ・ヘッダへ書き込むのは、画面からの個別の更新（第6.3節）だけである。

2026-12-01の初回登録は、開発作業の中で作成した初回専用のPythonスクリプト3本（第4.7節・第5.3節）で行われた。次は、その実装が行う処理で、**正式な手順ではない**（実施結果の件数は system-overview.md 4.4.2節）。コマンドの引数は `argparse` の定義による。実行に使った環境（Q-29）、利用者の確認の記録と実行の順序（Q-33）、スクリプトの保管場所・版管理（Q-34）は要確認である。

```mermaid
flowchart TD
  X["統合版 *_国立.xlsx／*_私学.xlsx<br/>（取込ツールの出力）"] --> A
  A["① inspect_customization_excel.py<br/>統合版を読込み、DBの現況と突合して分析<br/>excel_import_analysis.json／excel_import_issues.csv"] --> C{"利用者の確認<br/>（コードにはなく、確認後に<br/>xlsxが変わっていないことをSHA-256で検査）"}
  C --> B1["② import_customization_excel.py（ドライラン）<br/>計画の作成。DBは読取り専用接続<br/>excel_import_plan.json／未登録行などのCSV"]
  B1 --> B2["③ import_customization_excel.py --apply<br/>1トランザクションで法人ヘッダの修正・追加と<br/>ボディの登録、同じ接続内で検証"]
  B2 --> V["④ 別の読取り専用接続で再検証<br/>excel_import_receipt.json（verified_persistent）・CSVの更新"]
  V --> R["⑤ export_import_report.py<br/>output\customization_import_result_20261201.xlsx"]
  DB[("PostgreSQL<br/>wg_houzin_cust_head・wg_houzin_cust_body")]
  A -.->|"読取り"| DB
  B1 -.->|"読取り"| DB
  B2 -->|"書込み"| DB
  V -.->|"読取り"| DB
```

| # | 処理 | 主な関数 | 出力・副作用 | 根拠（`REG/`） |
| --- | --- | --- | --- | --- |
| ① | `--national <国立xlsx> --private <私学xlsx> --output <出力先>`（すべて必須）。DB接続設定（`backend\.env`）を読み、読取り専用でDBへ接続して、法人ヘッダ（製品区分・法人識別子・法人名）、ボディの文字列列の最大長、ボディの件数を取得する。2つの統合版を読み（国立＝製品区分 `1`、私学＝製品区分 `2`）、見出しが同一であることを確認して、分析を出力する | `main`・`read_workbook`・`inspect_workbook` | `excel_import_analysis.json`（UTF-8）、`excel_import_issues.csv`（UTF-8 BOMあり）、標準出力にJSON | `inspect_customization_excel.py:357-413` |
| ②-1 | `--apply` なし（ドライラン）。分析で記録した統合版を再読込みしてSHA-256を照合し、行を空行・見出し行・完全同一行・保留・登録対象に分ける | `prepare_sources` | （メモリ上の計画） | `import_customization_excel.py:371,67-152` |
| ②-2 | 読取り専用でDBへ接続（`connection.read_only`）。DB定義の検査（`schema_snapshot`）、ボディが空であることの確認、法人ヘッダの現況取得と修正計画（`plan_headers`）、列長の上限の取得、登録値の作成（`normalize`） | `connect`・`schema_snapshot`・`plan_headers`・`normalize` | `excel_import_plan.json`、3つのCSV（結果欄が `planned`）、標準出力にJSON（`mode: dry_run`）。**DBは変更しない** | 同:372,380-417 |
| ③-1 | `--apply`。②-2の前に、`SET LOCAL lock_timeout = '5s'`・`SET LOCAL statement_timeout = '120s'`、法人ヘッダとボディを `LOCK TABLE … IN SHARE ROW EXCLUSIVE MODE`。その後に②-2と同じ検査を行い、**ボディが1行でもあれば `ValueError`（再実行・上書きを拒否）** | `run` | — | 同:373-388 |
| ③-2 | 登録前の法人ヘッダ全行とスキーマをJSONへ保存。トランザクションの時刻（`CURRENT_TIMESTAMP`）を取得 | `save_json` | `headers_before_excel_import.json`、`schema_before_excel_import.json` | 同:418-420 |
| ③-3 | 法人ヘッダを更新・追加：法人識別子の変更2件（`houzin_id`、`upd_date` を更新）、製品区分1の `KMC` の法人名の更新（`houzin_name`、`upd_date`）、不足ヘッダ10件の `INSERT`（`product_kbn`・`houzin_id`・`houzin_name` のみ）。各文の件数が想定どおり（1件）であることを検査 | `run` | `wg_houzin_cust_head` の更新・追加 | 同:423-453 |
| ③-4 | ボディを `COPY wg_houzin_cust_body (19列) FROM STDIN` で登録する（1行＝1グループ） | `run` | `wg_houzin_cust_body` の追加 | 同:454-459 |
| ③-5 | 同じ接続・同じトランザクションの中で検証（`verify`）。DB定義が登録前と同じこと、ヘッダが計画どおりであること、ボディの件数・キー・全列が登録値または既定値と一致すること | `verify` | `body_id` の一覧 | 同:460,273-303 |
| ④ | `with` ブロックを終えた後、実行記録（`committed: true`、`verified_persistent: false`）を保存し、**新しい読取り専用接続**で `verify` を再実行して `body_id` が一致することを確認、`verified_persistent: true` で実行記録を更新する。続けて3つのCSV（登録済の結果）を出力し、実行記録を標準出力へ出す | `run`・`write_reports` | `excel_import_receipt.json`、`unregistered_rows.csv`・`merged_identical_rows.csv`・`development_effort_pending.csv` | 同:461-477 |
| ⑤ | 実行記録とCSVから、4シートの結果xlsxを出力（第5.3節の `export_import_report.py`） | `main` | `output\customization_import_result_20261201.xlsx` | `export_import_report.py:98-229` |

**統合版の項目とDBの列の対応**（`INSERT_COLUMNS`＝`product_kbn`＋`FIELDS` の先頭17項目＋`remarks`。`import_customization_excel.py:21`、`inspect_customization_excel.py:21-27`）

| 統合版の列 | `FIELDS` | DBの列（`wg_houzin_cust_body`） | 変換 |
| --- | --- | --- | --- |
| （ブック） | — | `product_kbn` | 国立のブック＝`1`、私学のブック＝`2` |
| A 法人識別子 | `houzin_id` | `houzin_id` | そのまま。DBのヘッダにない法人は、ヘッダへも追加（上記③-3） |
| B 法人名 | `houzin_name` | `houzin_name` | そのまま。ヘッダへの追加時はヘッダの `houzin_name` にも使う |
| C 会計年度 | `fiscal_year` | `fiscal_year` | 数字4桁でなければ `ValueError` |
| D カスタマイズ一覧項番 | `customize_no` | `customize_no` | そのまま（項番セルが日付書式のものは登録せず保留） |
| E プロジェクトコード | `project_code` | `project_code` | そのまま |
| F 指図日 | `instruction_date` | `instruction_date` | 日付型へ変換（Excelのシリアル値または `yyyy[./-]m[./-]d` の文字列）。空白・ダッシュはNULL。変換できなければNULLにして `remarks` へ記録 |
| G 業務 | `gyoumu` | `gyoumu` | そのまま |
| H 機能内容 | `function_content` | `function_content` | そのまま |
| I プログラム | `program_name` | `program_name` | そのまま |
| J 機能種別 | `function_type` | `function_type` | そのまま |
| K ステータス | `status` | `status` | そのまま |
| L FSE担当 | `fse_person` | `fse_person` | そのまま |
| M 基本設計作成日 | `basic_design_date` | `basic_design_date` | Fと同じ（日付型） |
| N 基本設計書格納先 | `basic_design_path` | `basic_design_path` | そのまま |
| O 開発工数 | `development_man_days` | `development_man_days` | **常にNULLで登録**。数値でない値は `remarks` へ記録。元の値がある行は `development_effort_pending.csv` へ出力 |
| P 開発担当 | `development_person` | `development_person` | そのまま |
| Q 出荷日 | `shipment_date` | `shipment_date` | Fと同じ（日付型） |
| R 元ファイル名・S 元シート名 | `source_file`・`source_sheet` | （登録しない） | 分析・CSVの出所の表示にだけ使う |
| — | — | `remarks` | 変換できなかった値・列長を超えた値を「取込保留 - 項目名: 元の値」として連結（空行で区切る）。なければNULL |

- 共通の変換：空白のみの値はNULL。列長（`information_schema` の文字数の上限）を超える値は、NULLにして `remarks` へ記録する（必須5項目の超過は `ValueError`）。文字列はTrimしない（`normalize`、`import_customization_excel.py:213-244`）。
- `INSERT_COLUMNS` にない列は、DBの既定値（`body_id`：IDENTITY、`diversion_kbn`：`'0'`、`use_kbn`：`'1'`、`del_flg`：`0`、`ins_date`：`CURRENT_TIMESTAMP`）またはNULL（FSE項目・`ins_user`・`upd_date` など）になる。`verify` は、これらの列まで期待値と照合する（`import_customization_excel.py:273-303`）。

**行の判定規則**（`prepare_sources`、`import_customization_excel.py:80-145`）

| 判定 | 規則 | 結果 | 行 |
| --- | --- | --- | --- |
| 空行 | 項目5〜17（プロジェクトコード〜出荷日）がすべて空（空白のみを含む）。ダッシュは空とみなさない | 除外（`excluded_empty`） | 83-85 |
| 見出し行の混入 | 項目5〜17のうち、見出しと同じ文字列のセルが4個以上 | 除外（`excluded_header`） | 86-88 |
| 完全同一行 | 製品区分と項目1〜17がすべて同一 | 1件に統合（余分な行は `identical_extra_rows`） | 89-95 |
| 項番の日付化 | 項番セルの数値書式が `0`（標準）・`49`（文字列）以外。同一内容の行で書式が混在していれば `ValueError` | 保留（`item_number_date`） | 99-110 |
| 内容相違の重複 | 製品区分・法人識別子・会計年度・項番が同じで、内容が異なるグループが2つ以上（相違する項目名を記録） | 該当するすべてのグループを保留（`different_content_same_key`） | 111-120 |
| 登録対象 | 上記のいずれにも当たらないグループ | ボディへ登録 | 121-136 |
| 突合せ | 元の行数 ＝ 空行 ＋ 見出し行 ＋ 一意の行 ＋ 同一の余分な行 | 不一致は `ValueError` | 137-145 |

- 保留した行は、DBへ登録されない。`unregistered_rows.csv` に保留理由・Excelの行番号・項番の日付値・項番の修正候補（未反映）とともに出力される（`write_reports`、同:305-368）。
- 取込ツール（第6.1.3項）の重複除外とは別の実装である。取込ツールは区分付きの17値が同一の行を出力しない。登録スクリプトは、読み込んだ統合版の中に残る完全同一行を1件にまとめ、キーが同じで内容が異なる行を保留する。両者の結果を揃える仕組みはソースにない。

#### 6.1.5 Excel COMの利用方式と実装上の特記事項（取込ツール）

根拠は、第4.6節の凡例に従う。

| 項目 | 内容 | 根拠 |
| --- | --- | --- |
| API | Excel COM Interop（型は埋め込み）。OpenXML・EPPlusなどの別ライブラリはIntegratorにない。`.xls`・`.xlsx` は区別せず同じ経路で読む（形式別の分岐なし） | `ExcelImporter.vb:1`、`ExcelExporter.vb:1`、`CustomizeListIntegrator.vbproj:24` |
| 入力ブックを開く | `Workbooks.Open(Filename:=<一時コピー>, UpdateLinks:=0, ReadOnly:=True, IgnoreReadOnlyRecommended:=True, Notify:=False, AddToMru:=False, CorruptLoad:=xlNormalLoad)`。ファイルごとに `Excel.Application` を起動して終了する | `ExcelImporter.vb:136,149-158,261-282` |
| データ範囲 | `Cells.Find(What:="*", LookIn:=xlFormulas, …, SearchDirection:=xlPrevious)` で最終行・最終列を求める。見つからなければ読まない | `ExcelImporter.vb:398-414,429-433` |
| 見出し行の探索 | 1〜`Min(最終行, 1000)`行 × 1〜`Min(最終列, 100)`列を `Range.Value2` で一括取得し、各セルのCR・LFを除去してTrimした文字列が `SEARCH_COLUMNS`（`項番`・`カスタマイズ一覧項番`・`プロジェクトコード`・`指図日`・`業務`・`機能`・`内容`・`プログラム`・`機能種別`・`ステータス`・`担当`・`FSE担当`・`基本設計作成日`・`基本設計書格納先`・`開発工数`・`開発担当`・`出荷日`）に含まれるセルが3個以上ある最初の行 | `ExcelImporter.vb:301-303,693-709`、`Common.vb:25-43` |
| 見出しの再読込 | `Max(1, 見出し行-1)`行〜見出し行 × 1〜最終列。上段の行を「親見出し」として使う（上段がなければ親子規則は使わない） | `ExcelImporter.vb:315-316,579-581,627-629` |
| 明細の読込み | `見出し行+1` から項番列の最終行までを、項番列だけ4,096行ずつ取得する。項番に値がある行だけ、1行 × 1〜最終列を1行ずつCOMで取得する（候補行1件につきCOM呼出し1回）。ログは1,000行ごと | `ExcelImporter.vb:336-345,388-390,416-427` |
| 出力ブック | `Workbooks.Add()` で区分ごとに新規ブックを作り、1シート目の名前を区分にする。見出し・データとも `Range.Value` に2次元配列を代入して書く。書込み前に列A・Dを `@`（文字列）、書込み後に列F・M・Qを `yyyy/m/d` にする | `ExcelExporter.vb:41-62,168-173,198-230` |
| 出力項目と取込元 | 法人識別子・法人名：ファイル名／会計年度：シート名／項番：見出し `カスタマイズ一覧項番`（別名 `項番`）／プロジェクトコード：別名3種／機能内容：`機能`＋`内容`／FSE担当・開発担当・基本設計作成日・出荷日：親子の見出し規則（第6.1.3項）、なければ別名・同名の見出し／そのほか：同名の見出し／元ファイル名・元シート名：ファイル名・シート名 | `ExcelImporter.vb:349-386` |

ドキュメント（README・操作手順HTML）に記載がない、または記載と異なる実装上の特記事項：

| # | 内容 | 根拠 | 関連 |
| --- | --- | --- | --- |
| 1 | 入力ブックの一時コピー（`%TEMP%\<GUID><拡張子>`）を削除する処理がない | `ExcelImporter.vb:123-134` | Q-20 |
| 2 | Excelの2インスタンスが同時に存在する。出力用は `ExportBatches` で起動したまま、取込の間に入力用がファイルごとに起動する | `ExcelExporter.vb:34,65`、`ExcelImporter.vb:136` | Q-19 |
| 3 | COM後始末の構造が入力側と出力側で異なる（入力側は入れ子の `Try/Finally` でない） | `ExcelImporter.vb:261-282`、`ExcelExporter.vb:95-126` | 第9.5.2項 |
| 4 | シート処理中に例外が起きたファイルは、残りのシートを読まず、取得済みの明細を保持して返す。明細が1件以上取り込まれたファイルは、スキップレポートに載らない | `ExcelImporter.vb:70-84,249-259`、`ImportSkipReport.vb:42-46` | 第9.5.1項 |
| 5 | `batchCompleted`（Excelへの書込み）の例外も、ファイル単位の「読込・取込失敗」として扱い、次のファイルへ進む | `ExcelImporter.vb:59-93` | 第9.5.1項 |
| 6 | `Logger` の書込み失敗は捕捉されない。`Main` の `Catch` 内のログ出力も保護されない | `Logger.vb:43-72`、`Program.vb:53-54` | 第8.3節 |
| 7 | 非表示シートの除外はない（`Visible` の判定なし） | `ExcelImporter.vb:179-195` | 第6.1.3項 |
| 8 | `PrintCommunication` を `False` にしたまま戻さない | `ExcelExporter.vb:37`、`ExcelImporter.vb:140` | 第9.5.2項 |
| 9 | 列数の上限が段階で異なる。見出しの探索は最大100列、見出しの再読込と行の読込みは最終列まで | `ExcelImporter.vb:303,316,344,672-677` | — |
| 10 | スキップレポートの「取込済み」の判定はファイル名のみ（パスは見ない） | `ImportSkipReport.vb:33,43` | 第9.5.5項 |
| 11 | 入力と出力が同じフォルダーのときの上書き防止の検証は、基準名だけが対象（`_国立`・`_私学` を付けた後の名前は対象外） | `ToolSettings.vb:99-104` | 第9.5.3項 |
| 12 | 設定ツールは、表記ゆれリストのIDを構文だけ検証する。Wikiの一覧との照合はIntegratorの実行時 | `ToolSettings.vb:137-166`、`UserIdentifierMap.vb:274-306` | 第6.1.1項 |
| 13 | 設定ファイルが壊れているときの挙動が異なる（Integratorは異常終了、設定ツールは既定値で起動して警告） | `ToolSettings.vb:59-67`、`Program.vb:51-56`、`Settings/SettingsForm.vb:94-100` | 第7.2.4項 |
| 14 | `UserIdentifierMap.Resolve` の引数 `sourceFile` は、本体で参照されない | `UserIdentifierMap.vb:250-268` | — |
| 15 | 年度判定の `R(\d+)` は、シート名（大文字化後）の任意の位置の「R＋数字」に一致する。`20\d{2}` が先に評価される | `ExcelImporter.vb:845,854` | 第6.1.3項 |
| 16 | `My Project/launchSettings.json:6` にAPIキーの値が文字列として書かれている（値は記載しない）。配布セットには含まれない | `launchSettings.json:6` | Q-27 |

### 6.2 検索から画面表示まで

#### 6.2.1 検索（`GET /api/corporations`）

```mermaid
sequenceDiagram
  actor U as 利用者
  participant UI as page.tsx・SearchPanel
  participant CA as client-api.ts
  participant RT as /api/corporations（GET）
  participant AU as api.server.ts・auth.server.ts
  participant DB as customizations-db.server.ts
  participant PG as PostgreSQL
  U->>UI: 検索条件を入力して「検索」
  UI->>CA: requestJson（GET /api/corporations?…）
  CA->>RT: fetch（cache: no-store、Cookie customize_session）
  RT->>AU: requireApiUser（admin・editor・viewer）
  AU->>PG: SELECT … FROM wg_auth_session JOIN m_tanto
  PG-->>AU: セッションと担当者
  RT->>RT: parseSearch（入力検証）
  RT->>DB: searchRecords(conditions, page, pageSize)
  DB->>PG: WITH matching AS MATERIALIZED …（バインド値）
  PG-->>DB: total と rows（jsonb）
  DB-->>RT: SearchResult
  RT-->>CA: 200 JSON（Cache-Control: no-store）
  CA-->>UI: data
  UI->>U: 検索結果の表を表示（50件ずつ）
```

| # | 層 | 処理 | 根拠 |
| --- | --- | --- | --- |
| 1 | 画面 | 編集対象検索は `canEdit`（admin・editor）が必要。前回のリクエストを `AbortController` で中断し、`searchBusy` を立て、画面を `searchResults` に切り替える | `page.tsx:160-177` |
| 2 | 画面 | URLを組み立てる：`product`・`corporationProduct`・`identifier`・`corporationType`・`filters`（追加条件のJSON。空値の行も含む全件）・`page`・`pageSize`（固定50）。`corporationName` は送らない | `page.tsx:167-171` |
| 3 | 画面 | `requestJson`：`fetch(url, { cache: "no-store", ...init })`。応答を先にJSONとして解析し、非2xxは `ApiError`。401は、ログイン・セッション確認のURL以外で `customize-session-invalid` イベントを発行する | `lib/client-api.ts:3-20` |
| 4 | API | `requireApiUser(request)` → `requireSession`：Cookie `customize_session` の形式（43文字のbase64url）を検査し、`wg_auth_session` と `m_tanto` を結合して、トークンのSHA-256・`auth_version` 一致・有効期限・担当者の有効（`del_flg = 0`・有効期間内）を確認する。失敗は401、初期パスワード未変更は403 | `lib/api.server.ts:69-72`、`lib/auth.server.ts:93-116` |
| 5 | API | `parseSearch`：`product`・`corporationProduct` は `1`・`2`、`identifier` は20文字以内で製品区分と組み合わせ必須、`filters` はJSON（30,000文字以内・20件以内）、各条件の `field` は `SEARCH_FIELDS`（59項目）のID、値は1000文字以内、年度は4桁、工数は小数2桁以内、日付は存在する日付、`page` は1〜6桁の整数、`pageSize` は10・25・50・100のいずれか。違反は `InputError`（400） | `lib/customizations.ts:327-373` |
| 6 | DB層 | `searchWhere`：`h.del_flg = 0 AND h.product_kbn IN ('1','2')` を基本に、製品区分・法人（製品区分＋識別子）・法人区分・追加条件を `AND` で連結し、値は `$n` のバインド変数にする。追加条件の列名は `SEARCH_FIELDS` から決まる（`h."<key>"`／`b."<key>"`）。区分・年度・日付・工数の項目は `列::text = $n`（完全一致）、その他は `STRPOS(LOWER(NORMALIZE(COALESCE(列::text, ''), NFKC)), $n) > 0`（部分一致。検索値は `normalizeSearch`＝NFKC正規化・前後の空白除去・小文字化） | `lib/customizations-db.server.ts:124-150`、`lib/customizations.ts:210-212` |
| 7 | DB層 | `searchRecords`：CTE `matching`（`MATERIALIZED`。ヘッダ `LEFT JOIN` 明細〔`del_flg = 0`〕）で条件に合う行を作り、`selected` で `ORDER BY product_kbn, houzin_id, fiscal_year DESC NULLS LAST, SUBSTRING(customize_no FROM '^[0-9]{1,9}')::integer NULLS LAST, customize_no, body_id::bigint` と `LIMIT`・`OFFSET`。結果は `total`（`matching` の件数）と `rows`（`jsonb_agg`）。トランザクションは使わずプールで実行する | `lib/customizations-db.server.ts:152-177` |
| 8 | API | `json(result)`：`Cache-Control: no-store` 付きで200を返す。例外は `apiFailure` | `lib/api.server.ts:13-15`、`app/api/corporations/route.ts:6-16` |
| 9 | 画面 | `setResults` し、`CorporationTable` が `rows` を表示する。明細のない法人も1行表示される（`LEFT JOIN` による）。ページ送りは `runSearch` の再実行 | `page.tsx:174,336-345`、`components/corporation-table.tsx` |

#### 6.2.2 詳細表示（`GET /api/corporations?detail=1`）

| # | 層 | 処理 | 根拠 |
| --- | --- | --- | --- |
| 1 | 画面 | 検索結果の行を選ぶと `openRecord`：`product`・`identifier`・（明細があれば）`bodyId` と `detail=1` で `requestJson` する。照会検索から開くと `detail`、編集対象検索から開くと `editDetail` に遷移する | `page.tsx:179-194` |
| 2 | API | 認可は `requireApiUser`（全権限）。`recordKey(Object.fromEntries(params))` が、識別子（20文字以内・空でない）と `bodyId`（1以上の整数・`bigint` 範囲内）を検証する | `app/api/corporations/route.ts:8-11`、`lib/customizations.ts:277-286` |
| 3 | DB層 | `getRecord`：`wg_houzin_cust_head`（`product_kbn`・`houzin_id`・`del_flg = 0`）に `LEFT JOIN` で `wg_houzin_cust_body`（`body_id`・`del_flg = 0`）を結合し、ヘッダ・明細の全列を `to_jsonb` → `jsonb_each_text` で文字列のJSONにする。更新確認用の版として、ヘッダ・明細それぞれの `xmin` を返す。該当なしは `InputError`（404） | `lib/customizations-db.server.ts:179-200` |
| 4 | 画面 | `record`・下書き（`draftHeader`・`draftBody`）を設定し、タブを `head` に戻して画面を切り替える。値の表示は `displayValue`（区分は名称、無効は「（無効）」、マスタ未登録は「（マスタ未登録）」、空は「－」） | `page.tsx:189-190`、`lib/customizations.ts:214-227` |

#### 6.2.3 更新履歴の表示（`GET /api/history`）

画面の「更新履歴」が `showHistory`（`page.tsx:218-230`）で `GET /api/history?product&identifier[&bodyId]` を呼ぶ。サーバーは `getHistory`（`customizations-db.server.ts:289-299`）で、まず `getRecord` により対象の存在を確認し（なければ404）、`wg_cust_change_history` を `m_tanto` と `LEFT JOIN` して、**ヘッダの履歴（`entity_type = 'head'`）と、指定した明細の履歴（`entity_type = 'body'` かつ `entity_id` が一致）**を `history_id DESC` で**20行**に制限して返す。

#### 6.2.4 初期データの取得（`GET /api/metadata`）

ログイン後（初期パスワード変更が不要な場合）に、画面が `GET /api/metadata` を呼ぶ（`page.tsx:105-112`）。`getMetadata`（`customizations-db.server.ts:93-122`）は、次の4つの問い合わせを `Promise.all` で並行して実行する。

| 問い合わせ | 内容 |
| --- | --- |
| 区分マスタ | `m_kbn` の全件（種別・コード・名称・表示順・状態・`xmin`・最終更新日時〔履歴の最大 `changed_at`〕）を種別・表示順・コード順に取得 |
| 法人の選択肢 | `wg_houzin_cust_head`（`del_flg = 0`・製品区分 `1`・`2`）の製品区分・識別子・法人名・法人区分 |
| 件数・最新登録日時 | 有効なヘッダ件数、有効な明細件数、明細の `ins_date` の最大値 |
| 取込値の一覧 | 有効な明細の `function_type`・`status` の重複なし一覧 |

### 6.3 更新からDB反映まで（`PATCH /api/corporations`）

```mermaid
sequenceDiagram
  actor U as 利用者（admin・editor）
  participant UI as page.tsx（編集詳細）
  participant RT as /api/corporations（PATCH）
  participant AU as api.server.ts
  participant DB as customizations-db.server.ts
  participant PG as PostgreSQL
  U->>UI: 編集可能な項目を変更して「保存」
  UI->>UI: changes() で変更項目だけを抽出
  UI->>RT: PATCH（product, identifier, bodyId, headerVersion, bodyVersion, header, body）
  RT->>AU: requireApiUser（admin・editor）
  RT->>AU: mutationInput（JSON・Origin・512KB）
  RT->>RT: parseRecordPatch（許可項目・形式・文字数）
  RT->>DB: inTransaction(operation)
  DB->>PG: BEGIN／SET LOCAL lock_timeout = '5s'
  DB->>PG: セッション再検証（FOR SHARE OF t）
  DB->>PG: ヘッダ・明細を SELECT … FOR UPDATE
  DB->>PG: getRecord（xmin を版として取得）
  DB->>DB: 版の比較（不一致は409）・差分抽出・区分値の有効性確認
  DB->>PG: UPDATE head／body（upd_date・upd_user）
  DB->>PG: INSERT wg_cust_change_history（変更項目ごとに1行）
  DB->>PG: COMMIT（例外時は ROLLBACK）
  DB-->>RT: record と changes
  RT-->>UI: 200 JSON
  UI->>U: 保存結果の通知
```

| # | 層 | 処理 | 根拠 |
| --- | --- | --- | --- |
| 1 | 画面 | 編集フォームは `noValidate`。保存時に `input:invalid, select:invalid, textarea:invalid` を探し、あれば該当タブへ移動して `reportValidity()` を呼び、保存しない（文言「入力形式を確認してください。」） | `page.tsx:364-374` |
| 2 | 画面 | `saveRecord`：`canEdit` を確認し、`changes(record.header, draftHeader, HEADER_FIELDS)` と `changes(record.body, draftBody, BODY_FIELDS)` で差分を作る。編集不可の項目は除外し、空白だけの値は `null`、`decimal` は数値で比較する。変更がなくても `PATCH` を送る | `page.tsx:39-48,196-216` |
| 3 | 画面 | 送信内容：`{ product, identifier, bodyId, headerVersion, bodyVersion, header, body }`（`Content-Type: application/json`） | `page.tsx:201-207` |
| 4 | API | 認可：トランザクションの外で `requireApiUser(request, ["admin","editor"])` | `app/api/corporations/route.ts:20` |
| 5 | API | `mutationInput`：`Content-Type` が `application/json` でなければ415、`validateWriteOrigin`（`Origin` が `Host` と一致しない、または `Sec-Fetch-Site: cross-site` は403）、`Content-Length` が512KB超は413、本文を逐次読み取りながら512KBを超えたら413、UTF-8として不正なら400、`JSON.parse` の失敗は400 | `lib/api.server.ts:33-63`、`lib/customizations.ts:238-250` |
| 6 | API | `parseRecordPatch`：許可キー（`product`・`identifier`・`bodyId`・`headerVersion`・`bodyVersion`・`header`・`body`）以外を拒否。`header`・`body` の各項目は、`editable: true` の項目だけを許可し、文字数（定義の `maxLength`、既定100）、NUL文字、必須、年度（4桁）、工数（0〜99999999.99・小数2桁）を検査して、工数は `toFixed(2)` に整形する。明細のない法人（`bodyId = null`）で `body` を指定すると拒否。版は1〜10桁の数字 | `lib/customizations.ts:294-325` |
| 7 | DB層 | `inTransaction`：プールから接続を取得し、`BEGIN`、`SET LOCAL lock_timeout = '5s'`、処理、`COMMIT`。例外時は `ROLLBACK` し、接続を解放する | `lib/customizations-db.server.ts:64-79` |
| 8 | API | トランザクション内で `requireApiUser(request, ["admin","editor"], client, true)`：セッションの再検証（担当者行を `FOR SHARE OF t`） | `app/api/corporations/route.ts:22-23`、`lib/auth.server.ts:93-105` |
| 9 | DB層 | `updateRecord`：`requireRole`（admin・editor）→ ヘッダ行を `SELECT … FOR UPDATE`（なければ404）→ 明細があれば明細行も `FOR UPDATE` → `getRecord` で現在値と版を取得 → `headerVersion`・`bodyVersion` が現在の `xmin` と異なれば `InputError`（409「ほかの操作で更新されています。…」） | `lib/customizations-db.server.ts:237-253` |
| 10 | DB層 | `changedValues`：現在値と異なる項目だけを残す（`decimal` は数値で比較）。`validateMasters`：区分を持つ項目は、`m_kbn` に有効（`del_flg = 0`）なコードが存在するか `FOR SHARE` で確認し、なければ409 | `lib/customizations-db.server.ts:216-235,254-257` |
| 11 | DB層 | ヘッダ・明細のうち変更があるものについて、`UPDATE public.wg_houzin_cust_<head\|body> SET "<列>" = $n, …, upd_date = LOCALTIMESTAMP, upd_user = <担当者コード> WHERE <キー> AND del_flg = 0`。更新件数が1でなければ409 | `lib/customizations-db.server.ts:258-278` |
| 12 | DB層 | 変更項目ごとに `INSERT INTO public.wg_cust_change_history (entity_type, entity_id, product_kbn, houzin_id, master_type_code, field_name, field_label, old_value, new_value, changed_by)`（ヘッダは `entity_id` に法人識別子、明細は `body_id`）。更新と履歴は同じトランザクション | `lib/customizations-db.server.ts:202-214,279-284` |
| 13 | DB層 | 最新の `getRecord` と変更件数 `changes`（ヘッダ＋明細の変更項目数）を返し、`COMMIT` | `lib/customizations-db.server.ts:286` |
| 14 | 画面 | 成功：`record` と下書きを更新し、法人区分が変わった場合は `metadata.corporations` も更新、通知「n項目をCus一覧DBに保存しました。更新履歴にも反映しました。」（n=0は「変更はありません。」）。失敗：下書きを保持し、`saveError` に文言＋「入力内容は保持しています。」を表示 | `page.tsx:209-216,386` |

- 差分がない更新（`changes = 0`）では、`UPDATE` も履歴の `INSERT` も実行しない（`customizations-db.server.ts:263` で、変更項目が0件のscopeは `continue`）。
- `PATCH` 以外の `POST`・`PUT`・`DELETE` は、固定メッセージの405で拒否する（`route.ts:29-31`）。取込項目（`editable` でない項目）は、画面からもAPIからも更新できない。

### 6.4 認証とセッション

| 操作 | 流れ | 根拠 |
| --- | --- | --- |
| セッション確認 | 画面の初回表示で `GET /api/auth/session` → `getSessionUser`。Cookieがない・形式が不正なトークンは、SQLを発行せず `user: null` を返す。有効なら担当者情報（`session_expires_at` を含む）を返す | `page.tsx:95-103`、`lib/auth.server.ts:93-105`、`lib/password.server.ts:36-38` |
| ログイン | `POST /api/auth/login`（`{ logonId, password }`）：`requireCredentialTransport`（本番でHTTPが許可されていないときHTTPSを要求）→ `parseLogin`（ログオンIDは小文字化・30文字以内・`[a-z0-9_.@-]`）→ `loginWithPassword` → `setSessionCookie` | `app/api/auth/login/route.ts`、`lib/staff.ts:118-124` |
| 認証処理 | `passwordWork`（同時に4件まで。超過は429）→ `inTransaction(attemptLogin)`。既存のローカル担当者はscryptで照合し、ADへの切替はしない。AD担当者と未登録IDはADで本人認証し、未登録の場合は管理ロック下で編集者を自動登録する。無効・期間外・停止中の既存担当者は拒否する。登録済み担当者のパスワード不一致は失敗回数を加算し、5回で15分停止する。失敗回数のコミット後に401を返す。AD障害は503で、失敗回数を加算しない | `lib/auth.server.ts`、`lib/ad.server.ts`、`lib/staff-db.server.ts` |
| セッション発行 | 成功時：`failed_attempts` を0、`locked_until` を `NULL`、`last_login_at` を更新。期限切れセッションを全件削除し、リクエストに付いていた旧セッションを削除。32バイト乱数のトークンを生成し、SHA-256のハッシュと `auth_version`・有効期限（現在＋8時間）を `wg_auth_session` に挿入。Cookie `customize_session` は `HttpOnly`・`SameSite=Lax`・`path=/`・`maxAge=28800`、`Secure` は本番かつ `CUSTOMIZE_MANAGER_ALLOW_HTTP` が `1` でないときだけ付く | `lib/auth.server.ts:61-76`、`lib/api.server.ts:81-87`、`lib/transport.ts` |
| ログアウト | `POST /api/auth/logout` → `wg_auth_session` の該当行を削除し、Cookieを失効（`maxAge: 0`） | `lib/auth.server.ts:118-120`、`lib/api.server.ts:89-94` |
| 本人のパスワード変更 | `POST /api/auth/password`（`{ currentPassword, password, passwordConfirm }`）→ `changeOwnPassword`：`passwordWork` → `inTransaction(attemptPasswordChange)`：担当者管理のアドバイザリーロック → セッション検証（`FOR SHARE`、初期パスワード未変更でも可）→ 現在のパスワードを照合（不一致は失敗カウンターを加算して失敗）→ 現在と同じ新パスワードは拒否 → `setStaffPassword`（`auth_version`・`record_version` を加算、失敗回数・停止を解除、全セッションを削除、履歴を記録）。Cookieを失効し、画面は再ログインを求める | `lib/auth.server.ts:122-139`、`lib/staff-db.server.ts:141-155` |
| 権限・初期パスワードの判定 | `requireSession`：担当者がいなければ401、`password_change_required` で `allowPasswordChange` がなければ403（`PASSWORD_CHANGE_REQUIRED`）、権限が合わなければ403（`FORBIDDEN`） | `lib/auth.server.ts:107-116`、`lib/staff.ts:66-68` |

### 6.5 配布から本番反映まで

```mermaid
flowchart TD
  A["開発PC：Build-Deployment.cmd"] --> B["[1/5] next build（standalone）"]
  B --> C["[2/5] 配布ファイルのコピー（環境設定ファイルを除外・リンクを実体化）<br/>deployment-info.json・deployment-manifest.json を作成"]
  C --> D["[3/5] ZIP作成 → 別フォルダーへ展開 → 全ファイルのSHA-256照合"]
  D --> E["[4/5] 展開物を起動して画面資材・認証APIを確認"]
  E --> F["[5/5] output\deployments\ に ZIP と、同名の .log を出力"]
  F -.->|"ZIPの転送・展開は自動ではない（README記載）"| G["サーバー：Update-App.cmd（管理者）"]
  G --> H["配布物の検証 → stagingで起動確認 → 旧アプリ停止 → 差替え<br/>→ installation.json・ACL・タスク・IIS設定"]
  H --> I["Start-App.cmd：タスク起動 → 最大60秒待機 → IIS経由の確認"]
  I --> J["常駐プロセス：run-server.mjs → server.js（127.0.0.1:backendPort）"]
```

詳細な工程は、ビルド＝`scripts/build-deployment.mjs:234-322`（5段階）、更新＝`deployment/operations/manage-server.mjs:28-117`（U1〜U21）、起動＝`server.mjs:251-280`（S1〜S7）、停止＝`server.mjs:282-294`、常駐プロセス＝`server.mjs:296-340` である。工程・待機時間・排他・巻き戻しの要点は第9.4節に記載する。

### 6.6 その他の更新（区分マスタ・担当者）

| 操作 | API → 関数 | 排他・版 | 履歴 |
| --- | --- | --- | --- |
| 区分マスタの追加・更新 | `POST・PATCH /api/masters` → `saveMaster`（`customizations-db.server.ts:314-365`） | 区分種別ごとのアドバイザリーロック `pg_advisory_xact_lock(hashtextextended('CustomizeManager:master:<種別>', 0))`、対象行を `FOR UPDATE`、更新は `xmin` の版を比較（不一致は409）。追加時の重複コード、同名の選択肢（NFKC・小文字化で比較）、使用中のコードの無効化（`masterIsUsed`）を拒否。固定区分（`0002`・`0011`・`0012`・`0014`）への追加は、入力検証 `parseMasterInput`（`customizations.ts:375-394`）で拒否 | 変更した列（`kbn_name`・`disp_order`・`del_flg`）ごとに、`entity_type = 'master'`・`master_type_code = <種別>`・`entity_id = <コード>` で記録。変更がなければ何も更新しない |
| 担当者の追加・更新 | `POST・PATCH /api/staff` → `saveStaff`（`staff-db.server.ts:102-139`） | 担当者管理のアドバイザリーロック（`CustomizeManager:staff-management`）、更新は `record_version` の版を比較（不一致は409）。担当者コード・ログオンIDの大文字小文字を区別しない重複を拒否。最後の有効な管理者の無効化・権限変更・期間外化を拒否。権限・ログオンID・状態・有効期間が変わるときは `auth_version` を加算して既存セッションを削除 | 変更項目ごとに `entity_type = 'master'`・`master_type_code = 'staff'`・`entity_id = <担当者コード>`。登録時は全項目とパスワード設定の記録 |
| 担当者コードの自動採番 | 担当者の追加で担当者コードが空のとき `insertStaff` | 10桁数字の最小の未使用値（`0000000000` から）を採番。範囲を使い切ると409 | — |
| パスワード再設定 | `POST /api/staff/password` → `resetStaffPassword`（`staff-db.server.ts:157-161`） | 担当者管理のロック、`record_version` 比較。`password_change_required = true`、`auth_version`・`record_version` を加算、失敗回数・停止を解除、担当者の全セッションを削除 | `password` の項目として記録（値は記録しない） |
| ログイン停止の解除 | `POST /api/staff/unlock` → `unlockStaff`（`staff-db.server.ts:163-175`） | 担当者管理のロック、`record_version` 比較。`failed_attempts` が0かつ `locked_until` が `NULL` の担当者は更新しない | 解除した場合だけ `login_lock` として記録 |
| 初回管理者の作成・管理者パスワード再設定 | `scripts/manage-admin.mts`（CLI。対話端末のみ）→ `createInitialAdministrator`・`setStaffPassword` | 担当者管理のロック。作成は `m_tanto` が0件のときだけ（それ以外は409） | 作成時は項目ごと、再設定は `password` として記録 |

---

## 7. 設定ファイル一覧

### 7.1 環境変数

#### 7.1.1 Webアプリ（Next.jsサーバー）

DB接続は次の優先順で解決する（`lib/customizations-db.server.ts:27-51`）：①`CUSTOMIZE_MANAGER_DATABASE_URL`、②`DATABASE_URL`、③`PG*`（`PGHOST` など）、④`DB_*`（`DB_HOST` など）。③④は項目ごとに `PG*` が優先される。①②のどちらも無く、`PGPASSWORD`・`DB_PASSWORD` も無いときだけ、`process.cwd()` 基準の `../backend/.env`、`backend/.env` のうち最初に存在するものを `process.loadEnvFile` で読み込む（27-34行）。

| 環境変数 | 読み取り箇所 | 用途 | 値・既定・検証 | 設定する側 |
| --- | --- | --- | --- | --- |
| `CUSTOMIZE_MANAGER_DATABASE_URL`、`DATABASE_URL` | `customizations-db.server.ts:27,35` | DB接続文字列 | 設定されていればDB個別変数より優先 | ソースに設定箇所なし |
| `PGHOST`／`DB_HOST` | 同:37,44 | 接続先ホスト | 接続文字列がないとき必須 | 本番：`config\app.env`（`--env-file`）。開発：`backend/.env`（上記の自動読込み） |
| `PGPORT`／`DB_PORT` | 同:45 | ポート | 既定 `5432`（数値化） | 同上 |
| `PGDATABASE`／`DB_NAME` | 同:38,46 | データベース名 | 必須 | 同上 |
| `PGUSER`／`DB_USER` | 同:39,47 | ユーザー | 必須 | 同上 |
| `PGPASSWORD`／`DB_PASSWORD` | 同:28,40,48 | パスワード | 必須 | 同上 |
| `PGSSLMODE`／`DB_SSLMODE` | 同:49-51 | SSL接続 | 既定 `disable`。`require`・`verify-ca`・`verify-full` のときだけSSL接続し、証明書は常に検証する（`rejectUnauthorized: true`）。それ以外はSSLなし | 同上 |
| `CUSTOMIZE_MANAGER_ALLOW_HTTP` | `api.server.ts:75,83,91`（`transport.ts:1-3` が検証） | 本番でHTTPを許可する | 未設定・`0`・`1` のみ。それ以外は `Error("CUSTOMIZE_MANAGER_ALLOW_HTTP must be 0 or 1")` | `server.mjs:146,319` が子プロセスへ `settings.allowHttp ? "1" : "0"` を設定。ビルド検証は `"1"` 固定（`build-deployment.mjs:207`） |
| `NODE_ENV` | `api.server.ts:75,83,91` | 本番かどうかの判定 | `transportPolicy`：`allowHttp = !production \|\| ALLOW_HTTP === "1"`、`secureCookie = production && ALLOW_HTTP !== "1"` | `server.mjs:145,318` が `"production"` を設定 |

接続プールの設定値（環境変数ではなくコード内の固定値）：`application_name: "CustomizeManager"`、`max: 5`、`connectionTimeoutMillis: 5000`、`statement_timeout: 15000`、`idleTimeoutMillis: 30000`（`customizations-db.server.ts:53-55`）。

#### 7.1.2 テスト

| 環境変数 | 読み取り箇所 | 用途 |
| --- | --- | --- |
| `CUSTOMIZE_MANAGER_DB_TESTS` | `tests/management.test.mts:88`、`tests/authentication.test.mts:93` | `"1"` のときだけ、実DBを使うテスト（各1件）を実行する |
| `CUSTOMIZE_MANAGER_TEST_URL` | `tests/auth-http.test.mts:11,13` | 接続先サーバーのURL。ホストが `localhost`・`127.0.0.1`・`[::1]` で、`http:` のものだけ許可（14行）。未設定ならテストをskip |
| `CUSTOMIZE_MANAGER_ALLOW_HTTP`・`PORT`・`HOSTNAME` | `tests/server-operations.test.mjs:32,38` | テスト用フィクスチャ `server.js` の応答分岐と待受 |

#### 7.1.3 配布・サーバー操作スクリプト

| 環境変数 | 読み取り・設定箇所 | 用途 |
| --- | --- | --- |
| `SystemRoot` | `windows.mjs:4`、`build-deployment.mjs:19` | Windows PowerShellのパス（未設定時は `C:\Windows`） |
| `npm_execpath` | `build-deployment.mjs:260` | `npm-cli.js` の場所（未設定時は `<node.exeのフォルダー>\node_modules\npm\bin\npm-cli.js`） |
| `CM_OPERATION_INPUT` | 設定：`windows.mjs:140,167`、読取：PowerShell内（8行） | PowerShellへの操作入力（JSON） |
| `CM_PAYLOAD`・`CM_ARCHIVE`・`CM_EXTRACTED` | 設定：`build-deployment.mjs:129`、読取：PowerShell内（125,128行） | ZIPの作成・展開のパス |
| `CM_CHILD_PID`・`CM_PARENT_PID` | 設定：`build-deployment.mjs:74`、読取：PowerShell内（51,53行） | 停止対象を自プロセスの子孫に限定する |
| `windir` | `windows.mjs:92`（PowerShell内） | `appcmd.exe` の場所 |
| `ProgramFiles`・`%~dp0`・`%~1`・`%ERRORLEVEL%` | 各 `.cmd` | `node.exe` の探索、スクリプトの場所、引数、終了コード |
| `NODE_ENV`・`HOSTNAME`・`PORT`・`CUSTOMIZE_MANAGER_ALLOW_HTTP`・`NEXT_TELEMETRY_DISABLED` | 設定：`server.mjs:145-146,318-319`、`build-deployment.mjs:206-207` | 子プロセス（`server.js`）へ設定する。`HOSTNAME` は `127.0.0.1` 固定、`PORT` は `backendPort`（検証時は空きポート）、`NEXT_TELEMETRY_DISABLED` は `"1"` |

- 子プロセスには親の環境変数をすべて引き継ぐ（`{ ...process.env, … }`）。
- `app.env` の中身を `deployment/operations` のコードは読まない。`stat` による存在確認、ACLの設定、`--env-file` へのパス指定だけである（`server.mjs:143,316`、`manage-server.mjs:46-48`、`windows.mjs:59-72`）。

#### 7.1.4 取込ツール

根拠は、第4.6節の凡例（`IT/` 配下のファイル名と行）に従う。

| 種別 | 名称 | 参照箇所 | 用途・備考 |
| --- | --- | --- | --- |
| 環境変数 | `CUSTOMIZE_LIST_REDMINE_API_KEY` | `ToolSettings.vb:134`（保存キーが未登録のとき）、`Program.vb:34`（保存キーを復号できないとき）、`UserIdentifierMap.vb:33`（`RefreshFromRedmine` の引数が `Nothing` のとき） | RedmineのAPIキー。優先順位は「設定ツールで保存したキー ＞ 環境変数」。値はログ・画面・キャッシュへ出力されない（`Logger.Write` にキーを渡す箇所がない） |
| 環境変数 | `CUSTOMIZE_LIST_BENCHMARK_INPUT` | `BenchmarkSuite1/ExcelInteropBenchmark.vb` | ベンチマークの入力フォルダー。`.csproj` から参照されないソース（Q-23） |
| 環境変数 | `CUSTOMIZE_LAUNCHER_PROBE` | `build/Test-DistributionLaunchers.ps1:5,20,31,35,59`、`build/tests/LauncherProbe.cs:12` | ランチャー検証用プローブの出力先ファイル。手動実行の検証だけが使う |
| 環境変数 | `WINDIR` | `build/New-DistributionLaunchers.ps1:8-10`、`build/Test-DistributionLaunchers.ps1:9,24` | .NET Framework 4 の `csc.exe` の探索、作業フォルダー |
| 特別フォルダー | `LocalApplicationData` | `ToolSettings.vb:54` | 設定ファイルの保存先（`%LOCALAPPDATA%`） |
| コマンドライン引数 | `--pause` | `Program.vb:12-13,60-63`、`build/Launcher.cs:19`（統合版ランチャーが先頭に付与） | 終了時にキー入力を待つ（標準入力がリダイレクトされていないときだけ）。README・操作手順HTML・配布READMEには記載がない |
| コマンドライン引数 | `<入力フォルダー> <出力ファイル>` | `ToolSettings.vb:112-128` | 0個（保存済みの設定を使う）または2個。1個・3個以上は `ArgumentException` |
| MSBuildプロパティ | `GenerateDistribution=false` | `Directory.Build.targets:4,13-16` | `false` を指定したビルドでは、Releaseビルド後の配布セット自動生成（`CreateDistribution` ターゲット）を実行しない。`CreateDistribution` が内部で呼ぶPublishも `/p:GenerateDistribution=false` を指定している |

- Redmineの接続先（`http://172.16.41.66/redmine/projects/{ncnu,ncsc}/wiki/ユーザ識別ID一覧.json`）・タイムアウト（30秒）・キャッシュの保存先はソース内のリテラルで、環境変数・設定ファイルでは変更できない（`UserIdentifierMap.vb:25-28,32,42`）。
- 既定のフォルダー：入力は `\\172.16.41.172\sv2\public_html\kokuritu\distfiles\FTP\ForSE\after\91 センタ\V2カスタマイズ`（`ToolSettings.vb:9`）、出力は `AppContext.BaseDirectory`（同:12）、ログは `<BaseDirectory>\logs`（`Logger.vb:46-50`）。配布セットでは `BaseDirectory` が `app\` になる。
- 動作確認用の定数 `ENABLE_SHEET_LIMIT`（`False`）・`SHEET_LIMIT`（50）は `Program.vb:7-8` のソース内定数で、変更にはビルドが必要である。配布済みDLLの実値はソースからは確認できない（Q-24）。

#### 7.1.5 初回DB登録スクリプト

環境変数は使わない（`os.environ`・`getenv` を検索して該当なし）。設定は、固定パスの `.env` ファイルと、コマンドライン引数で与える（根拠は `REG/<ファイル名>:行`）。

| 種別 | 名称 | 参照箇所 | 用途・備考 |
| --- | --- | --- | --- |
| `.env` のキー | `DB_HOST`・`DB_PORT`・`DB_NAME`・`DB_USER`・`DB_PASSWORD`・`DB_SSLMODE` | `import_customization_excel.py:45-50`、`inspect_customization_excel.py:364-369`（`dotenv_values(r"C:\CustomizeManager\backend\.env")`） | DB接続。6キーのすべてが必須で、接続先ホストとDB名は確認済みの値と一致しなければ中止する。`DB_*` のキー名はWebアプリの `.env` と同じ（第7.1.1項）が、読み込む関数は別（Webアプリは `customizations-db.server.ts:30-31`） |
| 引数 | `--national`・`--private`・`--output`（すべて必須） | `inspect_customization_excel.py:359-363,400` | 国立・私学の統合版xlsxのパスと、分析結果の出力先フォルダー（なければ作成）。`import_customization_excel.py` は分析結果を自身のフォルダー（`FILES`）から読む（`:68`）ため、`--output` がスクリプトのフォルダーと異なる場合、`import` はその分析結果を読まない |
| 引数 | `--apply` | `import_customization_excel.py:482-484` | 指定するとDBへ書き込む。指定しなければドライラン（DBは変更しない） |
| 引数 | なし | `export_import_report.py` | 結果xlsxの出力（固定パス）。引数は取らない |

### 7.2 設定ファイル・状態ファイル

#### 7.2.1 開発・ビルド設定

| ファイル | 内容 | 使われ方 |
| --- | --- | --- |
| `frontend/package.json`（35行） | `name: "frontend"`・`version: "0.1.0"`・`private`。`scripts` 11件：`dev`（`next dev`）・`build`（`next build`）・`start`（`next start`）・`lint`（`eslint`）・`package:deployment`・`test`・`test:auth-http`・`test:deployment`・`test:server-operations`・`create-admin`・`reset-admin-password`。`dependencies`：`next` 16.4.6・`pg` ^8.23.1・`react` 19.3.0・`react-dom` 19.3.0。`devDependencies`：`@tailwindcss/turbopack` 4.3.3・`@types/node` ^20・`@types/pg` ^8.23.1・`@types/react` ^19・`@types/react-dom` ^19・`eslint` ^9・`eslint-config-next` 16.4.6・`tailwindcss` 4.3.3・`typescript` ^5。`engines` は未定義（Q-11） | npm |
| `frontend/package-lock.json` | `lockfileVersion` 3。ルートの依存は `package.json` と一致。解決済み：`next` 16.4.6・`react` 19.3.0・`pg` 8.23.1・`typescript` 5.9.3・`eslint` 9.39.5 ほか | npm |
| `frontend/next.config.ts`（21行） | `output: "standalone"`（4）、`experimental.agentFeedback: true`（6-8）、`cacheComponents: true`（9）、`partialPrefetching: true`（10）、`turbopack.rules["*.css"]`（`@tailwindcss/turbopack` ローダー、11-18）。`basePath`・`rewrites`・`headers`・`env` などは未設定。`cacheComponents`・`partialPrefetching`・`agentFeedback` の効果は要確認（Q-05） | Next.js |
| `frontend/tsconfig.json`（35行） | `target: ES2017`、`lib: dom・dom.iterable・esnext`、`strict`、`noEmit`、`module: esnext`、`moduleResolution: bundler`、`allowImportingTsExtensions`、`isolatedModules`、`jsx: react-jsx`、`incremental`、`plugins: [next]`、`paths: { "@/*": ["./*"] }`、`include`（`next-env.d.ts`・`**/*.ts`・`**/*.tsx`・`.next/types/**/*.ts`・`.next/dev/types/**/*.ts`・`**/*.mts`）、`exclude: node_modules`。`**/*.mjs` は `include` にない | TypeScript。`tsc` を呼ぶnpm scriptはない（README記載は手動実行） |
| `frontend/eslint.config.mjs`（18行） | `eslint-config-next` の `core-web-vitals` と `typescript` を適用。`globalIgnores`：`.next/**`・`out/**`・`build/**`・`next-env.d.ts` | `npm run lint` |
| `frontend/.gitignore`（41行）、`.gitignore`（ルート、12行） | frontend：`node_modules`・`.next`・`out`・`build`・`coverage`・`.env*`・`*.pem`・`*.tsbuildinfo`・`next-env.d.ts` ほか。ルート：`frontend/node_modules/`・`frontend/.next/`・`frontend/.venv/`・`backend/.venv/`・`backend/.env`・`app.env`・`__pycache__/`・`*.py[cod]`・`.pytest_cache/`・`.vscode/*.local.json`・`Thumbs.db`・`output/` | Git（ローカルリポジトリ、`main`） |
| `frontend/next-env.d.ts`（7行） | Next.jsが生成する型参照。編集不可のコメントあり | TypeScript |
| `frontend/AGENTS.md`（30行） | Next.jsが `next dev` で自動書込みするAIエージェント向け記載（`nextjs-agent-rules`・`nextjs-agent-feedback` の2ブロック） | Next.js |
| `.vscode\tasks.json`（29行） | タスク「配布ZIP作成（ビルド・検証）」：`node.exe ${workspaceFolder}\frontend\scripts\build-deployment.mjs`、`cwd` は `frontend`、ビルドの既定タスク、`instanceLimit: 1` | VS Code |
| `.vscode\settings.json`（4行）・`CustomizeManager.code-workspace`（7行） | Pythonの既定インタープリター（`frontend\.venv`）、ワークスペースのフォルダー（`..`） | VS Code |
| `backend/requirements.txt`（27行）・`backend/main.py`（7行） | FastAPI雛形の依存（27件、すべて `==` 固定。`fastapi` 0.162.4・`alembic` 1.20.1・`SQLAlchemy` 2.1.8・`psycopg` 3.3.8 ほか）と、`GET /health` だけのアプリ。`main.py` が読むのは `fastapi` のみ | 他のファイルから参照されない（Q-03） |
| `backend/.env`（6行）・`app.env`（ルート） | キー名：`DB_HOST`・`DB_PORT`・`DB_NAME`・`DB_USER`・`DB_PASSWORD`・`DB_SSLMODE` | `backend/.env`：接続用環境変数がないときの自動読込み（`customizations-db.server.ts:30-31`）、ビルド検証の起動時（`build-deployment.mjs:195-199`）、初回DB登録スクリプトの接続設定（`REG/import_customization_excel.py:45`、`REG/inspect_customization_excel.py:364`）。ルートの `app.env`：スクリプトからの参照なし（Q-16） |

#### 7.2.2 配布・実行時の設定ファイルと状態ファイル

| ファイル | 内容 | 作成・更新 | 読取 |
| --- | --- | --- | --- |
| `<home>\config\app.env` | DB接続の環境変数ファイル。テストが作るダミーは `DB_*` の6キー（`tests/server-operations.test.mjs:154-161`） | 利用者が一度だけ配置。update は作成しない。ACLは `configure` が設定（`windows.mjs:59-72`） | 子プロセス起動時に `--env-file` で読ませる（`server.mjs:143,316`）。update が存在を確認（`manage-server.mjs:46-48`） |
| `<home>\config\server.json` | 9キー（下表） | update が不在のときだけ `server-defaults.json` を検証してコピー（`manage-server.mjs:50-55`）。既存は検証だけで上書きしない | `settingsAt`（`server.mjs:36-38`） |
| `deployment/server-defaults.json`（11行） | `server.json` の初期値（配布ZIPのルート直下に入る） | — | update（`manage-server.mjs:51-54`）、`verifyPackage`（必須ファイル） |
| `<home>\iis\web.config` | IISのURL Rewrite設定（HTTP用・HTTPS用の2規則。内容は第7.2.3項） | update の `iis` アクションが毎回書込み（UTF-8・BOMなし。`windows.mjs:110`）。既存は `backups\iis_<GUID>.config` へ退避 | IIS |
| `<home>\runtime\process.json` | `{ application, home, root: {pid, parentPid, executable, commandLine, created}, child: null \| 同形式 }` | `runServer` が起動直後（`child: null`）と子起動後に書込み（`server.mjs:314,330`）。削除するコードはない | `ownedProcesses`（`server.mjs:173-192`） |
| `<home>\installation.json` | `{ "application": "CustomizeManager", "version": 1 }` | update が書込み（`manage-server.mjs:77`） | update・start・stop・`runServer`（`manage-server.mjs:34,150`、`server.mjs:300`） |
| `deployment-info.json`（配布物のルート） | 8キー：`application`・`builtAt`・`buildId`・`nodeVersion`・`nodeMajor`・`platform`・`architecture`・`nextVersion` | `build-deployment.mjs:276-280` が生成 | `verifyPackage`（`files.mjs:75,77,86-88`）、update（旧アプリの識別）、`Start-App.cmd`・`Stop-App.cmd`（配置先の判定） |
| `deployment-manifest.json`（配布物のルート） | `{ application, version: 1, files: [{ path, sha256 }] }`（自身を除く全ファイル） | `writeManifest`（`files.mjs:68-72`） | `verifyPackage`（完全一致の照合） |

`server.json` の9キー（検証は `server.mjs:21-34`。不正なら `config\server.jsonの形式が不正です。設定を確認してください。`）：

| キー | 検証規則 | 既定値（`server-defaults.json`） | 使われ方 |
| --- | --- | --- | --- |
| `application` | `"CustomizeManager"` と一致 | `CustomizeManager` | 検証のみ |
| `allowHttp` | 真偽値 | `true` | 子プロセスの `CUSTOMIZE_MANAGER_ALLOW_HTTP`（`"1"`／`"0"`）。IIS経由の確認で期待する応答（400／403） |
| `backendHost` | `"127.0.0.1"` と一致 | `127.0.0.1` | 検証のみ（`HOSTNAME` と `iisXml` の転送先は `127.0.0.1` を直書き） |
| `backendPort` | 整数・1024〜65535 | `3001` | `PORT`、ポート確認、起動待機、`iisXml` の転送先 |
| `iisSite` | `^CustomizeManager[A-Za-z0-9_-]*$` | `CustomizeManager` | IISサイト名・アプリケーションプール名・ACLの主体 |
| `iisAddress` | IPv4（各オクテット255以下） | `172.16.41.11` | IISバインド、公開URLの確認の接続先 |
| `iisPort` | 整数・1〜65535 | `80` | IISバインド、確認、起動メッセージ（80のとき `:` を省略） |
| `publicHost` | `^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$` | `10005299V14.nisseicom.co.jp` | ホストヘッダー、確認時の `Host`・`Origin` |
| `taskName` | `^CustomizeManager[A-Za-z0-9_-]*$` | `CustomizeManager_App` | タスクスケジューラーのタスク名 |

- 未知のキーを拒否する検証はない。

#### 7.2.3 IISの `web.config`（`iisXml(port)`、`server.mjs:227-249`）

`port` だけが可変。`httpErrors existingResponse="PassThrough"`、`caching enabled="false" enableKernelCache="false"`、URL Rewriteの規則を2つ持つ。

| 規則名 | 条件 | サーバー変数 | 動作 |
| --- | --- | --- | --- |
| `CustomizeManager HTTP` | `{HTTPS}` が `^off$` | `HTTP_X_FORWARDED_PROTO = http` | `http://127.0.0.1:<port>/{R:1}` へ Rewrite（クエリ付き、`stopProcessing`） |
| `CustomizeManager HTTPS` | `{HTTPS}` が `^on$` | `HTTP_X_FORWARDED_PROTO = https` | 同上 |

- 併せて設定される（`web.config` の外）：ARRの `proxy`（`enabled`・`preserveHostHeader` を `true`、サーバー全体）、`allowedServerVariables` への `HTTP_X_FORWARDED_PROTO` の追加（サイト単位）、匿名認証 `true`・Windows認証 `false`（サイト単位）（`windows.mjs:122-129`）。
- `X-Forwarded-Host`・`X-Forwarded-For` を設定する記述はない。

#### 7.2.4 取込ツールの設定ファイル

根拠は、第4.6節の凡例に従う。

**実行時の設定・状態ファイル**

| ファイル | 内容 | 作成・更新 | 読取 |
| --- | --- | --- | --- |
| `%LOCALAPPDATA%\CustomizeListIntegrator\settings.json` | 6キー（下表）。UTF-8（BOMなし）・インデント付き・camelCase（読込みは大文字小文字を区別しない）。`encryptedApiKey` はDPAPI（現在のWindowsユーザー単位）で暗号化したBase64 | 設定ツールの保存（`SettingsStore.Save`）：検証 → フォルダー作成 → `<設定ファイル>.<GUID>.tmp` へ書込み → `File.Move(…, True)` → 一時ファイル削除（`ToolSettings.vb:69-80`） | 設定ツール（起動時）・Integrator（起動時）。ファイルがなければ既定値（`ToolSettings.vb:59-67`） |
| `<BaseDirectory>\cache\user-identifiers.json`（配布セットでは `app\cache\`） | `{"version":1,"fetchedAtUtc":<日時>,"pages":{"<URL>":"<Wiki本文>",…}}`。インデントなし・UTF-8（BOMなし）。APIキーは含まない | Integratorが、Wiki 2ページとも取得・解析に成功したときだけ（`<cache>.<GUID>.tmp` へ書込み → `File.Move`）。保存に失敗してもログに出すだけで処理は継続する（`UserIdentifierMap.vb:102-123`） | Wikiの取得に失敗し、同一プロセスの前回結果もないときだけ（`UserIdentifierMap.vb:82-96,129-149`）。`version` が1、`fetchedAtUtc` と各URLの本文があることが必要。有効期限を判定するコードはない |
| `<BaseDirectory>\logs\yyyyMMdd.log` | 第8.3節 | Integratorが追記 | 読み込むコードはない |

**`settings.json` のキー**（検証は `SettingsStore.Validate`。設定ツールは保存時、Integratorは実行時に呼ぶ）

| キー | 型 | 既定値 | 検証・備考 | 根拠 |
| --- | --- | --- | --- | --- |
| `version` | 整数 | `1` | `1` 以外は、`Load` で `InvalidDataException`（「設定ファイルの形式が未対応です。設定ツールで設定し直してください。」）、`Validate` で `ArgumentException`（「設定の形式が正しくありません。」） | `ToolSettings.vb:10,63-65,84` |
| `inputFolder` | 文字列 | `\\172.16.41.172\sv2\public_html\kokuritu\distfiles\FTP\ForSE\after\91 センタ\V2カスタマイズ` | 空白不可・絶対パス（`Path.IsPathFullyQualified`）。不合格は「入力フォルダーは絶対パスで指定してください。」 | `ToolSettings.vb:9,11,85-87` |
| `outputFolder` | 文字列 | `AppContext.BaseDirectory` | 同上（「出力フォルダーは絶対パスで指定してください。」） | `ToolSettings.vb:12,88-90` |
| `outputFileName` | 文字列 | `カスタマイズ一覧_統合版.xlsx` | 空白・前後の空白・使用できない文字・`/`・`\` を含まず、末尾が `.xlsx`（大文字小文字無視）で、Windowsの予約名（`CON`・`PRN`・`AUX`・`NUL`・`COM1`〜`COM9`・`LPT1`〜`LPT9`）でないこと。不合格は「出力ファイル名は使用可能な名前と .xlsx 拡張子で指定してください。」 | `ToolSettings.vb:13,91-98` |
| `encryptedApiKey` | 文字列 | 空 | `Validate` では検証しない。登録時（`EncryptApiKey`）に、Trim後に制御文字があれば `ArgumentException`（「APIキーに改行などの制御文字は使用できません。」） | `ToolSettings.vb:14,168-172` |
| `fileIdentifierOverrides` | 配列 | 空 | 次の表 | `ToolSettings.vb:15,137-166` |

- 追加の検証：入力フォルダーと出力フォルダーが同じで、基準名が `^\d+.*カスタマイズ一覧\.xlsx$` に一致する場合は、「入力ファイルを上書きしないよう、出力先かファイル名を変更してください。」（`ToolSettings.vb:99-104`）。判定は基準名だけで、`_国立`・`_私学` を付けた後の名前は対象外である。
- 設定ファイルが壊れているとき、Integratorは例外で異常終了する（終了コード1）。設定ツールは既定値で起動して警告を出し、保存すると設定ファイルを置き換える（`Program.vb:51-56`、`Settings/SettingsForm.vb:94-100`）。
- `encryptedApiKey` を復号できるのは、保存したWindowsユーザー・PCだけである（復号失敗時のメッセージ：「保存したWindowsユーザー・PCを確認するか、設定ツールでAPIキーを登録し直してください。」。`UserSecretProtector.vb:53-54`）。

**`fileIdentifierOverrides`（表記ゆれリスト）の要素**：キーは `fileName`・`identifier`・`universityGroup`・`userName`。検証（`ToolSettings.vb:137-166`）：

| 項目 | 規則 | エラー |
| --- | --- | --- |
| 一覧 | `Nothing` でないこと | 「表記ゆれリストの形式が不正です。」 |
| `fileName` | 空・前後の空白・パス付き・無効な文字がないこと | 「表記ゆれリストにはパスではなく、拡張子を含むファイル名を入力してください。」 |
| `fileName`（重複・拡張子） | 重複しない（NFKC・大文字化したキーで判定）。拡張子は `.xlsx`・`.xls` | 「表記ゆれリストのファイル名が重複しています: …」「表記ゆれリストの対象は .xls または .xlsx ファイルです: …」 |
| `identifier` | `^[A-Za-z][A-Za-z0-9]*$` | 「法人識別子はユーザ識別ID一覧の英数字IDを入力してください: …」 |
| `universityGroup` | 空・`国立`・`私学` のいずれか | 「区分は空欄、国立、私学のいずれかを指定してください。」 |
| `userName` | 空でなければ、前後の空白・制御文字がないこと | 「ユーザ名の前後の空白や改行などの制御文字を除いてください: …」 |

- IDがWikiの一覧に存在するかの確認は、設定ツールでは行わず、Integratorの実行時（`ConfigureFileOverrides`）に行う（`UserIdentifierMap.vb:274-306`）。

**ビルド・配布の設定ファイル**

| ファイル | 内容 | 根拠 |
| --- | --- | --- |
| `CustomizeListIntegrator/CustomizeListIntegrator.vbproj`（28行） | VB・`Microsoft.NET.Sdk`・`net8.0`・`Exe`。COMReference `Microsoft.Office.Interop.Excel`（GUID `00020813-0000-0000-c000-000000000046`、1.9、`EmbedInteropTypes` が `true`）。PackageReference・ProjectReferenceなし。`ApplicationIcon` は `..\assets\IntegratorCat.ico`。`Shared\ToolSettings.vb`・`Shared\UserSecretProtector.vb` をソースリンクし、`ツール仕様・操作手順.html` を出力と発行へコピーする | `CustomizeListIntegrator.vbproj:1-28` |
| `CustomizeListIntegrator.Settings/CustomizeListIntegrator.Settings.vbproj`（17行） | VB・`net8.0-windows`・`WinExe`。`UseWindowsForms` が `true`、`MyType` は `WindowsFormsWithCustomSubMain`、`StartupObject` は `CustomizeListIntegrator.Settings.Program`、`OptionStrict` が `On`、`ApplicationIcon` は `..\assets\SettingsCat.ico`。共有するソースはIntegratorと同じ2本とHTML | `Settings/CustomizeListIntegrator.Settings.vbproj:1-17` |
| 同 `.vbproj.user` | `FileOverridesForm.vb`・`SettingsForm.vb` の `SubType` を `Form` とするだけ（Visual Studioのデザイナー用） | `Settings/…vbproj.user` |
| `CustomizeListIntegrator.Tests/CustomizeListIntegrator.Tests.vbproj`（20行） | VB・`net8.0`・`Exe`・`OptionStrict` が `On`・`RollForward` が `Major`。共有ソースは2本とIntegratorの6ファイル。ソリューション未登録（Q-23） | `Tests/CustomizeListIntegrator.Tests.vbproj:1-20` |
| `BenchmarkSuite1/BenchmarkSuite1.csproj`（12行） | C#・`net9.0`・`Exe`。`BenchmarkDotNet` 0.15.2、`Microsoft.VisualStudio.DiagnosticsHub.BenchmarkDotNetDiagnosers` 18.0.36525.3 | `BenchmarkSuite1.csproj:1-12` |
| `CustomizeListIntegrator.sln` | Visual Studio 17（17.14.37411.7）。登録は3プロジェクト（Integrator・Settings・BenchmarkSuite1）。構成は Debug／Release × Any CPU／x64／x86（x64・x86は全プロジェクトで Any CPU に対応付け） | `CustomizeListIntegrator.sln:3-4,6-11,14-57` |
| `Directory.Build.targets`（36行） | Releaseビルドの後に配布セットを作る `CreateDistribution`（下表） | `Directory.Build.targets:1-36` |
| `.editorconfig`（5行） | `[*.html]` の `charset = utf-8-bom`、`[*.vbproj]` の `charset = utf-8` の2規則だけ。`.vb`・`.ps1` の文字コードは規定していない（Q-26） | `.editorconfig:1-5` |
| `CustomizeListIntegrator/My Project/launchSettings.json`（228バイト） | プロファイル `CustomizeListIntegrator`（`commandName: Project`）。環境変数 `CUSTOMIZE_LIST_REDMINE_API_KEY` を文字列リテラルで設定している（6行目。値は本書に記載しない。Q-27）。配布セットには含まれない | `launchSettings.json:1-10` |
| 配布セットの `app\*.runtimeconfig.json` ほか | 自己完結（`tfm`：`net8.0`、`includedFrameworks`：`Microsoft.NETCore.App` 8.0.28）。設定ツール側は `Microsoft.WindowsDesktop.App` 8.0.28 を追加 | 配布セットの実ファイル |

`Directory.Build.targets` の `CreateDistribution`（`Directory.Build.targets:2-34`）：

| 項目 | 内容 |
| --- | --- |
| 実行条件 | `AfterTargets="Build"`。プロジェクト名が `CustomizeListIntegrator`、構成が `Release`、デザイン時ビルドでなく、`GenerateDistribution` が `false` でないとき |
| 作業と出力 | ステージ `artifacts\distribution\Release\` を削除して作り直す。最後に `dist\Release\CustomizeListIntegrator\` を削除して、ステージの全体をコピーする |
| 処理 | Integratorと設定ツールを、それぞれ `MSBuild.exe` の `/restore /t:Publish`（`/p:RuntimeIdentifier=win-x64 /p:SelfContained=true /p:PublishSingleFile=false /p:PublishTrimmed=false /p:PublishDir=<ステージ>app /p:GenerateDistribution=false /p:DebugType=None /p:DebugSymbols=false`）で発行する → `build\Distribution-README.html` を `README.html` としてコピー → `New-DistributionLaunchers.ps1`（PowerShell。`-ExecutionPolicy Bypass`）でランチャー2本を作る → `app\*.html` を直下へコピー |
| 配布セットの構成 | 直下は `01_設定.exe`・`02_統合版を作成.exe`・`README.html`・`ツール仕様・操作手順.html` の4ファイルと `app\`（468ファイル）。`logs`・`cache`・`settings.json`・xlsx・csv は含まれない |
| 備考 | ランチャーは .NET Framework 4 の `csc.exe`（`%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\`、なければ `Framework\`）で `build\Launcher.cs` を `winexe` としてコンパイルしたもの（`build/New-DistributionLaunchers.ps1:1-23`）。README記載の「初回生成時はNuGet接続が必要」「Visual StudioのMSBuildを使用」は、ソースから外部要件として確認できない（Q-28） |

#### 7.2.5 初回DB登録スクリプトの設定・状態ファイル

根拠は `REG/<ファイル名>:行`（第4.7節）。設定ファイルは `.env` だけで、そのほかは、スクリプトの間で受け渡す状態ファイルと、ソース内の固定値である。

| ファイル・固定値 | 内容 | 作成・読取り |
| --- | --- | --- |
| `C:\CustomizeManager\backend\.env` | `DB_*` の6キー（第7.1.5項）。Webアプリ・ビルド検証と共用するファイル（第7.2.1項） | `inspect`・`import` が読取り |
| `excel_import_analysis.json`（スクリプトのフォルダー） | 確認済みの統合版のパス・SHA-256・分析結果 | `inspect` が作成、`import` が読取り（SHA-256の照合） |
| `excel_import_receipt.json`（同上） | 実行記録（`committed`・`verified_persistent` ほか） | `import --apply` が作成（2回書込み）、`export` が読取り |
| `C:\CustomizeManager\output\customization_import_result_20261201.xlsx` | 結果xlsxの出力先（ソース内の固定値）。既存ファイルがあると失敗する | `export`（`export_import_report.py:13`） |
| ソース内の固定値 | 製品区分の割当（国立＝`1`・私学＝`2`、`import_customization_excel.py:70,80`）、必須5項目（`REQUIRED`、20）、取込保留の見出し語（`IMPORT_PENDING`、22）、保留理由の名称（`REASONS`、23-26）、承認済みの法人ヘッダ修正（識別子の変更2件・KMCの法人名・追加10件。248,262,269）、接続とロックの時間（`connect_timeout` 10秒、`lock_timeout` 5秒、`statement_timeout` 120秒。55,374-375） | 変更はスクリプトの編集による |

### 7.3 DB移行SQL（`database/`）

3本とも手動適用で、適用順の記載はない（Q-01）。いずれも `IF NOT EXISTS` を持たず、再実行を前提としない（README記載：「再実行用ではない」）。

| ファイル | 内容 | トランザクション |
| --- | --- | --- |
| `20261201_add_screen_change_history.sql`（39行） | `wg_cust_change_history`（12列：`history_id`〔`GENERATED ALWAYS AS IDENTITY`・主キー〕・`entity_type`・`entity_id`・`product_kbn`・`houzin_id`・`master_type_code`・`field_name`・`field_label`・`old_value`・`new_value`・`changed_at`・`changed_by`）、CHECK 2（`ck_cust_history_entity`：`head`・`body` は製品区分・法人識別子が必須で `master_type_code` が `NULL`、`master` は逆。`ck_cust_history_changed`：`old_value IS DISTINCT FROM new_value`）、インデックス2（`ix_cust_history_record`、`ix_cust_history_master`〔部分インデックス〕）。外部キーなし | `BEGIN; … COMMIT;`、`SET LOCAL lock_timeout = '5s'` |
| `20261201_unify_category_codes_and_versions.sql`（131行） | 既存3表への変更：有無11列の値を `有`→`1`・`無`→`0` に更新（`0`・`1`・`NULL` は不変、他の値は例外）、ヘッダの `start_version`・`current_version` を製品バージョンのコード（`V1`〜`V4` → `1`〜`6`）に更新して列名を `start_version_kbn`・`current_version_kbn` に変更、`m_kbn` に区分種別 `0013`（製品バージョン6件）・`0014`（有無区分2件）を追加、`wg_houzin_cust_body.upd_date` の `DEFAULT` 削除と `NOT NULL` 解除、列コメントの更新。`0013`・`0014` が既にあれば例外で中止（再実行ガード） | 単一の `DO $migration$ … $migration$;`（`BEGIN`/`COMMIT` の明示なし）。冒頭で `lock_timeout = '5s'`、ヘッダ・明細を `ACCESS EXCLUSIVE`、`m_kbn` を `SHARE ROW EXCLUSIVE` でロック |
| `20261202_add_staff_authentication.sql`（60行） | `m_tanto`（22列、CHECK 8、`lower(tanto_code)`・`lower(logon_id)` の一意インデックス2）、`wg_auth_session`（5列、`m_tanto` への外部キー、CHECK 2、インデックス2）、コメント5。初期データの投入はない | `BEGIN; … COMMIT;`、`SET LOCAL lock_timeout = '5s'` |

- 基本3表（`wg_houzin_cust_head`・`wg_houzin_cust_body`・`m_kbn`）のDDLは `database/` にない（Q-02）。テーブルの列・制約は system-overview.md の第7章・付録Aに、実DBのカタログ照会（2026-12-03）から記載されている。

---

## 8. ログ仕様

アプリケーションが書き出すログは少なく、Webアプリのログは `console.error` の3箇所だけである。ログの削除・ローテーション・保持期間を定めるコードはどのコンポーネントにもない（Q-07）。

### 8.1 Webアプリ（Next.jsサーバー）

| 出力元 | 出力先 | 出力内容 | 出力タイミング | 根拠 |
| --- | --- | --- | --- | --- |
| `apiFailure` | 標準エラー出力（`console.error`） | `[CustomizeManager] API処理失敗: <例外名または UnknownError> <pgエラーコードまたは空>` | Route Handlerの例外のうち、`InputError`（`AuthError` を含む）・JSONの構文エラー・一意制約違反（`23505`）以外を処理するとき（DB接続設定不足・DBエラー・想定外の例外） | `lib/api.server.ts:17-31`（出力は25行） |
| DB接続プール | 標準エラー出力 | `[CustomizeManager] DB待機接続エラー: <例外名>` | プールの待機中の接続で `error` イベントが発生したとき | `lib/customizations-db.server.ts:57-59` |
| `inTransaction` | 標準エラー出力 | `[CustomizeManager] DBロールバック失敗 <例外名または UnknownError>` | `ROLLBACK` 自体が失敗したとき | `lib/customizations-db.server.ts:73-76` |

- 例外のメッセージ・スタック・SQL・バインド値・Cookie・パスワードは出力しない（出力するのは例外名とpgのエラーコードだけ）。
- アクセスログ・リクエストログ・認証の成否ログ・監査ログをアプリは出力しない。`console.log`・`console.info`・`console.warn` は使用していない。画面（ブラウザー側）にも `console.*` はない。
- 出力先の実体は、Node.jsの標準出力・標準エラー出力である。本番では、常駐プロセス（`runServer`）が子プロセスの標準出力・標準エラー出力を `<home>\logs\server.log` へ追記する（`server.mjs:321-326`）。Next.jsの起動メッセージ（`▲ Next.js 16.4.6`・`Local: …`・`✓ Ready in 0ms`）も同じ出力に含まれる（ビルド検証ログに同じ出力がある）。

業務上の変更履歴（ログではなく、DBへ記録する監査証跡）：

| 項目 | 内容 | 根拠 |
| --- | --- | --- |
| 出力先 | `public.wg_cust_change_history` | `db/20261201_add_screen_change_history.sql` |
| 記録するもの | 項目ごとに1行：対象の種別（`head`・`body`・`master`）、対象ID、製品区分・法人識別子（法人・明細の場合）、区分種別コード（`master` の場合。担当者の変更は `staff`）、項目名・項目の表示名、変更前・変更後の値、変更日時、変更者（担当者コード） | `customizations-db.server.ts:202-214`、`staff-db.server.ts:44-52` |
| 記録するタイミング | 画面からの法人・明細の更新、区分マスタの追加・更新、担当者の追加・更新・パスワード設定／再設定・ログイン停止解除。いずれも、更新と同じトランザクションの中 | `updateRecord`・`saveMaster`・`saveStaff`・`setStaffPassword`・`unlockStaff` |
| パスワードの記録 | パスワードの値は記録しない。項目 `password` に、設定済みであること・設定の種別（「初期設定」「初回管理者設定」「管理者による再設定」「本人変更」）だけを記録 | `staff-db.server.ts:89-90,153` |
| 参照 | `GET /api/history`：法人のヘッダの履歴と、指定した明細の履歴を新しい順に最大20行 | `customizations-db.server.ts:289-299` |
| 削除 | アプリ・スクリプトに、この表の行を削除する処理はない（削除するのは `wg_auth_session` だけ） | `app/`・`scripts/` の `DELETE FROM` を検索 |

### 8.2 配布・サーバー操作スクリプト

| ログ | 出力先 | 出力内容 | 出力タイミング | 根拠 |
| --- | --- | --- | --- | --- |
| ビルドログ | `<workspace>\output\deployments\<name>.log`（`<name>` は `CustomizeManager_<UTC yyyyMMddHHmmss>_<6桁hex>`）。UTF-8、新規作成のみ（`flags: "wx"`） | 開始行（Node.jsのバージョン・CPU）、`[1/5]`〜`[5/5]` の見出し、`npm run build` の標準出力・標準エラー出力、検証サーバーの出力、完了行（`完了: <ZIP>`、`検証済み: N ファイル、画面資材M件。DBデータの変更は行っていません。`）または失敗行（`失敗: …`） | 逐次。`output()` が画面（標準出力）とログファイルの両方へ書く。書込み失敗は標準エラー出力に `ログ保存エラー: …` を出して中断 | `build-deployment.mjs:24-27,255-258,300-306` |
| 操作ログ | `<home>\logs\operation_<ミリ秒>_<action>.log`（`<action>` は `update`・`start`・`stop`）。新規作成のみ | `<action> を開始します。対象: <home>`、`更新完了。…`／`更新失敗: …`／`旧バージョンへ戻しました。…`、`起動しました: <URL>`、停止の結果、失敗時は `エラー: <スタックまたはメッセージ>` | `log()` が標準出力とファイルの両方へ書く。失敗時は例外処理で書く。ストリームに `error` ハンドラーはない | `manage-server.mjs:142-146,165-168` |
| サーバーログ | `<home>\logs\server.log`（固定名・追記） | 子プロセス（Next.js）の標準出力・標準エラー出力、起動・実行エラー行（`<ISO日時> 起動・実行エラー: <スタックまたはメッセージ>`） | 子プロセスが出力するたび。起動・実行の例外時 | `server.mjs:304,321-326,333-335` |
| 管理者CLI | 標準出力・標準エラー出力のみ | 入力の案内、作成・再設定の結果（担当者コード・ログオンID）、失敗時のメッセージ。パスワードは表示しない（入力は出力先を持たない `Writable` に流す） | 実行中 | `manage-admin.mts:8-22,37-61` |

- 昇格（UAC）して実行した場合、子プロセスの画面出力は別ウィンドウにだけ表示され、親には終了コードだけが返る（`manage-server.mjs:133-138,172-175`）。操作ログには子プロセスの出力が書かれる。
- 常駐プロセス `run-server.mjs` の起動前の失敗（引数不足・`installation.json` の読込み失敗など）は、標準エラー出力（`run-server.mjs:5,9`）だけに出る。`server.log` を開く前のため `server.log` には残らず、タスクに出力リダイレクトの指定もない（Q-13）。
- 秘密情報の扱い：マスキング処理はない（`password`・`cookie`・`secret`・`token`・`mask`・`redact` を検索）。抑止策は設計上のもので、①`app.env` の中身を読まない、②確認用リクエストは空の認証情報（`{"logonId":"","password":""}`）を送りCookieを使わない、③確認の失敗時に出すのはJSON応答の `error` 文字列（制御文字を空白化し240文字で切詰め）だけで、JSONでない応答は固定文言のみ（`server.mjs:71-87`）、④PowerShellへの入力 `CM_OPERATION_INPUT` に秘密値を含めない。
- 次の2点は、アプリの出力次第でありソースからは秘密を含まないと判断できない（要確認：Q-18）：更新時の確認（`smokePackage`）の失敗メッセージに連結される子の標準エラー出力の末尾（最大12,000文字。`server.mjs:150,164`）、`server.log` に追記される子の出力全量（`server.mjs:325-326`）。

### 8.3 取込ツール

根拠は、第4.6節の凡例に従う。取込ツール（Integrator）のログは `Logger`（`Logger.vb`）の1か所に集約され、ソース内の `Logger.Write` 呼出しは41箇所（`Program.vb` 9、`ExcelImporter.vb` 16、`ExcelExporter.vb` 7、`UserIdentifierMap.vb` 8、`ImportSkipReport.vb` 1。`Logger.Write(` の出現数をソースで確認）である。設定ツール・ランチャーはログを出力しない。

| 項目 | 内容 | 根拠 |
| --- | --- | --- |
| 出力先 | `<AppContext.BaseDirectory>\logs\yyyyMMdd.log`（フォルダーがなければ作成。配布セットでは `app\logs\`）。ファイル名はローカル日付で、1日1ファイル | `Logger.vb:46-60` |
| 行の形式 | `yyyy/MM/dd HH:mm:ss <メッセージ>`（ローカル時刻。ログレベルの区別はない） | `Logger.vb:62-63` |
| 書込み方式 | 呼出しごとに `File.AppendAllText(logFile, line & Environment.NewLine)`（エンコーディングは指定しない＝.NETの既定） | `Logger.vb:65-68` |
| コンソール | 同じ行を `Console.WriteLine`（`Console.OutputEncoding` は設定しない） | `Logger.vb:70` |
| 初期化 | Windowsのときだけ、コンソールのQuickEditを無効にする（`GetStdHandle(-10)` → `GetConsoleMode` → `SetConsoleMode(handle, (mode Or &H80) And Not &H40)`） | `Logger.vb:26-41` |
| ローテーション・削除・保持期間 | なし（Q-07） | — |
| 排他制御 | なし。同じ配布セットを同時に実行したときの影響は未検証（Q-19） | `Logger.vb` |
| 書込み失敗時 | `Write` に `Try/Catch` はなく、例外は呼出し元へ伝播する。`Main` の `Catch` 内のログ出力（`Program.vb:53-54`）も保護されていない | `Logger.vb:43-72` |
| 秘密情報 | APIキーを `Logger.Write` へ渡す箇所はなく、ログ・画面・キャッシュにAPIキーは出力されない | `ToolSettings.vb:14,168-172`、`Program.vb:33` |

出力内容（原文または要約）：

| 区分 | 出力内容 | 出力タイミング | 根拠 |
| --- | --- | --- | --- |
| 開始・設定 | `処理開始`、`設定ファイル: <パス>`、`入力先: <パス>`、`出力先 (国立): <ファイル>`、`出力先 (私学): <ファイル>` | `Main` で設定を読み込んだ直後 | `Program.vb:22-27` |
| APIキー | 保存済みAPIキーを復号できない旨の警告（環境変数で取得を試み、失敗時は取得済み一覧を使う旨を含む） | 復号に失敗したとき | `Program.vb:33` |
| 動作確認モード | `動作確認モード: 50シートで読込終了` | `ENABLE_SHEET_LIMIT` が `True` のとき | `Program.vb:40` |
| Wikiの取得 | `ユーザー識別ID取得完了: <URL> / 有効行 n件`、`Redmine取得失敗: <URL> / <メッセージ>。設定ツールのAPIキー・参照権限・接続状態を確認してください。`、`このプロセスで取得済みのユーザー識別ID一覧を使用します。`、`保存済みのユーザー識別ID一覧を使用します: <キャッシュ>`、`ユーザー識別ID一覧の保存に失敗しました。…`、`ユーザー識別ID使用元: <取得済み一覧\|Redmineの最新一覧> / 取得日時(UTC) / 名称・別名 n件`、`保存済みユーザー識別ID解析完了: …` | 取得の成功・失敗、キャッシュの使用・保存の各時点 | `UserIdentifierMap.vb:75,79-80,85,89,106,110,145` |
| 法人の照合 | `ユーザー識別ID要確認: <名称> (該当するIDなし…)` | Wikiの名称に一致しない法人名ごとに1回 | `UserIdentifierMap.vb:265` |
| 出力の開始・終了 | `Excel出力開始`、`Excel出力終了` | `ExportBatches` の開始時・終了時（`Finally`） | `ExcelExporter.vb:24,124` |
| 出力の経過 | `空明細・重複明細を出力対象外: n件`、`区分未判定のため出力対象外: <法人名> / n件`、`区分別出力: <区分> / <法人名> / n件`、`大学単位で出力: <法人名> / n件`、`SaveAs終了: <区分> / <パス> / n件` | バッチの書込みごと、保存ごと | `ExcelExporter.vb:69,72,83,90,175` |
| ファイル単位の取込 | `処理開始 : <ファイル名>`、`重複明細を除外: <ファイル名> / n件`、`スキップ: <ファイル名> / <理由>`、`読込失敗 : <ファイル名>`＋例外メッセージ、`Open失敗:<パス>`＋例外メッセージ、`読込失敗:<パス>`＋`ex.ToString()` | ファイルごと | `ExcelImporter.vb:57,74,88-90,119,165-172,252-259` |
| シート単位の取込 | `<シート名> をスキップ 理由=除外キーワード=<語>`、`<シート名> をスキップ 理由=年度を判定できません`、`<シート名> をスキップ 理由=項番列を判定できません`、`シート:<シート名>`、`フィルター解除（一時コピー）: <シート名>`、`シート読込上限到達:n シート`、進捗 `<ファイル名> : <シート名> : <行>行`（1,000行ごと） | シートごと | `ExcelImporter.vb:193,204,209-212,216,233,331,389` |
| スキップレポート | `取込スキップレポート出力: <パス> / nファイル` | CSVの出力後 | `ImportSkipReport.vb:48` |
| 完了 | `Excel出力完了` | `Main` の正常終了時 | `Program.vb:49` |
| 異常終了 | `エラー発生`、`ex.ToString()`（例外の文字列。スタックトレースを含む） | `Main` の `Catch`。終了コードは1 | `Program.vb:53-54` |

画面（利用者への通知）：

| コンポーネント | 方法と内容 | 根拠 |
| --- | --- | --- |
| Integrator | コンソール（ログと同じ行）。`--pause` が付き標準入力がリダイレクトされていないときだけ、「結果を確認したら、何かキーを押して閉じてください。」を表示して1キーを待つ。`MessageBox` は使わない | `Logger.vb:70`、`Program.vb:60-63` |
| 設定ツール | `MessageBox`：設定の読込失敗（警告）、入力フォルダー未確認の保存確認（はい／いいえ）、保存失敗（エラー）、手順書が開けない（警告）、未保存のまま閉じる確認（はい／いいえ）、表記ゆれリストの検証エラー（警告）。画面内のラベル（保存状態・APIキー状態・出力ファイル名のプレビュー） | `Settings/SettingsForm.vb:98,205,223,241,246`、`Settings/FileOverridesForm.vb:79` |
| ランチャー | `MessageBox`：「The application could not be started.」＋例外メッセージ（終了コード1） | `build/Launcher.cs:35-40` |

スキップ理由は、ログとは別に取込スキップレポート（CSV）にも記録される（理由の原文は第9.5節）。

### 8.4 初回DB登録スクリプト

根拠は `REG/<ファイル名>:行`（第4.7節）。3本ともログ出力の仕組み（`logging`・ログファイル）はない。

| 出力先 | 出力内容 | 出力タイミング | 根拠 |
| --- | --- | --- | --- |
| 標準出力 | `inspect`：分析結果（JSON、インデント2、UTF-8） | 分析の完了後に1回 | `inspect_customization_excel.py:413` |
| 標準出力 | `import`：ドライランは `{"mode": "dry_run", …計画}`、`--apply` は実行記録（`committed`・`verified_persistent`・コミット時刻・ヘッダ件数の前後・`body_id` の範囲など）のJSON | ドライランの完了後、または再検証の完了後に1回 | `import_customization_excel.py:416,477` |
| 標準出力 | `export`：`{"report": <出力先>, "sheets": {シート名: 行数}, "verified_text_cells": n, "formula_cells": 0}` | xlsxの出力・再検証の完了後に1回 | `export_import_report.py:224-229` |
| 標準エラー出力 | 例外のトレースバック（Pythonの既定。スクリプトは捕捉しない） | 検査の失敗など、例外が発生したとき | 第9.6節 |
| 実行記録・計画のJSON | 計画（`excel_import_plan.json`）、登録前のヘッダ全行・スキーマ（`headers_before_excel_import.json`・`schema_before_excel_import.json`）、実行記録（`excel_import_receipt.json`） | 計画の作成後、登録の直前、コミット後とその再検証後（実行記録は2回書き込む） | `import_customization_excel.py:413,418-419,469,475` |
| CSV・xlsx | 未登録行・完全同一行の統合・開発工数の保留（CSV）、それらをまとめた結果xlsx | ドライランと `--apply` の完了後 | `import_customization_excel.py:305-368`、`export_import_report.py:98-229` |

- `inspect`・`import` は標準出力をUTF-8に設定する（`sys.stdout.reconfigure(encoding="utf-8")`。`inspect_customization_excel.py:358`、`import_customization_excel.py:481`）。`export` は設定しない。
- パスワード・接続文字列は出力しない。ただし実行記録・計画のJSONと標準出力には、統合版の共有フォルダー上のパスとSHA-256、法人名・法人識別子が含まれる（`import_customization_excel.py:400-411`）。
- ログの保持・削除・ローテーションを定めるコードはない（Q-07）。

### 8.5 IIS・DBサーバー

IISのアクセスログ・エラーログ、PostgreSQLのサーバーログについて、ソースに出力先・設定の記載はない（Q-08）。

---

## 9. エラー処理方針

### 9.1 例外処理

#### 9.1.1 Webアプリ（サーバー側）

- すべてのRoute Handlerは、処理全体を `try { … } catch (error: unknown) { return apiFailure(error); }` で囲む。エラーの応答への変換は `apiFailure`（`lib/api.server.ts:17-31`）の1か所に集約されている。
- 応答の形式は JSON `{ "error": "<日本語のメッセージ>" }`。`AuthError` の場合だけ `code` が付く。成功・失敗とも `Cache-Control: no-store`。
- 想定外の例外（DB例外を含む）の内容は応答に出さず、固定メッセージの503で返す。ログに出すのは例外名とエラーコードだけ（第8.1節）。
- DBの処理に失敗した場合に、ダミーデータを返したり成功扱いにしたりする経路はない（例外は `apiFailure` で503になる）。
- Next.jsの内部制御用の例外は、`apiFailure` の先頭の `unstable_rethrow(error)`（18行）で再送出し、握りつぶさない。

| 例外・条件 | 発生箇所 | HTTP | 応答の `error` | `code` |
| --- | --- | --- | --- | --- |
| `InputError`（状態コードは送出箇所で指定、既定400） | 入力検証、版の不一致、重複、権限以外の業務ルール違反など | 400・403・404・409・413・415・429 | 例外のメッセージ | なし |
| `AuthError` | 未ログイン・期限切れ・ログイン失敗（401）、権限なし・初期パスワード未変更（403） | 401・403 | 例外のメッセージ | `UNAUTHENTICATED`・`FORBIDDEN`・`PASSWORD_CHANGE_REQUIRED` |
| `SyntaxError`（`JSON.parse`） | `mutationInput` | 400 | 「JSONの形式が不正です。」 | なし |
| pgエラー `23505`（一意制約違反） | DB | 409 | 「同じコードのデータがすでに登録されています。再取得してください。」 | なし |
| `DatabaseConfigurationError` | `getDatabasePool` | 503 | 「サーバーのDB接続設定を利用できません。管理者に確認してください。」 | なし |
| pgエラー `42P01`（テーブルなし） | DB | 503 | 「必要なDBテーブルがありません。履歴・担当者・認証用テーブル追加SQLの適用状況を確認してください。」 | なし |
| pgエラー `55P03`（ロック待ち超過） | DB | 503 | 「ほかの操作がデータを更新中です。少し待ってから再実行してください。」 | なし |
| 上記以外のすべての例外 | — | 503 | 「Cus一覧DBの処理に失敗しました。接続設定・ネットワークを確認して再実行してください。」 | なし |

- 状態コードの使い分け（ソースで使われているもの）：400（形式不正）、401（未ログイン・期限切れ・認証失敗）、403（権限なし・初期パスワード未変更・書込み元の不一致・HTTPS要求）、404（対象なし）、405（`/api/corporations` の `POST`・`PUT`・`DELETE`）、409（版の不一致・重複・区分値の無効・最後の管理者の保護など）、413（本文が大きすぎる）、415（JSON以外）、429（パスワード処理の同時実行が上限の4件を超過）、503（AD接続・DB関連・想定外）。API一覧の旧スナップショットと異なる経路は0.4・0.5節を参照する。
- ログイン失敗の応答文言は、ログオンID不明・パスワード不一致・担当者無効・ログイン停止中のいずれも同じ固定文言である（`auth.server.ts:12,89`）。

#### 9.1.2 Webアプリ（画面側）

| 状況 | 画面の処理 | 根拠 |
| --- | --- | --- |
| 通信の失敗 | `Error("CustomizeManagerのサーバーに接続できません。起動状況を確認して再実行してください。")`。リクエストの中断（`abort`）による失敗は元の例外をそのまま送出し、画面には出さない | `lib/client-api.ts:3-7` |
| 応答がJSONでない | `Error("サーバーから正しい応答を取得できませんでした。（HTTP <状態コード>）")` | `lib/client-api.ts:9-10` |
| 非2xxの応答 | `ApiError`（メッセージは `data.error`、なければ「処理に失敗しました。（HTTP <状態コード>）」） | `lib/client-api.ts:12-17` |
| 401（ログイン・セッション確認のURL以外） | `customize-session-invalid` イベントを発行し、`page.tsx` が `clearLogin` で未保存の変更を確認なしで破棄してログイン画面へ戻す。セッション期限タイマー（`session_expires_at`）でも同様に自動で戻す | `lib/client-api.ts:15-16`、`page.tsx:100-102,114-122` |
| 409・403・その他 | 専用の分岐はなく、サーバーのメッセージを表示する。保存の失敗では、下書き（入力内容）とダイアログを保持し、メッセージの末尾に「入力内容は保持しています。」を付ける | `page.tsx:214,386`、`components/master-maintenance.tsx:99`、`components/staff-maintenance.tsx:174` |
| 表示先 | `role="alert"` の領域（検索・詳細・保存・履歴・メタデータ取得・各ダイアログ）。通知（成功）は `role="status"` のトースト（6秒で消去） | UI解析（6.2節） |
| 再試行 | 自動の再試行はない。手動の「再取得」ボタン（メタデータ・検索結果・履歴・担当者一覧）と、利用者の再操作 | `page.tsx:298,302,406`、`staff-maintenance.tsx:111-113` |
| 二重実行の防止 | `busy`・`saving` などのフラグと `disabled` | `login-form.tsx:38`、`page.tsx:197` ほか |
| 例外の境界 | `error.tsx`・`global-error.tsx`・`ErrorBoundary` はない。非同期処理ごとに `try/catch` する | UI解析（6.1節） |

### 9.2 入力チェック

入力は次の5層で検査する。

| 層 | 内容 | 根拠 |
| --- | --- | --- |
| ① ブラウザー | HTML属性（`required`・`maxLength`・`pattern`・`min`・`max`・`step`・`type`）による制限。編集フォームは `noValidate` とし、保存時にJavaScriptで無効な入力欄を探して該当タブへ移動し `reportValidity()` を呼ぶ。変更した項目だけを抽出して送る（`changes()`）。ログオンIDの保存値は `^[A-Za-z0-9_.@-]{1,30}$` で検査 | `page.tsx:39-48,364-374`、`login-form.tsx:11` |
| ② 受信 | `mutationInput`：`Content-Type` が `application/json`（415）、`validateWriteOrigin`（`Origin` が `Host` と一致しない、または `Sec-Fetch-Site: cross-site` は403）、本文サイズ（413）、UTF-8、JSON構文 | `lib/api.server.ts:33-63`、`lib/customizations.ts:238-250` |
| ③ 形式・許可項目 | `parse*` 関数：許可されたキーだけを受け付ける（`onlyKeys`）、型・文字数（コードポイント数）・NUL文字、形式（年度・工数・日付・コード・ID・メール）、列挙値（権限・状態・製品区分）、更新できる項目（`editable: true`）、必須項目、検索項目のID（`SEARCH_FIELDS` に存在すること） | `lib/customizations.ts:252-394`、`lib/staff.ts:70-178` |
| ④ 業務ルール | DBを参照して検査する：存在（404）、版の一致（409）、区分値が `m_kbn` で有効（409）、重複（409）、使用中の区分コードを無効にしない、固定区分を追加しない、最後の有効な管理者を無効化・権限変更・期間外にしない、自動採番の範囲 | `updateRecord`・`validateMasters`・`saveMaster`・`saveStaff`・`insertStaff` |
| ⑤ DB制約 | 主キー・一意・CHECK・外部キー。`database/` のSQLで定義されるもの（履歴・担当者・セッション）は第7.3節。基本3表の制約は実DB（system-overview.md 第7章）で、DDLはソースにない（Q-02） | `db/*.sql` |

主な上限・形式：

| 項目 | 規則 | 根拠 |
| --- | --- | --- |
| 本文サイズ | 既定512KB。ログイン・ログアウト・パスワード変更・担当者のパスワード再設定・停止解除は4KB、担当者の追加・編集は16KB | `lib/api.server.ts:33`、各 `route.ts` |
| 検索 | 追加条件20件以内、`filters` のJSONは30,000文字以内、検索値は1000文字以内、`page` は1〜6桁の整数、`pageSize` は10・25・50・100 | `lib/customizations.ts:327-373` |
| 法人・明細の特定 | 法人識別子20文字以内、ボディIDは1以上の整数（`bigint` の範囲内）、製品区分は `1`・`2`、版は数字1〜10桁 | `lib/customizations.ts:272-292` |
| 明細・ヘッダの項目 | 項目定義の `maxLength`（既定100）。年度は西暦4桁、工数は0以上99999999.99以下で小数点以下2桁まで、備考は100,000文字、検索用メモは1,000文字 | `lib/customizations.ts:14-104,294-312` |
| ログオンID | 30文字以内、`^[a-z0-9_.@-]+$`（小文字にして照合・保存） | `lib/staff.ts:118-124,140-165` |
| 担当者 | 担当者コード10文字以内（`^[A-Za-z0-9_-]+$`、空なら自動採番）、担当者名100文字以内で空白のみ不可、メールは254文字以内の形式検査、有効期間終了日は開始日以降、版は正の整数（`bigint` の範囲内） | `lib/staff.ts:126-165` |
| パスワード | 5〜128文字（NFC正規化後の文字数）、孤立サロゲート・空白のみは不可。ログイン時は1文字以上（長さ検査は緩い）。新しいパスワードは確認入力と一致し、現在のパスワードと異なること | `lib/staff.ts:101-116`、`lib/auth.server.ts:130` |
| 区分マスタ | 区分種別コード30文字以内・コード20文字以内（ともに `[A-Za-z0-9_-]+`）・名称100文字以内、表示順は0〜99999、状態は `0`・`1`。固定区分（`0002`・`0011`・`0012`・`0014`）への追加は不可 | `lib/customizations.ts:375-394` |
| セッショントークン | 43文字のbase64url | `lib/password.server.ts:36-38` |

### 9.3 トランザクション管理

| 項目 | 方式 | 根拠 |
| --- | --- | --- |
| 書込みの実行 | `inTransaction`：プールから接続を取得 → `BEGIN` → `SET LOCAL lock_timeout = '5s'` → 処理 → `COMMIT`。例外時は `ROLLBACK` してから例外を再送出し、`ROLLBACK` 自体が失敗した場合は名前をログに出す。最後に必ず接続を解放する | `lib/customizations-db.server.ts:64-79` |
| 読取り | トランザクションを使わず、プールで単発のSQLを実行する（検索・詳細取得・メタデータ・履歴・区分マスタ一覧・セッション確認） | `searchRecords`・`getRecord`・`getMetadata`・`getHistory`・`getMasters` |
| 更新と履歴 | 履歴の `INSERT` は更新と同じトランザクション内で行う（どちらかが失敗すれば全体を巻き戻す） | `updateRecord`・`saveMaster`・`saveStaff` |
| 法人・明細の競合検出 | ヘッダ（と明細）を `FOR UPDATE` で行ロックした上で、取得時の `xmin`（版）と比較する楽観ロック。不一致は409 | `lib/customizations-db.server.ts:239-253` |
| 区分値の参照 | 更新する区分値は、`m_kbn` の該当行を `FOR SHARE` で確認する | `lib/customizations-db.server.ts:224-235` |
| 区分マスタの更新 | 区分種別ごとのアドバイザリートランザクションロック＋対象行 `FOR UPDATE`＋`xmin` の版比較 | `lib/customizations-db.server.ts:314-365` |
| 担当者の更新 | 担当者管理全体のアドバイザリートランザクションロック（`CustomizeManager:staff-management`）＋対象行 `FOR UPDATE`＋`record_version` の版比較。ログイン失敗の回数は `record_version` を変えない | `lib/staff-db.server.ts:30-32,102-139` |
| セッションの再検証 | 更新系は、トランザクションの外と中の2回検証する。中では担当者行を `FOR SHARE OF t` でロックする（権限変更・無効化との競合を防ぐ） | `lib/auth.server.ts:93-105`、各 `route.ts` |
| ログイン | `m_tanto` の行を `FOR UPDATE` で取得。パスワード不一致の失敗回数はコミットされてから認証エラーを返す（失敗を戻り値で返し、トランザクションをコミットした後に例外を送出） | `lib/auth.server.ts:34-91` |
| パスワード処理の同時実行 | プロセス内のカウンターで同時4件まで。超過は429 | `lib/auth.server.ts:14,79-84` |
| タイムアウト | ロック待ち5秒（`SET LOCAL lock_timeout`）、SQL実行15秒（`statement_timeout`）、接続取得5秒（`connectionTimeoutMillis`）。ロック待ちの超過（`55P03`）は503の専用メッセージ | `lib/customizations-db.server.ts:54-55,68`、`lib/api.server.ts:26-29` |
| 分離レベル | コードでは指定しない（接続の既定値。要確認：Q-09） | `inTransaction` |
| テスト | DBを使うテストは `BEGIN` 後に `ROLLBACK` で後片付けする。`auth-http` は担当者を `COMMIT` で作成し、終了時に `DELETE` してから `COMMIT` する | tests |
| DB移行SQL | 第7.3節 | `db/*.sql` |

### 9.4 配布・サーバー操作のエラー処理

- 方針：例外は上位へ伝播させ、最上位で `process.exitCode = 1` にする（ビルド：`配布処理エラー: …`、サーバー操作：`<メッセージ>`、常駐：`<メッセージ>`）。後始末は `finally` で行う。メッセージは日本語で、原因と対処を含むものが多い。`cause` を付与するが、ログに書くのは `error.stack ?? error.message` だけである（`cause` を別に出力するコードはない）。
- 検証してから反映する：配布物は、`verifyPackage`（`files.mjs:74-91`）で、識別（`application`・`version`）、`deployment-manifest.json` との完全一致、環境設定ファイル（`.env*`・`app.env` など）の混入、リンクの残存、特殊ファイル、必須ファイル、OS・CPU・Node.jsの主版数の一致を検査する。

| 場面 | 失敗時の動作 | 根拠 |
| --- | --- | --- |
| ビルド（`build-deployment.mjs`） | 新しいZIPを出力しない。子プロセスを停止し、`.partial` と作業フォルダー（`stage`）を削除、ロックを解放する。出力済みのZIPがある状態で後処理だけが失敗した場合は、その旨を表示する。中断（`SIGINT`・`SIGTERM`）も同じ後始末 | `build-deployment.mjs:242-249,302-321` |
| 更新（`updateApplication`） | 次の表のとおり | `manage-server.mjs:85-117` |
| 起動（`startApplication`） | 失敗したら必ず `stopApplication` してから再送出する（「既に起動中」で公開URLの確認に失敗した場合も停止される） | `manage-server.mjs:157-160` |
| 常駐プロセス（`runServer`） | 例外を `server.log` に記録して再送出し、`finally` で子プロセスを停止して `server.log` を閉じる。子の終了コードが0以外なら例外 | `server.mjs:333-339` |
| 更新時の確認（`smokePackage`） | 失敗メッセージに子の標準エラー出力の末尾（最大12,000文字）を連結して再送出。`finally` で子を停止（最大10秒待機） | `server.mjs:163-170` |
| 設定・状態の読込み（`readJson`） | `optional` 指定で `ENOENT` のときだけ `null`。それ以外（構文エラー含む）は再送出。`optional` でない読込み（`installation.json`・`server.json`・`app\deployment-info.json`）の欠落は `ENOENT` の生メッセージで失敗する | `files.mjs:47-53` |

更新の巻き戻し（`updateApplication` の失敗時）：

| 失敗した時点 | 動作 |
| --- | --- |
| 共通 | `更新失敗: <メッセージ>` を操作ログへ出力 |
| 差替え前（`promoted = false`）で旧アプリの退避先（`backup`）が決まっている | `backup` を `app` へ戻し、起動中だった場合は再起動して「旧バージョンへ戻しました。」 |
| 差替え前で `backup` がなく、起動中だった旧アプリが停止している | 旧アプリを再起動する |
| 差替え後（`promoted = true`）で `backup` がある | アプリを停止 → 失敗した `app` を `backups\failed_<16桁hex>` へ退避 → `backup` を `app` へ戻す → タスクを再登録（`configureTask`）→ 起動中だった場合は再起動 |
| 差替え後で `backup` がない（初回） | タスクが元々なかった場合だけ `removeTask`。失敗した配布物は `backups` に残す |
| 巻き戻し自体の失敗 | 「更新と旧版への復元に失敗しました。手動確認が必要です。」＋元の原因と巻き戻しの原因を送出 |
| 巻き戻さないもの | `installation.json`、IIS設定と `iis\web.config`、ACL、`<home>` 直下の `Start-App.cmd`・`Stop-App.cmd`、旧版の `process.json`。巻き戻し時に `configureIis` は呼ばない（`configureTask` のみ） |
| 注意（コード上の挙動） | `backup` は `rename(app, backup)` の**前**に代入される（`manage-server.mjs:72-73`）。この `rename` 自体が失敗すると、まだ存在しない `backup` からの `rename(backup, app)` を試み（107行）、これが失敗するとその例外が送出されて、再起動と「旧バージョンへ戻しました。」には到達しない。元の原因は `更新失敗:` として操作ログに残る |

排他制御・待機・プロセス識別：

| 項目 | 方式 | 根拠 |
| --- | --- | --- |
| update・start・stop の同時実行 | 名前付きパイプ `\\.\pipe\CustomizeManagerOperations_<配置先パスの小文字のSHA-256先頭20桁>` に `listen` できなければ「別の更新・起動・停止処理が動いています。」。管理者確認の後（昇格した子プロセス側）で取得する。`runServer` は使わない | `manage-server.mjs:18-26,133-139` |
| ビルドの同時実行 | 名前付きパイプ `\\.\pipe\CustomizeManagerDeployment_<20桁>` | `build-deployment.mjs:33-44` |
| タスクの多重起動・常駐の二重起動 | タスク設定 `-MultipleInstances IgnoreNew`、`ownedProcesses` が空でなければ起動しない | `windows.mjs:76`、`server.mjs:309` |
| 待機・タイムアウト | HTTP要求は無通信10秒。起動待機は60秒（300ms間隔）、ビルド検証の起動待機は60秒（250ms間隔）、起動後のプロセス追跡・停止確認は各10秒（200ms間隔）。PowerShell・`npm run build` には期限なし | `server.mjs:64,114,123,266,290`、`build-deployment.mjs:145,213` |
| ポート確認 | `127.0.0.1:<port>` に `listen` して使用中でないことを確認（update の停止中・start・`runServer`）。使用中なら「<port>番が別のプロセスで使用中です。…既存プロセスは自動停止しません。」 | `server.mjs:101-111` |
| 自アプリのプロセスだけを操作 | `runtime\process.json` の `root`・`child` を、現在のプロセスの `created`・`executable`・`commandLine` と完全一致で照合した場合だけ「所有」と判定する。停止時にもPowerShellで再照合し、不一致は停止しない。タスクは、`Execute`・`Arguments`・実行ユーザー（`LOCAL SERVICE` の4表記）が一致する場合だけ自アプリのものと判定する。ビルドの子プロセス停止は、親PIDが自プロセスの子孫に限る | `server.mjs:44-52,128-137,173-192`、`windows.mjs:22-33`、`build-deployment.mjs:46-88` |

### 9.5 取込ツール

根拠は、第4.6節の凡例に従う。取込ツールはDBを使わないため、トランザクション管理に相当するものはファイルの更新方法（下記）だけである。

#### 9.5.1 例外処理の方針

- 例外の扱いは3段階である：①**ファイル単位**：Excelの読込み・出力のコールバックで発生した例外はファイル単位で捕捉し、ログとスキップ理由に記録して次のファイルへ進む（終了コードは0のまま。`ExcelImporter.vb:86-93`）。②**全体**：`Main` の `Catch` でログを2行出し、終了コードを1にする（再スローしない。`Program.vb:51-56`）。③**`Logger` の失敗**：捕捉せず、呼出し元へ伝播する（`Logger.vb:43-72`）。
- リトライ・待機の処理はない（`Retry`・`Sleep`・`Thread` を検索して該当なし）。`Mutex`・`SyncLock`・`Parallel`・`Async` もなく、単一スレッドで動く。
- 例外の通知：Integratorはコンソールとログ（終了コード0／1）、設定ツールは `MessageBox` と画面内のラベル、ランチャーは `MessageBox`。スキップ理由はCSVにも出力する。

| 場所 | 捕捉する例外 | 処理 | 根拠 |
| --- | --- | --- | --- |
| `Main`（Integrator） | `CryptographicException`（APIキーの復号） | 警告をログに出し、環境変数のAPIキーで継続 | `Program.vb:32-35` |
| `Main`（Integrator） | `Exception`（全体） | ログ2行（`エラー発生`・`ex.ToString()`）、終了コード1。再スローなし | `Program.vb:51-56` |
| `ImportFolderStreaming` | `Exception`（ファイル単位） | ログ2行、`MarkSkipped("読込・取込失敗: …")`、次のファイルへ。出力側コールバック（`batchCompleted`）の例外も同じ `Try` 内で捕捉する | `ExcelImporter.vb:86-93` |
| `ImportFile`（Open） | `Exception` | `failureReason` を設定、ログ、`ImportFile = False`（`Finally` は実行） | `ExcelImporter.vb:162-177` |
| `ImportFile`（ファイル全体） | `Exception` | `failureReason` を設定、ログ（`ex.ToString()`）。**再スローしない**。それまでに取得した明細は保持して返し、以降のシートは読まない | `ExcelImporter.vb:249-259` |
| 日付の変換 | `ArgumentException`（`FromOADate`） | 変換前の値をTrimした文字列で返す | `ExcelImporter.vb:803-805` |
| `RefreshFromRedmine`（取得） | `Exception` | ログのうえ、同一プロセスの前回結果 → 保存済みキャッシュの順に使用。どちらもなければ `InvalidOperationException`（取得失敗とキャッシュ失敗の `AggregateException` を内包） | `UserIdentifierMap.vb:78-97` |
| `RefreshFromRedmine`（キャッシュ読込） | `Exception` | `AggregateException` を内包した `InvalidOperationException` に包んで再スロー | `UserIdentifierMap.vb:90-95` |
| `RefreshFromRedmine`（キャッシュ保存） | `Exception` | ログのみ（処理は継続） | `UserIdentifierMap.vb:105-107` |
| `UserSecretProtector` | 条件付き（`FormatException`・`CryptographicException`・`DecoderFallbackException`） | `CryptographicException`（「保存済みAPIキーを復号できません。…」）に変換して再スロー | `UserSecretProtector.vb:53-54` |
| 設定ツール | `Exception`（設定の読込み・保存・手順書を開く） | 既定値で表示して警告、または `MessageBox`（保存失敗はエラー） | `Settings/SettingsForm.vb:96-100,221-224,240-242`、`Settings/FileOverridesForm.vb:78-80` |
| ランチャー | `Exception` | `MessageBox`、終了コード1 | `build/Launcher.cs:35-40` |

#### 9.5.2 Excel／COMの後始末

| 場所 | 内容 | 根拠 |
| --- | --- | --- |
| 入力側（シート） | シートごとに `Finally` で `ReleaseComObject`。`worksheets` コレクションは正常終了時だけ解放する（`Finally` の外） | `ExcelImporter.vb:239-247` |
| 入力側（ブック・アプリ） | `Finally` で `wb.Close(False)` → `ReleaseComObject(wb)`、`app.Quit()` → `ReleaseComObject(app)`、`GC.Collect()`・`GC.WaitForPendingFinalizers()`。**入れ子の `Try/Finally` ではない**ため、`wb.Close` が例外を投げた場合は、後続の `app.Quit` が実行されない構造である | `ExcelImporter.vb:261-282` |
| 入力側（ヘルパー） | `GetDataBounds`・`GetLastItemRow`・`GetWorksheetRange`・`ReadRangeValues` は、`Finally` で `Range` を解放する | `ExcelImporter.vb:409-413,423-426,445-449,463-465` |
| 出力側 | `Finally` の中を**入れ子の `Try/Finally`** にして、シート → ブック（`Close(False)` → 解放）→ アプリ（`Quit` → 解放）の順に解放し、その後 `GC.Collect()`・`WaitForPendingFinalizers()`。`ws.Cells(…)` が返す一時的なCOMオブジェクトは個別には解放していない | `ExcelExporter.vb:95-126,58,168-170,201,223` |
| 一時コピー | 削除しない（Q-20） | `ExcelImporter.vb:123-134` |
| 起動時の設定 | 出力用・入力用とも `Visible`・`DisplayAlerts`・`ScreenUpdating`・`EnableEvents` を `False`、`PrintCommunication` を `False` にして、**元に戻さない**。入力用はさらに `AskToUpdateLinks`・`UserControl`・`Interactive` を `False` にする | `ExcelExporter.vb:35-39`、`ExcelImporter.vb:138-145` |

#### 9.5.3 入力チェック

| 対象 | チェック | 不合格時 | 根拠 |
| --- | --- | --- | --- |
| 引数 | 0個または2個（`--pause` を除く） | `ArgumentException`（「引数は入力フォルダーと出力ファイルの2つを指定してください。通常は設定ツールで保存後、引数なしで実行します。」） | `ToolSettings.vb:112-117` |
| 入力・出力フォルダー | 空白でないこと・絶対パス | `ArgumentException` | `ToolSettings.vb:85-90` |
| 入力フォルダーの存在 | Integratorに明示的な確認はなく、`Directory.GetFiles` が例外になる。設定ツールは存在を確認し、なければ確認ダイアログ（「このまま設定だけ保存しますか？」） | 例外 → 終了コード1。設定ツールは「いいえ」で保存を中止 | `ImportSkipReport.vb:14`、`Settings/SettingsForm.vb:204-205` |
| 出力ファイル名 | 第7.2.4項 | `ArgumentException` | `ToolSettings.vb:91-98` |
| 入出力が同一フォルダーのときの上書き防止 | 基準名が `^\d+.*カスタマイズ一覧\.xlsx$` に一致しないこと | 「入力ファイルを上書きしないよう、出力先かファイル名を変更してください。」 | `ToolSettings.vb:99-104` |
| 入力ファイルの拡張子 | `.xls`・`.xlsx` | スキップ（理由は第9.5.5項） | `ExcelImporter.vb:40-45` |
| ファイル名 | `IsTargetFile` に一致、または表記ゆれリストに登録済み | スキップ | `ExcelImporter.vb:47-50` |
| 国立・私学の区分 | 判定できること | スキップ（Excelを開く前） | `ExcelImporter.vb:117-121` |
| シート・年度・見出し行・項番列 | 第6.1.3項 | ログのみ（見出し行が見つからないシートは、ログも出さずスキップ） | `ExcelImporter.vb` |
| 明細行 | 項番に値があり、項番の右側にも値があり、出力13項目のいずれかに値がある | 行を採用しない | `ImportRowFilter.vb`、`RecordOutputFilter.vb` |
| APIキー | 制御文字を含まないこと | `ArgumentException` | `ToolSettings.vb:169-171` |
| Wikiの本文 | 空白でない・有効行が1件以上・列見出しが特定できること | `FormatException`（取得失敗として扱われ、前回結果・キャッシュへ切り替わる） | `UserIdentifierMap.vb:66-73,173` |

#### 9.5.4 ファイルの更新方法（トランザクションに相当するもの）

| 対象 | 方式 | 根拠 |
| --- | --- | --- |
| 設定ファイル `settings.json` | 検証 → 一時ファイルへ書込み → `File.Move(…, True)` で置換 → `Finally` で一時ファイルを削除 | `ToolSettings.vb:69-80` |
| キャッシュ `user-identifiers.json` | 同上（Wikiの2ページとも成功したときだけ更新。2ページ目の失敗で、1ページ目の結果も破棄する） | `UserIdentifierMap.vb:78-123` |
| 統合版 `*_国立.xlsx`・`*_私学.xlsx` | 取込の間はメモリ上のブックに追記し、全ファイルの取込後に区分ごとに `SaveAs` する。既存ファイルは上書き（`DisplayAlerts = False`）。退避・バックアップ・リネーム・旧ファイルの削除はない。0件でも見出しだけで保存する | `ExcelExporter.vb:48-63,87-91`、`Program.vb:20` |
| スキップレポート | `StreamWriter(reportPath, False, UTF8(BOMあり))` で上書き（一時ファイルを経由しない） | `ImportSkipReport.vb:40` |
| ログ | 追記のみ | `Logger.vb:65-68` |
| 入力ブック | 読取り専用で開き、入力ブック自体は変更しない（フィルターの解除は一時コピー上で行う） | `ExcelImporter.vb:123-134,214-217` |

#### 9.5.5 スキップレポートに出力される理由（原文）

| 理由 | 出所 |
| --- | --- |
| `未処理`（初期値。取込処理中に上書きされなかったもの） | `ImportSkipReport.vb:16` |
| `未対応のExcel形式（対応形式: .xls / .xlsx）` | `ExcelImporter.vb:43` |
| `ファイル名が取込対象の規則に一致せず、表記ゆれリストにも未登録` | `ExcelImporter.vb:48` |
| `シート読込上限に到達したため未処理` | `ExcelImporter.vb:53` |
| `全明細が取込済みの明細と重複（法人・年度・項番・出力内容が一致）` | `ExcelImporter.vb:75` |
| `取込可能な明細なし（対象シート・年度・見出し・明細の条件を確認してください）` | `ExcelImporter.vb:82-83` |
| `読込・取込失敗: <例外メッセージ>` | `ExcelImporter.vb:91` |
| `大学区分を判定できないため取込対象外（表記ゆれリストのID・ユーザ名・区分を確認してください）` | `ExcelImporter.vb:118` |
| `Excelを開けませんでした: <例外メッセージ>` | `ExcelImporter.vb:164` |
| `読込失敗: <例外メッセージ>` | `ExcelImporter.vb:251` |

- 取込済みかどうかは、ファイル名だけで判定する（パスは見ない。`ImportSkipReport.vb:33,43`）。1件以上の明細が取り込まれたファイルは、一部のシートで失敗していてもCSVに載らない。

取込ツールのその他の実装上の特記事項は、第6.1.5項に記載する。

### 9.6 初回DB登録スクリプト

根拠は `REG/<ファイル名>:行`（第4.7節）。

**方針**：検査に反したら、その場で `ValueError` を送出して処理を止める（異常を許容して続行する経路や、リトライはない）。`try/except` は、`inspect_customization_excel.py` の値の分類（日付・工数の変換、173-175・181-183・195-205行）にだけあり、変換に失敗した値を分類名（`invalid_serial`・`invalid_calendar_date`・`invalid_numeric`）として返す。`ValueError` を捕捉する箇所はほかになく、トレースバックが標準エラー出力へ出て、プロセスは異常終了する（Pythonの既定の動作）。メッセージはすべて英語である。

| 区分 | 検査（不合格時は `ValueError`） | 根拠 |
| --- | --- | --- |
| 接続設定 | `backend\.env` の `DB_HOST`・`DB_PORT`・`DB_NAME`・`DB_USER`・`DB_PASSWORD`・`DB_SSLMODE` のいずれかが空。接続先ホストとDB名が、確認済みの値と異なる | `import_customization_excel.py:44-52`、`inspect_customization_excel.py:364-369` |
| 統合版の形式 | ワークシートが1枚でない。数式を含む。列が19を超える。未対応のセルの種類。数値が有限でない。1行目が見出しでない（1行目でない・空の見出しがある）。2つのブックの見出しが異なる | `inspect_customization_excel.py:56-141,397`、`import_customization_excel.py:76` |
| 統合版の同一性 | 分析時に記録したSHA-256と異なる（メッセージは「確認後に統合版が変更された」旨） | `import_customization_excel.py:70-74` |
| 統合版の内容 | 1つの法人識別子に複数の法人名。同一内容の行で項番の数値書式が混在。件数の突合せが一致しない | 同:96-97,106-107,141-145 |
| DB定義 | ユーザートリガーがある。`body_id` が `GENERATED ALWAYS` でない。一意制約 `uq_wg_houzin_cust_body_customize` の定義が想定と異なる。NULL可の列に既定値がある。ボディのNOT NULL列（必須5項目・`body_id` を除く）に承認済みの既定値がない | 同:154-211 |
| DBの状態 | ボディに1行でもある（再実行・上書きの拒否） | 同:381-384 |
| 登録値 | 必須項目（製品区分・法人識別子・法人名・会計年度・項番）が空。必須項目が列長を超える。会計年度が数字4桁でない。NUL文字を含む | 同:213-244 |
| 法人ヘッダの修正 | 識別子の変更前がDBにない、または変更後が既にある。変更前の法人名が、統合版の変更後の識別子の法人名と異なる。KMCの法人名が確認時と異なる。不足ヘッダが10件でない。`UPDATE`・`INSERT` の件数が1でない | 同:246-271,430,439,447 |
| 検証 | DB定義がコミット前後で変化した。ヘッダが期待と異なる（無関係な列の変化を含む）。ボディの件数・キー・値が計画と異なる。コミット後の別接続の `body_id` が、トランザクション内と異なる | 同:273-303,472-473 |
| 結果xlsxの出力 | 実行記録が `committed` かつ `verified_persistent` でない。CSVの列数が揃わない。結果欄に `planned` が残る。未登録行の件数が実行記録と異なる。開発工数保留の行に `body_id` がない、または末尾がNULLでない。セルの文字列が32,767文字を超える。出力先に既存ファイルがある（`ZipFile(…, "x")`）。出力後のZIP整合・XML構文・行数・列数・数式・文字列の不一致 | `export_import_report.py:32-66,98-229` |

**入力チェック**：上表のとおり、検査はスクリプト内に直接書かれている（入力検証の専用モジュールはない）。値の変換で扱えない入力（変換できない日付・数値でない工数・列長超過の非必須項目）は、止めずにNULLにして備考へ記録する（第6.1.4項）。

**トランザクション管理**

| 項目 | 内容 | 根拠 |
| --- | --- | --- |
| 単位 | `--apply` の書込み（法人ヘッダの更新・追加とボディの登録）と、同じ接続内での検証は、`with connect(read_only=not apply) as connection:` の1つのブロック（psycopg 3の接続コンテキスト）で実行する | `import_customization_excel.py:372-460` |
| ロック | ブロックの先頭で `SET LOCAL lock_timeout = '5s'`・`SET LOCAL statement_timeout = '120s'`、法人ヘッダとボディを `LOCK TABLE … IN SHARE ROW EXCLUSIVE MODE`（他のトランザクションの書込みを待たせる） | 同:373-379 |
| コミット・ロールバック | スクリプトに `commit()`・`rollback()` の呼出しはない。コミットはブロックの正常終了、ロールバックはブロック内の例外によるもので、psycopg 3の接続コンテキストの仕様に依る | 同:372-460 |
| 永続化の確認 | ブロックの終了後、別の読取り専用接続で `verify` を再実行する。実行記録は、コミット後に `verified_persistent: false` で保存し、再検証の成功後に `true` へ更新する（結果xlsxの出力は `true` を要求する） | 同:461-475、`export_import_report.py:99-101` |
| ドライラン | 読取り専用接続（`connection.read_only = True`）。`SET LOCAL`・`LOCK TABLE` は実行せず、DBを変更しない | 同:44-58,373,414-417 |
| 再実行 | ボディが空でなければ拒否する。登録後は再実行できない | 同:381-384 |
| DBに対する変更を戻す仕組み | スクリプトにはない（登録前のヘッダ全行とスキーマをJSONへ保存するが、復元する処理はない） | 同:418-419 |

---

## 10. 要確認事項一覧

ソースから判断できない事項を、`Q-nn` として一覧にする。本書は推測で補っていない。確認方法欄は、確認できそうな手段であり、結果は未確認である。実環境（本番サーバー・実DB）に関する確認結果は system-overview.md を参照する。

| ID | 分類 | 要確認事項 | 理由（ソースから判断できない点） | 確認方法 |
| --- | --- | --- | --- | --- |
| Q-01 | DB | DB移行SQL（`database/*.sql` 3本）の適用順序と、実DBへの適用状況 | SQL内に適用順の記載がない。ファイル名順（history → unify → staff）、更新日時順（unify → history → staff）、README記載（history → staffの2本のみ）が一致しない。適用有無はソースから判断できない（README記載は「実施済み」） | DBの実状と作業者への確認 |
| Q-02 | DB | 基本3表（`wg_houzin_cust_head`・`wg_houzin_cust_body`・`m_kbn`）のDDLの所在 | `database/` にDDLがない。unify SQLが前提とする列（有無11列・`start_version`・`current_version`・`upd_date`）の型・既定値・NOT NULLはソースから判断できない | 実DBのカタログ照会（system-overview.md 付録A）またはDDLの取得 |
| Q-03 | backend | `backend/`（FastAPI雛形）の稼働有無と起動方法 | `main.py`（7行）は `GET /health` だけ。起動コマンド・手順を記載したファイルがなく、稼働の有無はソースから判断できない（DESIGN_REVIEW記載は「既存構成を使用。Python APIやJavaサーバーを重ねて追加しない」。`frontend/DESIGN_REVIEW.md:27`） | 作成者への確認 |
| Q-04 | Python環境 | `frontend/.venv`（Python仮想環境）の用途 | frontend内にPythonコードはない。`.vscode/settings.json` が `frontend\.venv` のpythonを指すが、pipしか導入されていない（Python 3.14.2）。2026-12-04からルートの `.gitignore` で除外する | 作成者への確認 |
| Q-05 | ビルド | `next.config.ts` の `cacheComponents`・`partialPrefetching`・`experimental.agentFeedback` の効果 | Next.js 16.4.6の仕様に依存し、app側コードとの関係はソースから判断できない（`agentFeedback` はAGENTS.md記載と対応） | Next.js 16.4.6のドキュメント |
| Q-06 | 画面 | 画面の対象ブラウザー | `dialog.showModal()`・CSS `:has()`・`useSyncExternalStore` を使用。`package.json` に `browserslist`・`engines` がない | 利用環境の確認 |
| Q-07 | ログ | ログ（`server.log`・操作ログ・ビルドログ・取込ツールのログ）の保持・削除・ローテーションの方針 | 削除・ローテーションを行うコードがない。README記載は「保管容量は定期的に確認してください」のみ | 運用ルールの確認 |
| Q-08 | ログ | IISのログ・DBサーバーのログの出力先と保持 | ソースにIISログ・DBログの設定がない（IISは既定、DBはサーバー設定に依存） | サーバー管理者への確認 |
| Q-09 | DB | DB接続のトランザクション分離レベル | コードは `BEGIN` と `SET LOCAL lock_timeout` だけで、分離レベルを指定しない。接続の既定値（DB設定）はソースから判断できない | DBサーバー設定の確認 |
| Q-10 | テスト | テストの実行結果と最終実行日 | 実行していない。18件中7件は条件付きskip（DB・URL・OS）で、実行記録がソースにない | テストの実行 |
| Q-11 | ビルド | Node.jsの最小バージョン | `package.json` に `engines` がない。`build-deployment.mjs` は22.18以上を検査し、README記載も22.18以上。`.mts` を直接実行するのに必要な最小版はソースから判断できない | Node.jsのドキュメント・作成者 |
| Q-12 | 運用 | 管理者CLI（`manage-admin.mts`）を実行する場所 | 配布ZIPに含まれない。README記載は「DB接続設定を持つ端末」。本番サーバーで実行する想定かはソースから判断できない | 運用手順の確認 |
| Q-13 | 運用 | 常駐プロセスが `server.log` を書く前に失敗した場合の診断情報の所在 | `run-server.mjs` の失敗は標準エラー出力だけ。タスクに出力リダイレクトの指定がなく、標準エラー出力の行き先はソースから判断できない | タスクスケジューラーの仕様・実機確認 |
| Q-14 | 運用 | IISのHTTPSバインド・証明書の作成手段 | 配置スクリプトが作成するのはHTTPバインドだけ（`New-WebBinding` は `-Protocol http`）。HTTPSバインドと証明書を作成・変更するコードがない | サーバー管理者への確認 |
| Q-15 | 運用 | `appcmd add backup`（`Before_CM_HTTP_*`）の保存先・保管数・削除方針 | 名前を指定するだけで保存先の指定がない | IISの既定（appcmd）の確認 |
| Q-16 | 設定 | ルート直下 `app.env` の用途・保管方針 | スクリプトは参照しない。2026-12-04時点では存在せず、再作成時の漏えい防止のためルートの `.gitignore` で除外する（`backend/.env` も除外対象） | 作成者への確認 |
| Q-17 | 成果物 | `output\` の `*_DATA.csv`・`NCNU_NAR.MA_TANTO_ORG.sql` の用途 | `HEAD_DATA.csv`（134行×20列）・`KBN_DATA.csv`（43行×6列）・`BODY_DATA.csv`（列数が1・6・14・19の行が混在）は、ヘッダ行がなく、コードからの参照がない。`MA_TANTO_ORG.sql`（Oracle DDL）は、README・DESIGN_REVIEWが「参考」と記載するだけ | 作成者への確認 |
| Q-18 | 運用・ログ | 更新時の確認（`smokePackage`）の失敗メッセージと `server.log` に、秘密情報が含まれないか | 失敗メッセージには子プロセスの標準エラー出力の末尾（最大12,000文字）が連結され、`server.log` には子プロセスの出力全量が追記される。アプリが秘密を出力しないかはアプリの出力次第で、ソースからは判断できない（アプリの `console` 出力は例外名とエラーコードだけ） | アプリの出力内容の確認 |
| Q-19 | 取込ツール | 取込ツールの実行時の実挙動（Excel COM・Redmineの応答・共有フォルダー・DPAPI・実データの見出し／年度判定・Excelの2インスタンスの共存・複数人の同時実行・テストの合否） | ビルド・実行・接続を行っていないため判断できない。テストのチェック総数（`PASS: N checks`）は実行時にしか分からない。ログ・キャッシュに排他制御はなく、共有上の同じ配布セットを複数人が同時に実行した場合の影響は未検証 | 実機での実行・確認 |
| Q-20 | 取込ツール | 入力ブックの一時コピー（`%TEMP%\<GUID>.<拡張子>`）が実際に残るか | コード上は一時コピーを削除する処理がない（`ExcelImporter`）。OS・運用側で清掃されているかはソースから判断できない | 実行環境の `%TEMP%` の確認 |
| Q-21 | 取込ツール | 統合版xlsxに余分な既定シートが残るか。書式未指定の列（プロジェクトコード・開発工数など）に文字列を書いたときExcelが数値へ自動変換するか | `Workbooks.Add()` が作る既定のシート数はExcelの設定に依存し、コードは `Worksheets(1)` だけを使い他のシートを削除しない。文字列書式は列A・Dだけに設定する（`ExcelExporter`） | 出力xlsxの確認 |
| Q-22 | 取込ツール | `IT/` 直下の `カスタマイズ一覧_統合版_国立.xlsx`・`_私学.xlsx` の生成元と保管の意図 | 出力規則と同名で、SHA-256の先頭8桁（25E8CCC1・61C0874F）がsystem-overview.mdの記載と一致したが、内容は解析対象外 | 作成者への確認 |
| Q-23 | 取込ツール | `BenchmarkSuite1` と `CustomizeListIntegrator.Tests` の位置づけ | `ExcelInteropBenchmark.vb`（2026-08-19）は `csproj` から参照されず、1引数の `ImportFolder` を呼ぶ（現行は2引数）。Testsは `.sln` に登録されていない。利用実態・意図はソースから判断できない | 作成者への確認 |
| Q-24 | 取込ツール | 配布セットのDLLがソースと一致するか（`ENABLE_SHEET_LIMIT` の実値を含む） | ソースの `ENABLE_SHEET_LIMIT` は `False`（`Program.vb:7`）。DLLの実体は未検証。DLLのタイムスタンプ（本体 2026-12-01 20:19:52、設定ツール 16:49:23）と、その後のソース更新がないことだけ確認した | 配布DLLの照合 |
| Q-25 | 取込ツール | RedmineのWikiの実際の応答形式（TextileかMarkdownか）、APIの権限、HTTPS化の予定 | ソースはHTTP固定（`UserIdentifierMap.vb:26-27`）。README記載にHTTPSへの変更の推奨がある。実際の応答はソースから判断できない | Redmine管理者への確認 |
| Q-26 | 取込ツール | cp932（BOMなし）のVBソース10件・`.ps1` 2件・`README.md` が混在する状態で、他の環境・ロケールでビルドできるか | ビルドは未実施。`.editorconfig` は `.vb`・`.ps1` の文字コードを規定していない | 別環境でのビルド |
| Q-27 | 取込ツール | `My Project/launchSettings.json:6` に記載された環境変数 `CUSTOMIZE_LIST_REDMINE_API_KEY` の値が有効か。ソースツリーの共有範囲 | 値が文字列として書かれている（本書には記載しない）。配布セットには含まれない。接続しないため有効性は確認できない | 作成者・Redmine管理者への確認 |
| Q-28 | 取込ツール | 取込ツールのビルドに必要な外部要件（NuGet接続・Visual StudioのMSBuild） | README記載は「初回生成時はNuGet接続が必要」「Visual StudioのMSBuildを使用」とする。ソースで確認できるのは `Directory.Build.targets:13` が `$(MSBuildBinPath)\MSBuild.exe` を呼ぶことだけ | 作成者への確認・ビルドの実行 |
| Q-29 | 初回登録 | 初回DB登録スクリプトを実行したPythonインタープリター・環境 | `psycopg` と `python-dotenv` を必要とする。これらは `backend\.venv`（Python 3.14.2）に導入されており、`frontend\.venv` はpipだけである。実行に使った環境は、スクリプト・記録のどちらにも書かれていない | 作成者への確認 |
| Q-30 | 画面 | 画面層の実機での挙動・表示（日時の表示形式、`beforeunload`、再ログイン後に残る状態） | 日時の表示は、サーバーが返す日時文字列の形式に依存し、画面ごとに整形方法が異なる（`page.tsx:315,411`、`master-maintenance.tsx:68`、`staff-maintenance.tsx:124`、`customizations.ts:226`）。`beforeunload` は `preventDefault()` だけで、確認ダイアログの表示はブラウザーに依存する。`clearLogin` が初期化しない状態（`mode`・`tab`・`historyReturn` など）の再ログイン後の挙動は、コード上の経路だけを確認した | 実機での操作確認 |
| Q-31 | 画面・テスト | 画面層の自動テストと、画面の受入確認の方法 | 画面層（`page.tsx`・`components/`）をimportするテストがなく、UIテスト用の依存も `package.json` にない。画面の受入確認の方法を記載した資料がない | 別資料・作成者への確認 |
| Q-32 | 画面・ビルド | CSS・型生成まわりの意図 | `layout.tsx` の一部のクラス名（Tailwind風）が `globals.css` に定義されていない。`masterTypes` にCSS定義がない。`.badge.warning` と `--danger` が未使用。`LayoutProps<"/">` の定義元がソース内にない（`tsconfig.json` が `.next/types` を `include` している。生成元はビルド成果物を見ていないため未確認）。装飾不要か定義漏れかの意図は不明 | 作成者への確認・ビルド成果物の確認 |
| Q-33 | 初回登録 | 初回DB登録の利用者確認の記録と、実施手順 | スクリプトは、確認後に統合版が変更されていないこと（SHA-256）と、承認済みの修正（識別子の変更2件・KMCの法人名・追加ヘッダ10件）を前提とするが、確認の内容・承認者・実行したコマンドの順序の記録がソースにない | 作成者への確認 |
| Q-34 | 初回登録 | 初回DB登録スクリプトの保管場所と版管理 | AIアシスタントの作業領域（プロジェクト外）にあり、プロジェクトの資材として管理されていない。固定パス（`backend\.env`、結果xlsxの出力先）に依存する。今後の利用方針は未定（system-overview.md は参考資料としての保全を提案している） | 作成者への確認 |

- **DB登録の手順は未定**であり、本書の記載の範囲外である（system-overview.md 4.4.1節・U-01）。
- 本書の対象外（ソースから判断できないため、解析していないもの）：本番サーバーのACL・IIS・タスクの実状態、実DBの内容、Redmineの応答、共有フォルダー上のExcelの実体。

---

## 11. 既存文書との差異・実装上の特記事項

実装と文書（README・DESIGN_REVIEW・system-overview.md・取込ツールの文書）の記載が異なる、または文書にない事項である。実装を正とする（第0.1節）。

### 11.1 system-overview.md（版1.3）との差異

| # | system-overview.md の記載 | 実装から確認した事実 | 根拠 | 区分 |
| --- | --- | --- | --- | --- |
| 1 | CM-IF-S10：`NODE_ENV`・`HOSTNAME`・`PORT`・`CUSTOMIZE_MANAGER_ALLOW_HTTP` は `run-server.mjs` が子プロセスへ設定する | 設定するのは `server.mjs` の `runServer`（`run-server.mjs` が呼ぶ）で、`NEXT_TELEMETRY_DISABLED=1` も設定する | `server.mjs:316-319` | 補足 |
| 2 | CM-IF-S06：`deployment-info.json` は「対象OS・CPU、Node.jsのメジャーバージョン」 | 8キー（`application`・`builtAt`・`buildId`・`nodeVersion`・`nodeMajor`・`platform`・`architecture`・`nextVersion`）。全ファイルのSHA-256を持つ `deployment-manifest.json` も配布物に含まれ、検証に使われるが記載がない | `scripts/build-deployment.mjs:276-280`、`files.mjs:68-91` | 未記載 |
| 3 | CM-F42・README記載：「初回は専用IISサイトと常駐タスクを作成する」 | 更新のたびに、タスクを再登録（`-Force`）し、IIS設定のバックアップ・`web.config` の書込み・フォルダーのACL・ARRのプロキシ設定・認証設定を実行して、サイトを開始する。サイト・アプリケーションプール・HTTPバインドは、なければ作成する（同名のサイトが別のフォルダーを使っている場合などは中止）。IIS設定のバックアップの保存先・保管数は要確認（Q-15） | `manage-server.mjs:78-79`、`windows.mjs:71-135` | 補足 |
| 4 | 配置図：`incoming\`（展開した配布ZIP） | スクリプトは `incoming\` を作成も参照もしない。README記載は、展開先の一例として示すのみ | `deployment/README-server.md:16`、`manage-server.mjs:49` | 補足 |
| 5 | 記載なし | ビルドは、`output\deployments\<name>.log` にビルドログを出力する | `scripts/build-deployment.mjs:24-27` | 未記載 |
| 6 | 履歴の戻り先：詳細画面へ戻る（画面遷移図） | 履歴の戻り先は `historyReturn` で決まり、編集詳細から開いた履歴は編集詳細へ戻る。戻っても下書きは保持される | `page.tsx:78,223,401` | 簡略化 |
| 7 | 未保存の変更は「画面移動・ログアウト時に確認」 | 加えて、変更中・保存中は `beforeunload` を登録する | `page.tsx:126-131` | 未記載 |
| 8 | 記載なし | セッション期限タイマーによる自動ログアウト、401イベントによる自動ログアウト、通知（トースト）の6秒での消去、`AbortController` による中断、スキップリンクと見出しへのフォーカス | `page.tsx:100-102,114-122,133,135-139,278`、`lib/client-api.ts:15-16` | 未記載 |
| 9 | `client-api` の記載なし | `lib/client-api.ts`（`fetch` のラッパー）が画面層から使われる | `lib/client-api.ts` | 未記載 |
| 10 | CM-B01：引数なし＝保存設定、2個＝入力・出力 | 先頭の `--pause`（終了時にキー入力を待つ）が、ランチャー経由で常に付く | `Program.vb:12-13,60-63`、`build/Launcher.cs:19` | 未記載 |
| 11 | 取込規則：列の特定（項番・FSE担当・開発担当・プロジェクトコードの別名） | FSE担当・基本設計作成日・開発担当・出荷日は、上段の親見出しと子見出しの組合せが別名より優先される | `ExcelImporter.vb:324-327,513-653` | 未記載 |
| 12 | CM-IF-S07：設定JSONのキーをPascalCaseで表記 | 実際のキーはcamelCase（`version`・`inputFolder`・`outputFolder`・`outputFileName`・`encryptedApiKey`・`fileIdentifierOverrides`） | `ToolSettings.vb:46-50` | 表記 |

### 11.2 README・DESIGN_REVIEW・取込ツールの文書と実装の食い違い

| # | 文書の記載 | 実装から確認した事実 | 根拠 |
| --- | --- | --- | --- |
| 1 | `frontend/README.md`：DB移行SQLは2本（変更履歴・担当者認証） | `database/` には3本ある（区分値統一のSQLがREADMEにない）。適用順の記載もない（Q-01） | `database/`、`frontend/README.md` |
| 2 | DESIGN_REVIEW記載：「既存構成を使用。Python APIやJavaサーバーを重ねて追加しない」 | `backend/` のFastAPI雛形が残っている（どこからも参照されない。Q-03） | `frontend/DESIGN_REVIEW.md:27`、`backend/main.py` |
| 3 | README記載：Node.js 22.18以上 | `package.json` に `engines` がない。確認はビルドスクリプトだけ（Q-11） | `scripts/build-deployment.mjs` |
| 4 | 取込ツールのHTML（目次）：「統合版・ID未取得一覧・ログ」「Excel・未取得CSV・ログで確認」 | ID未取得のCSVを出力する処理はない（同じ文書の別の箇所とREADME・配布READMEは「作成・更新しない」と記載）。`ID未取得` は、テストで「作成されないこと」の検証にだけ現れる | `ツール仕様・操作手順.html:150,162,317`、`Tests/Program.vb:551-554` |
| 5 | 取込ツールのREADME：テスト実行コマンドの記載 | README 96〜98行目で、`--excel-output` のコマンドが `dotne` ／ `t run …` に分断されている（文書の破損）。同98行目の「模擬Wikiと4件のデータ」は、テストの実装では名前5件＋空明細1件 | `README.md:96-98`、`Tests/Program.vb:526-540` |
| 6 | 取込ツールのREADME・操作手順：引数は0個または2個 | `--pause` の記載がない | `Program.vb:12-13` |
| 7 | 取込ツールの操作手順：「別々の19列の統合版Excelへ追記します」 | 実行のたびに `Workbooks.Add()` で新規ブックを作り `SaveAs` する。既存ブックを開いて追記する処理はない | `ExcelExporter.vb:49,89` |
| 8 | 取込ツールの操作手順：取込対象は「数字で始まり…カスタマイズ一覧.xls(x)で終わるもの」 | 規則に一致しなくても、表記ゆれリストに登録したファイル名は対象になる | `ExcelImporter.vb:47` |
| 9 | 取込ツールのREADME・操作手順：列の特定の説明は `プロジェクトコード（OBPM）` だけ | 親見出し＋子見出しの規則と、別名（`担当`・`詳細設計担当`）がある | `ExcelImporter.vb:324-327`、`Common.vb:45-87` |
| 10 | 取込ツールの操作手順：「入力ブックは一時フォルダーにコピーし…」 | 一時コピーを削除する処理はなく、どの文書にも記載がない（Q-20） | `ExcelImporter.vb:123-134` |
| 11 | 取込ツールのREADME：「通常のbin出力なら .NET 8 Desktop Runtime が必要」 | Integratorは `net8.0`、設定ツールは `net8.0-windows` で、文書は2本を区別していない。配布セットは自己完結（ランタイムを同梱） | `CustomizeListIntegrator.vbproj`、`Settings/CustomizeListIntegrator.Settings.vbproj`、配布セットの `*.runtimeconfig.json` |

### 11.3 実装上の特記事項

文書に記載がない、または複数の箇所に分かれている実装の事実である。

| # | 内容 | 根拠 |
| --- | --- | --- |
| 1 | 固定区分の種別（`0002`・`0011`・`0012`・`0014`）は、画面（無効化・追加の制限）とサーバー（追加の入力検証）がそれぞれ直書きしている（同じ値） | `components/master-maintenance.tsx:21`、`lib/customizations.ts:387` |
| 2 | パスワード入力欄の `maxLength` は `PASSWORD_MAX * 2`（256）で、サーバーの入力文字数の上限と同じ値である。パスワードとして有効な長さは5〜128文字（NFC正規化後）で、別の検査である | `components/password-change-form.tsx:32,35`、`lib/staff.ts:102` |
| 3 | 担当者一覧の「停止解除」ボタンは `locked_until` が `NULL` でなければ有効になる（期限切れの停止を含む）。「停止中」の表示は `login_locked`（`locked_until > 現在時刻`）で判定する。サーバーの `unlockStaff` は、`failed_attempts` が0かつ `locked_until` が `NULL` のときは更新しない | `components/staff-maintenance.tsx:123,128`、`lib/staff-db.server.ts:14,163-175` |
| 4 | `lib/transport.ts` は画面層からimportされない（API共通処理 `api.server.ts` とテストだけが使う）。`files.mjs` の `inside` は呼び出し元がない | 第4.1節・第4.4節 |
| 5 | 初回DB登録スクリプトは、開発工数を常にNULLで登録する（元の値は `development_effort_pending.csv` に出力）。登録時に更新者（`ins_user`）を設定しない | `import_customization_excel.py:213-244,454-459`、第6.1.4項 |
| 6 | 取込ツールのスキップレポートと、初回DB登録スクリプトの保留（未登録行）は、別の仕組みである。両者の判定規則（重複・保留）は一致しない | 第6.1.3項・第6.1.4項 |

---

## 12. 改訂履歴

| 版 | 日付 | 内容 |
| --- | --- | --- |
| 1.0 | 2026-12-03 | 初版。ソースコード・SQL・設定ファイル・スクリプト・取込ツール・初回DB登録スクリプトの解析結果をまとめた |
| 1.2 | 2026-12-15 | 基本設計確認に基づく区分・編集可否・参照コード移行、法人単位編集とヘッダ追加、検索・全件ソート／CSV、名称・アイコンを実装・実DB適用・配布起動確認。旧解析は時点を明示して保持 |
| 1.3 | 2026-12-17 | 会議内容に合わせ、編集・照会の識別子手入力、編集検索の簡素化、全74項目の表示列選択・CSV、法人新規登録停止、管理者だけのマスタ表示を反映。全社公開の負荷確認は別途必要 |
