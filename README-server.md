# CustomizeManager サーバー初回構築・運用手順書

この手順は、既存のDBサーバー **10005299V14** にCustomizeManagerを追加するものです。
既存のDB・IISサイト・Default Web Siteのファイルは置換せず、アプリ専用の配置先・IISサイト・自動起動タスクを作成します。

## 0. この環境で確認済みの情報

| 項目 | 確認済みの状態 |
| --- | --- |
| OS | Windows 11 Pro x64、10.0.26200 |
| Node.js | v26.13.0。配布ZIPと同じメジャーバージョン26 |
| IIS | インストール済み。既存のDefault Web Siteのみ稼働 |
| 既定サイト | HTTP 80、物理パス `%SystemDrive%\inetpub\wwwroot` |
| IIS拡張 | URL RewriteとApplication Request Routing（ARR）が導入済み |
| サーバーIPv4 | `172.16.41.11` |
| 社内名 | `10005299V14.nisseicom.co.jp` → `172.16.41.11` |
| 社内向けURL | `http://10005299V14.nisseicom.co.jp` |
| Node.jsの待受 | `127.0.0.1:3001`。IISから転送し、LANに直接公開しない |
| 配置先 | `C:\Apps\CustomizeManager` |
| DB接続設定 | `C:\Apps\CustomizeManager\config\app.env` |

IIS設定は、初期作業前に `Before_CustomizeManager_20261202_143856` という名前でバックアップ済みです。
以降の初回更新時にも、操作スクリプトがIIS設定のバックアップを作成します。
このガイドでは、証明書やHTTPSを設定せず、ユーザーが選択した**社内限定HTTP運用**を行います。
以前作成した試行用の自己署名証明書と `.cer` は、このHTTP構成では使いません。クライアントPCへインポートしたり、IISへHTTPSバインドしたりする必要はありません。

## 1. 構成と公開範囲

```text
社内PC／社内VPN
    │ HTTP 80
    ▼
IIS: 172.16.41.11:80
    │ Host: 10005299V14.nisseicom.co.jp
    ▼
Node.js: 127.0.0.1:3001
    │ DB接続（C:\Apps\CustomizeManager\config\app.env）
    ▼
既存のCus一覧DB
```

- 既存のDefault Web Siteはそのまま残します。IISにアプリ専用の `CustomizeManager` サイトを追加します。
- ブラウザーから開くURLは `http://10005299V14.nisseicom.co.jp` です。既存の社内名を使い、新しいDNS登録は不要です。
- HTTPは通信を暗号化しません。**社内で許可されたネットワークまたはVPNからだけ**接続できるようにしてください。
- ログイン画面は社内から到達でき、ログイン後のデータ・更新権限は担当者認証で制御します。AD対応版ではAD認証に成功した未登録ユーザーを編集者として自動登録します。既存のローカル管理者も同じログインボタンを使います。
- Node.jsの3001番ポートはループバックだけで待ち受けます。IIS経由でアクセスさせ、3001番を社内へ直接公開しません。
- 操作スクリプトはファイアウォール規則を追加しません。社内PCから80番へ到達できない場合だけ、管理担当者へ必要な社内・VPN範囲を確認してください。インターネット全体へ公開しないでください。

HTTPではログオンID・パスワード・セッションCookie・画面データが通信上で暗号化されません。
会社のセキュリティ方針に従い、社内限定で許可された場合に使用してください。認証・権限・取込項目の読み取り専用は維持します。

## 2. 初回の準備

以下のNode.js・IIS拡張はこのサーバーに導入済みです。**再インストールしないでください。**

### 2.1 Node.jsの確認

サーバーのPowerShellで実行します。

```powershell
node.exe --version
node.exe -p "process.platform + ' ' + process.arch"
```

このサーバーでは次の結果を確認済みです。

```text
v26.13.0
win32 x64
```

今後の配布ZIPについては、ZIPの `deployment-info.json` に記録されたNode.jsメジャーバージョンとCPUアーキテクチャを確認し、サーバーと一致させます。
配布用ビルドは開発PCで作成するため、サーバー側で `npm install` は行いません。

### 2.2 IIS・URL Rewrite・ARRの確認

次は確認用のコマンドです。設定変更はしません。

