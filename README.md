<img src="icon.png" width="96" alt="VeriGate">

# VeriGate

GoogleログインとVPNチェックを通った人にロールを付けるDiscord Botです。

## 使い方
管理者がパネルを置きたいチャンネルで `/setup` を実行します。

| 項目 | 内容 |
|---|---|
| `role` | 認証後に付けるロール。必須 |
| `title` | 見出し |
| `description` | 説明文。`\n` で改行 |
| `button` | ボタンの文字 |
| `button_color` | green、blue、gray、red |
| `color` | 枠の色。`#4cc38a` の形式 |
| `image` | パネルの画像 |
| `footer` | 下部の小さな文字 |

ボタンを押した人は、届いたURLからGoogleでログインします。VPNを使っておらず、そのGoogleアカウントが同じサーバーの他の人に使われていなければ認証完了です。

## 必要なもの
Node.js 20以上と、Discord、Google Cloud、proxycheck.io、Renderのアカウント。

## セットアップ

### Discord
1. [Developer Portal](https://discord.com/developers/applications)でBotを作り、Tokenを控えます。
2. `bot` と `applications.commands` のスコープ、ロールの管理、チャンネルの管理、チャンネルを見る、メッセージを送信、メッセージ履歴を読む、埋め込みリンク、ファイルを添付の権限を付けて招待します。
3. Botのロールを、認証ロールより上に置きます。

### Google Cloud
1. OAuth同意画面を設定して本番に公開します。
2. ウェブアプリケーション用のOAuthクライアントを作ります。
3. リダイレクトURIに `https://アプリ名.onrender.com/callback` を登録します。

### Render
1. proxycheck.ioのAPIキーを用意します。
2. リポジトリをつないでWeb Serviceを作ります。
3. Build Commandは `npm install`、Start Commandは `npm start` です。
4. 次の環境変数を登録します。

| 変数 | 内容 |
|---|---|
| `DISCORD_TOKEN` | BotのToken |
| `BASE_URL` | RenderのURL。末尾の `/` は不要 |
| `GOOGLE_CLIENT_ID` | GoogleのクライアントID |
| `GOOGLE_CLIENT_SECRET` | Googleのクライアントシークレット |
| `PROXYCHECK_KEY` | proxycheck.ioのAPIキー |
| `STATE_SECRET` | 32文字以上のランダムな文字列 |

### UptimeRobot
`https://アプリ名.onrender.com/health` を5分間隔で監視します。

## ローカルで動かす
`.env.example` を `.env` にコピーして値を入れます。

    npm install
    node --env-file=.env index.js

## うまく動かないとき
- `redirect_uri_mismatch` が出る場合は、`BASE_URL` とGoogleに登録したURIをそろえてください。
- ロールが付かない場合は、Botの権限とロールの順番を確認してください。
- `/setup` が出ない場合は、招待時のスコープを確認し、Discordを再読み込みしてください。

## ログと個人情報
初回の `/setup` で非公開の `verigate-log` チャンネルが作られ、認証、VPN検出、重複の結果が流れます。
IPアドレスは一部を、メールアドレスは `ko******na@gmail.com` のように先頭と末尾の2文字だけ残して記録します。IPアドレスはVPNチェックのためproxycheck.ioにも送ります。
重複チェックの記録もこのチャンネルに保存されるため、投稿を消すと記録も消えます。
削除の依頼があれば、該当ユーザーの投稿を消してBotを再起動してください。
運営する人は、問い合わせ先とプライバシーポリシーを用意してください。

## 注意
Botは1台だけで動かしてください。
VPNチェックは完全ではありません。複数のGoogleアカウントを使う人や、他人にURLを渡して認証してもらう行為は防げません。
`STATE_SECRET` を変えると、過去の重複チェックが効かなくなります。
`.env` はコミットしないでください。

## ライセンス
MIT License
