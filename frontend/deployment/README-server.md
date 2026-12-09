# サーバーでの操作

1. 最初の環境準備は、このZIPに同梱される `README-server-setup.md` に従います。
2. 初回のDB接続設定・既存の手動起動からの移行を確認します。
3. `C:\Apps\CustomizeManager\incoming\<新しい版>` のような新しいフォルダーへ本ZIPを展開します。
4. 初回は **Update-App.cmd → Start-App.cmd** の順に実行します。
5. 更新時は毎回、新しく展開したZIPの **Update-App.cmd** を使います。

利用URLは `http://10005299V14.nisseicom.co.jp` です。Node.jsは `127.0.0.1:3001` のみで待ち受け、社内クライアントはIIS経由でアクセスします。
このZIPには初回環境の詳細ガイド `README-server-setup.md` も同梱します。

| ファイル | 操作 |
| --- | --- |
| `Update-App.cmd` | ZIPの版を検証・配備。稼働中ならアプリのみ更新・再起動。初回は専用IISサイト・常駐タスクを作成 |
| `Start-App.cmd` | 配備済みのアプリを起動し、IIS経由で確認 |
| `Stop-App.cmd` | CustomizeManagerだけを停止。Windows、DB、IIS、Default Web Siteは停止しない |

各ファイルをサーバー上でダブルクリックしてください。管理者承認が必要な操作ではWindowsのUACが表示されます。
UACを無効化したり、実行ポリシーを変更したりしないでください。

DB接続設定は別途、安全に一度だけ配置し、配布ZIPに含めないでください。