```powershell
Get-WindowsOptionalFeature -Online -FeatureName IIS-WebServerRole |
    Select-Object FeatureName, State

& "$env:windir\System32\inetsrv\appcmd.exe" list site

& "$env:windir\System32\inetsrv\appcmd.exe" list modules |
    Select-String -Pattern "RewriteModule|ApplicationRequestRouting"
```

このサーバーでは `IIS-WebServerRole` が `Enabled`、RewriteModuleとApplicationRequestRoutingが表示されます。
既定サイトは `http/*:80:` で、物理パスは `%SystemDrive%\inetpub\wwwroot` です。
既定サイトや `iisstart.htm` を編集・停止・削除しないでください。

### 2.3 既存のDB接続設定を確認

接続設定ファイルは一度だけ次の場所へ用意します。

```text
C:\Apps\CustomizeManager\config\app.env
```

このサーバーでは、前の手動起動が同じファイルを指定して成功しています。まず、ファイルが残っていることと必要な変数が設定済みであることだけ確認してください。

```powershell
$envFile = "C:\Apps\CustomizeManager\config\app.env"
if (-not (Test-Path -LiteralPath $envFile -PathType Leaf)) {
    throw "app.envが見つかりません。DB接続設定を配置してください。"
}

$required = @("DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD", "DB_SSLMODE")
$configured = @{}
foreach ($line in Get-Content -LiteralPath $envFile) {
    if ($line -match '^\s*(DB_HOST|DB_PORT|DB_NAME|DB_USER|DB_PASSWORD|DB_SSLMODE)\s*=\s*(.*?)\s*$') {
        $value = $Matches[2].Trim()
        $value = $value.Trim([char[]]@('"', "'"))
        $configured[$Matches[1]] = -not [string]::IsNullOrWhiteSpace($value)
    }
}
$result = foreach ($name in $required) {
    [pscustomobject]@{ Variable = $name; HasValue = [bool]$configured[$name] }
}
$result | Format-Table -AutoSize
```

この表示は変数名と値の有無だけで、接続先・ユーザー名・パスワードの**値は表示しません**。
6項目のいずれかが未設定なら、先へ進まず、許可された方法で既存の動作するDB接続情報を設定してください。
接続先はDB管理者から指定された既存環境の値を使います。このサーバーのIPが `172.16.41.11` でも、DBポート・DB名・ユーザー・SSLモードを推測してはいけません。

`backend\.env` や `app.env` の内容をチャットへ貼ったり、配布ZIP・IIS公開フォルダーへコピーしたりしないでください。
配布ZIPには接続情報を含めません。運用先の `app.env` は更新で上書きしません。
初回更新時、操作スクリプトは設定ファイルのACLを管理者・SYSTEM・Local Serviceに限定します。

### 2.3.1 AD対応版を導入する場合

本番反映の承認後、開発PCのリポジトリにある
`database\20261215_add_ad_authentication.sql`を対象DBへ一度だけ適用してからアプリを更新します。
このSQLは既存の担当者・管理者・パスワード・セッションを保持し、既存アカウントをローカル認証のままにします。
適用前の退避と、反映先DBの確認を省略しないでください。更新スクリプトはDB移行を自動実行しません。

`config\app.env`に次を追加します。検索専用のアカウントやADパスワードの設定は不要です。

```dotenv
CUSTOMIZE_MANAGER_AD_URL=ldaps://AD6.nisseicom.co.jp:636
CUSTOMIZE_MANAGER_AD_DOMAIN=NISSEICOM
CUSTOMIZE_MANAGER_AD_BASE_DN=DC=nisseicom,DC=co,DC=jp
```

ログオンIDはドメインなしで入力します。アプリは`NISSEICOM\<ログオンID>`で本人認証し、
同じ`sAMAccountName`を確認します。未登録のADユーザーは編集者として自動登録されます。
既存のローカルアカウントと同じIDの場合はローカル認証を優先し、AD認証へ切り替えません。
ログインボタンは1つで、従来の管理者も同じボタンを使います。

`ldaps://`はLDAPS、`ldap://`は既定でStartTLSを使い、証明書を検証します。
社内CAの追加は`NODE_EXTRA_CA_CERTS`で行い、証明書検証は無効化しないでください。
社内方針に基づき平文LDAPを明示的に許可する場合だけ、
`CUSTOMIZE_MANAGER_AD_URL=ldap://AD6.nisseicom.co.jp:389`と
`CUSTOMIZE_MANAGER_AD_ALLOW_INSECURE=1`を設定できます。ADへ送るパスワードは暗号化されません。
ブラウザー側のHTTP許可とは別の設定です。接続・TLSの失敗をローカル認証への切替で隠すことはありません。

