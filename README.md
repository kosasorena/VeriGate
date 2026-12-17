<img src="icon.png" width="96" alt="VeriGate">

# VeriGate

GoogleログインとVPNチェックを通った人にロールを付けるDiscord Botです。

## 使い方
サーバーに導入して `/setup` を実行すると認証ボタンが出ます。
ボタンを押した人は、届いたURLからGoogleでログインします。VPNを使っておらず、そのGoogleアカウントが他の人に使われていなければ認証完了です。

## 必要なもの
Node.js 20以上と、Discord、Google Cloud、proxycheck.io、Upstash、Renderのアカウント。

## セットアップ

### Discord
1. [Developer Portal](https://discord.com/developers/applications)でBotを作り、Tokenを控えます。
2. `bot` と `applications.commands` のスコープ、ロールの管理権限を付けて招待します。
3. Botのロールを、認証ロールより上に置きます。

### Google Cloud
1. OAuth同意画面を設定して本番に公開します。
2. ウェブアプリケーション用のOAuthクライアントを作ります。
3. リダイレクトURIに `https://アプリ名.onrender.com/callback` を登録します。

### Render
1. proxycheck.ioのAPIキーと、UpstashのRedisを用意します。
2. リポジトリをつないでWeb Serviceを作ります。
3. Build Commandは `npm install`、Start Commandは `npm start` です。
4. 次の環境変数を登録します。

| 変数 | 内容 |
|---|---|
| `DISCORD_TOKEN` | BotのToken |
| `GUILD_ID` | サーバーID |
| `ROLE_ID` | 認証ロールのID |
| `BASE_URL` | RenderのURL。末尾の `/` は不要 |
| `GOOGLE_CLIENT_ID` | GoogleのクライアントID |
| `GOOGLE_CLIENT_SECRET` | Googleのクライアントシークレット |
| `PROXYCHECK_KEY` | proxycheck.ioのAPIキー |
| `UPSTASH_REDIS_REST_URL` | UpstashのREST URL |
| `UPSTASH_REDIS_REST_TOKEN` | UpstashのREST Token |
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
- `/setup` が出ない場合は、`GUILD_ID` と招待時のスコープを確認してください。

## 個人情報の扱い
IPアドレスはVPNチェックのためproxycheck.ioに送ります。VeriGateのデータベースには保存しません。
GoogleアカウントIDはハッシュ化し、DiscordのユーザーIDと一緒に期限なしで保存します。
削除の依頼があれば、Upstashで該当ユーザーの `google:` キーを消してください。
運営する人は、問い合わせ先とプライバシーポリシーを用意してください。

## 注意
VPNチェックは完全ではありません。複数のGoogleアカウントを使う人や、他人にURLを渡して認証してもらう行為は防げません。
`STATE_SECRET` を変えると、過去の重複チェックが効かなくなります。
`.env` はコミットしないでください。

## ライセンス
MIT License
