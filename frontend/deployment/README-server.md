# サーバーでの使い方

このZIPは社内向けHTTP運用用です。ログイン・権限制御・取込項目の読み取り専用は維持します。
HTTPは通信を暗号化しないため、社内で許可されたネットワークでのみ使用してください。

## 初回だけ必要な準備

1. サーバーにZIPと同じメジャーバージョンのNode.jsを導入します。必要な構成は `deployment-info.json` に記録しています。
2. IIS、URL Rewrite、Application Request Routing（ARR）を導入します。
3. DB接続設定を `C:\Apps\CustomizeManager\config\app.env` に置きます。値は既存設定を使用し、パスワードを共有しないでください。
4. 以前 `C:\CMCheck` 等から手動起動していた場合は、そのPowerShellで `Ctrl+C` を押してアプリだけ終了します。
   起動済みの未知のプロセスを自動で停止しないため、この移行操作だけは手動です。

## 更新・起動・停止

ZIPは、例えば `C:\Apps\CustomizeManager\incoming\バージョン名` のような新しいフォルダーへ展開します。
`C:\Apps\CustomizeManager\app` に直接展開・上書きしないでください。

| ファイル | 操作 |
| --- | --- |
| [Update-App.cmd](./Update-App.cmd) | 展開したこのZIPのアプリを検証して正式配置へ反映。初回は専用IISサイトと常駐タスクも作成 |
| [Start-App.cmd](./Start-App.cmd) | 正式配置したアプリを起動。起動済みなら二重起動しない |
| [Stop-App.cmd](./Stop-App.cmd) | このアプリだけ停止。Windows本体・DB・既存IISサイトは停止しない |

サーバー上でダブルクリックしてください。管理者でないウィンドウから実行するとUACが表示されます。
承認しない場合は操作を中止します。実行ポリシー変更・UACの無効化は行いません。

初回は **Update-App.cmd → Start-App.cmd** の順です。
更新時にアプリが動いていた場合は、アプリだけ停止・差替え・再起動します。
停止していた場合は更新後も停止状態なので、Start-App.cmdを実行します。
本体差替え後の再起動に失敗した場合は旧版へ戻し、更新はエラーとして通知します。

Start-App.cmd・Stop-App.cmdは、正式配置先 `C:\Apps\CustomizeManager` にもコピーされます。
以後の更新には、必ず新しいZIPの中のUpdate-App.cmdを使ってください。
ZIPの転送・展開自体は自動ではありません。

## 正式配置と設定

```text
C:\Apps\CustomizeManager\
  app\                 稼働中のアプリ
  config\app.env       DB接続設定（更新で上書きしない）
  config\server.json   起動・IIS設定（初回作成後は更新で上書きしない）
  iis\web.config       このアプリ用の転送ルール
  runtime\             プロセス識別情報
  logs\                操作・サーバーログ（UTF-8）
  backups\             旧アプリ、失敗した配布物、IIS設定バックアップ
  Start-App.cmd
  Stop-App.cmd
```

URLは **http://10005299V14.nisseicom.co.jp** です。既存のサーバー名を使い、新しいDNS登録は不要です。
Node.jsは127.0.0.1:3001だけで待ち受け、IISから転送します。3001番を社内へ直接開放しません。
IISは専用の `CustomizeManager` サイトを使用し、Default Web Siteは変更・停止しません。
既存の専用HTTPSバインドがある場合は削除しません。転送ヘッダーには実際のHTTP/HTTPSを設定します。

ARRのプロキシ有効化・Host維持はIIS全体の設定です。変更前にIIS設定をバックアップします。
専用サイトと同じ名前の別サイト・別タスクは、自動で上書き・停止せずエラーにします。
ファイアウォール、DNS、証明書の信頼設定、DB定義・データは変更しません。

常駐タスク `CustomizeManager_App` はLocal Serviceアカウントで動作します。個人のWindowsパスワードは保存しません。
ログオフ後も動き、PC起動時にも起動します。Stop-App.cmdによる停止後も、次のPC起動時は自動起動します。
IISの参照権限、Local Serviceのアプリ参照・キャッシュ・ログ書込み権限を必要なフォルダーだけに設定します。
接続設定ファイルは管理者・SYSTEM・Local Serviceだけが参照できるACLにします。拒否ACLがある場合は自動解除しません。

HTTP運用は `config\server.json` の `allowHttp: true` で明示し、アプリの環境変数
`CUSTOMIZE_MANAGER_ALLOW_HTTP=1` へ渡します。HTTP運用時のCookieはSecureを付けませんが、
HttpOnly・SameSite・セッション有効期限・API認証・権限制御は維持します。

## 動作確認と注意

- 起動ボタンはNode.jsとIIS経由のセッションAPIを確認してから完了します。
- ブラウザーでURLを開き、担当者アカウントでログインし、一覧・権限・保存を確認してください。
- 別拠点やVPNから接続できない場合は、管理担当者に許可範囲を確認します。ファイアウォールの全開放は行いません。
- 更新時は短時間アクセスできなくなります。利用の少ない時間帯に更新してください。
- 常駐タスクの停止・設定変更・Node.jsの削除は、これらの操作を使わずに行わないでください。
- 旧版はbackupsに残します。DBバックアップとは別です。保管容量は定期的に確認してください。
- エラーは画面とlogsへ出します。途中失敗時に無条件でWindowsやIISを再起動しないでください。

### 起動時のIIS確認でエラーになる場合

旧版 `CustomizeManager_20261202084827_74b4f2.zip` の起動確認では、大文字を含むサーバー名をそのままOriginヘッダーへ入れていたため、
アプリのOrigin検証により誤って起動失敗になる不具合がありました。新しいZIPではブラウザーと同じURL表記へ正規化します。
既存の `config\server.json` を小文字へ書き換えたり、アプリのOriginチェックを無効にしたりする必要はありません。
修正版ZIPを新しいフォルダーへ展開し、Update-App.cmd → Start-App.cmdの順に実行してください。
接続設定・担当者・既存データは変更しません。

IIS経由の確認で再び失敗した場合、受信したHTTP状態、期待する状態、APIのエラーメッセージを表示します。
IISがHTMLのエラーページを返した場合はJSON応答ではないことを明示し、400という状態番号だけで成功扱いにしません。
ログにパスワード・CookieやHTML応答全文は出力しません。