ADパスワードはDB・環境ファイル・ログへ保存しません。ADのパスワード変更・アカウントロック解除はAD側で行います。
アプリの停止・有効期間・権限は担当者マスタで管理します。AD側の無効化を既存の最大8時間のセッションへ即時同期する処理はありません。
緊急停止時は担当者マスタも無効化してください。

### 2.4 以前の手動起動を停止

以前、`C:\CMCheck` から次のように手動起動していました。

```powershell
node.exe --env-file="C:\Apps\CustomizeManager\config\app.env" .\server.js
```

このプロセスがまだ動作中なら、**そのコマンドを実行したPowerShellウィンドウだけ**で `Ctrl+C` を押して停止します。
別のPowerShellから `Stop-Process -Name node` や `taskkill /IM node.exe` は実行しないでください。他のNode.jsアプリも停止してしまいます。

必要なら、次のコマンドで3001番と、その所有プロセスを確認できます。

```powershell
$listeners = Get-NetTCPConnection -LocalAddress 127.0.0.1 `
    -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue

foreach ($listener in $listeners) {
    Get-CimInstance Win32_Process `
        -Filter "ProcessId = $($listener.OwningProcess)" |
        Select-Object ProcessId, ExecutablePath, CommandLine
}
```

表示されたコマンドラインが明確に `C:\CMCheck\server.js` を指す場合は、その手動起動だけを止めます。
所有者が分からないプロセスは止めず、管理者へ確認してください。
新しい管理タスクはプロセスID・起動時刻・実行パスを照合し、対象アプリのプロセスだけを停止します。

## 3. 初回の管理者アカウント

担当者マスタとパスワード認証は既に使える状態ですが、担当者が登録されていないDBではログインできません。
以前のDB確認では、担当者行がまだありませんでした。担当者をテスト登録していない場合は、最初の管理者を一度だけ作成します。

このコマンドは**開発PC**のプロジェクトから実行します（サーバーの `C:\CMCheck` ではありません）。
`C:\CustomizeManager\backend\.env` が意図するDBを指すことを、値やパスワードを表示・共有せず確認してください。
その設定がサーバーと同じCus一覧DBであることを確認してから実行します。

```powershell
Set-Location C:\CustomizeManager\frontend
npm.cmd run create-admin
```

対話入力で担当者コード・ログオンID・氏名・初期パスワードを設定します。担当者コードを空欄にすると10桁の連番を自動採番します。
パスワードは5〜128文字で、入力中は表示されません。初回ログイン後に、本人が初期パスワードを変更します。
初回管理者の作成コマンドは、担当者マスタが空の場合のみ成功します。既に担当者がいる場合は、登録済み管理者に追加を依頼してください。

初期管理者コマンドや環境ファイルをサーバーへコピーする必要はありません。

## 4. 配布ZIPを開発PCからサーバーへ移す

ソースを直すたびに、開発PCで最新の本番ビルドZIPを作成します。

1. 開発PCのプロジェクト直下で `Build-Deployment.cmd` をダブルクリックします。
2. ビルド・展開検証に成功したときに表示される `output\deployments\CustomizeManager_...zip` を使います。
3. PowerShellの `Get-FileHash -Algorithm SHA256` でZIPのハッシュを記録し、許可された社内のファイル共有でサーバーへコピーします。
4. サーバーでコピー元とコピー後のSHA256が一致することを確かめます。ZIPの中の `deployment-info.json` で `win32`・`x64`・Node.js 26を確認します。
5. サーバー側でZIPを**新しいバージョン専用フォルダー**へ展開します。例：

```powershell
$zip = "C:\<承認済みの転送先>\CustomizeManager_<配布名>.zip"
$incoming = "C:\Apps\CustomizeManager\incoming"
$name = [System.IO.Path]::GetFileNameWithoutExtension($zip)
$staging = Join-Path $incoming $name

if (-not (Test-Path -LiteralPath $zip -PathType Leaf)) {
    throw "配布ZIPが見つかりません。"
}
if (Test-Path -LiteralPath $staging) {
    throw "同名の展開先が既にあります。既存フォルダーは上書きしません。"
}

New-Item -ItemType Directory -Path $staging -Force | Out-Null
Expand-Archive -LiteralPath $zip -DestinationPath $staging
Get-ChildItem -LiteralPath $staging -Name
```

ZIP内の `Update-App.cmd`、`Start-App.cmd`、`Stop-App.cmd`、`server.js`、`deployment-info.json` が**展開先直下**にあることを確認します。
`C:\Apps\CustomizeManager\app` や `C:\Apps\CustomizeManager\iis` へ直接展開・上書きしてはいけません。
`app`・IIS設定の差し替えはUpdate-Appに任せます。

## 5. 初回配置と起動

Node.js・IIS・ARR・`app.env`・初期管理者が準備できたら、次の順で進めます。

### 5.1 古い手動プロセスが残っていないことを確認

前の手動起動をまだ止めていない場合、**そのPowerShellウィンドウで `Ctrl+C`** を押します。
3001番を別のプロセスが使っている場合、Update-Appは安全のため停止して失敗します。
既知の手動起動以外は止めず、所有者が不明なら作業を中止してください。

### 5.2 Update-App

先ほどの新しい展開先にある `Update-App.cmd` をダブルクリックします。
管理者承認（UAC）が表示されたら、会社の許可に基づいて承認します。
承認しない場合は操作を中止し、UAC・実行ポリシーを無効化しないでください。

この初回更新は次を行います。

- 配布物のmanifestとファイルハッシュを確認し、Node.js・CPU構成を照合
- 配置前のアプリを一時起動し、ファイル・画面・APIを検証（DB書き込みはしません）
- `C:\Apps\CustomizeManager` 以下に専用フォルダー・設定・ログ・バックアップを作成
- `C:\Apps\CustomizeManager\config\app.env` を保護し、Local Serviceアカウントの権限を設定
- `CustomizeManager_App` というLocal Serviceのタスクを作成（PC起動時に自動実行）
- ARRのプロキシ設定を有効化し、アプリ専用IISサイトとHostヘッダー転送規則を設定
- ブラウザー向けサイトは `172.16.41.11:80` の `10005299V14.nisseicom.co.jp` に限定

Default Web Siteの停止・物理ファイル変更、Windowsサービスの停止、DBデータ・スキーマの変更は行いません。
ただしARRのプロキシ有効化・Host維持はIIS全体の設定です。初回更新前のAppCmdバックアップを残し、不明なIISサイトが見つかった場合は中止してください。
Windows Firewallは自動で変更しません。

初回はアプリが**配置済み・停止状態**になります。続いて正式配置先から起動します。

```powershell
& "C:\Apps\CustomizeManager\Start-App.cmd"
```

Update-Appは、IIS経由・Node.js・セッションAPIの起動確認まで行います。
Start-AppはIIS経由の応答も確認し、成功・失敗を表示します。操作ログは `C:\Apps\CustomizeManager\logs` に保存されます。

## 6. 起動後の確認

### サーバー上のNode.js

```powershell
Get-ScheduledTask -TaskName CustomizeManager_App |
    Select-Object TaskName, State

Get-NetTCPConnection -LocalAddress 127.0.0.1 `
    -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue |
    Select-Object LocalAddress, LocalPort, OwningProcess

Invoke-RestMethod "http://127.0.0.1:3001/api/auth/session"
```

タスクがReady/Runningに登録され、127.0.0.1の3001番だけが待ち受け、未ログインの `user` が空欄ならNode.jsは正常です。
3001番が `0.0.0.0` や `172.16.41.11` で公開されていたら、利用を中止して管理者へ報告してください。

### IIS経由のアクセス

社内ネットワークにつながったサーバー上または検証PC上で:

```powershell
Resolve-DnsName 10005299V14.nisseicom.co.jp -Type A
Test-NetConnection 10005299V14.nisseicom.co.jp -Port 80
Invoke-RestMethod "http://10005299V14.nisseicom.co.jp/api/auth/session"
```

名前解決が `172.16.41.11`、TCP 80が成功、未ログイン時のセッション `user` が空欄ならIISからアプリへの経路が通っています。
その後ブラウザーで `http://10005299V14.nisseicom.co.jp` を開き、管理者でログインし、DB一覧と権限を確認します。
未ログイン時のセッション確認だけではDB接続を検証できません。ログイン後に一覧取得が成功することも確認してください。

サイトは会社内・VPNからログイン画面へ到達できる設定です。担当者マスタが認証・管理者／編集者／閲覧者の権限を制御します。
全社員から接続できない場合はネットワーク管理者へ、**必要な社内・VPN送信元から `172.16.41.11` のTCP 80へ到達する経路だけ**を相談します。
ファイアウォールの全開放や、インターネットへの公開は行いません。

## 7. 運用：更新・起動・停止

### 更新

1. 開発PCでソースを更新します。
2. `Build-Deployment.cmd` から新しい配布ZIPを作成・検証します。
3. 新しいZIPを社内共有経由でサーバーの `incoming` 以下の新規フォルダーへ移し、SHA256を照合して展開します。
4. 新ZIP内の `Update-App.cmd` を実行します。

稼働中ならアプリのみ停止して差し替え、更新後に自動で再起動します。停止中なら、更新後も停止状態です。
配置前に新アプリを検証し、更新後の再起動に失敗した場合は旧版に戻します。
DB接続情報・担当者・既存データは更新しません。利用者が少ない時間帯に行ってください。
更新には**必ず新ZIP内のUpdate-App.cmd**を使い、正式配置先の `C:\Apps\CustomizeManager\app` を直接編集しません。

### 手動起動・停止・再起動

正式配置先のショートカットを使います。

```text
C:\Apps\CustomizeManager\Start-App.cmd
C:\Apps\CustomizeManager\Stop-App.cmd
```

Stop-AppはCustomizeManagerの専用タスク・Node.jsプロセスだけを停止します。
Windows、PostgreSQL、IIS、Default Web Siteは停止しません。
タスクはPC起動時に自動実行されるため、Stop-App後にサーバーを再起動するとアプリは再び起動します。
IISサイトがStoppedになっても既定サイトを変更せず、管理者へ状況を報告してください。

## 8. 初回構築トラブル対応

### Update-Appが「3001番使用中」で中断

以前の `C:\CMCheck\server.js` が手動起動のままです。元のPowerShellウィンドウで `Ctrl+C` を押し、再度 `Get-NetTCPConnection` で3001番が解放されたことを確認してから、**新ZIPのUpdate-App**を再実行します。
プロセス名がNode.jsというだけで終了しないでください。

### `app.env` が無い／読み込めない

Update-Appの画面に接続ファイルのエラーが出たら、`C:\Apps\CustomizeManager\config\app.env` の場所と必要変数だけを確認します。
値を画面・チャット・ログに貼らないでください。接続ユーザーやSSL設定が不明ならDB管理者に確認し、SQLのTLS要件を弱めません。

### ログイン後にDBエラー

未ログインの`/api/auth/session`が200でも、DB接続が成功したとは限りません。
ログオン時またはログイン後の一覧取得が失敗する場合は、`app.env`が実際に使っているDBを指すか確認します。
障害時のログは `C:\Apps\CustomizeManager\logs\server.log` と `operation_*.log` です。
共有する前に接続先情報、担当者情報、個人情報が含まれていないか確認してください。パスワード・Cookieは共有しません。

### 社内PC・VPNから80番へ接続できない

サーバー上でのlocalhost起動成功とは別に、ネットワーク経路が必要です。
`Test-NetConnection` が失敗するときは、ネットワーク管理者へ社内/VPNの範囲とTCP 80の許可を確認します。
自己判断で公開側のファイアウォールを広く開けません。

### IIS／タスクの状態が想定外

操作スクリプトは同名の別サイト・別タスクを上書きせず、設定値が違えばエラーにして止まります。
`C:\Apps\CustomizeManager\config\server.json`、IISサイト、AppCmdバックアップ、タスク名 `CustomizeManager_App` を確認し、管理者へ相談してください。
IIS全体の再起動やDefault Web Siteの変更を先に行わないでください。

## 9. HTTP運用の注意

社内HTTPのため、ID・パスワード・セッションCookieはネットワーク上で暗号化されません。
社内ネットワーク/VPNに限定して運用し、公共Wi-Fiや社外ネットワークから直接アクセスさせないでください。
起動時の確認で問題が出る場合、認証やOrigin検証を無効化せず、そのままエラーとログを管理者へ提示します。
後からHTTPSに切り替える場合は、会社承認の証明書と社内PCから信頼できる証明書配布を用意したうえで、サーバー管理者に設定を依頼してください。
