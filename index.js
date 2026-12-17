const crypto = require('crypto');
const express = require('express');
const { Redis } = require('@upstash/redis');
const { Client, GatewayIntentBits, Events, ActionRowBuilder, ButtonBuilder,
  ButtonStyle, PermissionFlagsBits, MessageFlags } = require('discord.js');

const env = process.env;
for (const k of ['DISCORD_TOKEN','GUILD_ID','ROLE_ID','BASE_URL','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET',
  'PROXYCHECK_KEY','UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN','STATE_SECRET']) {
  if (!env[k]) throw new Error(`環境変数 ${k} がありません`);
}
const redis = Redis.fromEnv();
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const REDIRECT = `${env.BASE_URL}/callback`;
const hmac = (s) => crypto.createHmac('sha256', env.STATE_SECRET).update(s).digest('base64url');

function makeState(userId) {
  const body = `${userId}.${Date.now() + 10 * 60 * 1000}`;
  return `${body}.${hmac(body)}`;
}
function readState(state) {
  const [id, exp, sig] = String(state || '').split('.');
  if (!sig) return null;
  const a = Buffer.from(sig), b = Buffer.from(hmac(`${id}.${exp}`));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return Number(exp) > Date.now() ? id : null;
}

client.once(Events.ClientReady, async () => {
  const guild = await client.guilds.fetch(env.GUILD_ID);
  await guild.commands.set([{ name: 'setup', description: '認証パネルを設置',
    default_member_permissions: String(PermissionFlagsBits.Administrator) }]);
  console.log(`ログイン: ${client.user.tag}`);
});

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (i.isChatInputCommand() && i.commandName === 'setup') {
      const button = new ButtonBuilder().setCustomId('verify').setLabel('認証する').setStyle(ButtonStyle.Success);
      await i.reply({ content: '下のボタンから認証してください。',
        components: [new ActionRowBuilder().addComponents(button)] });
    } else if (i.isButton() && i.customId === 'verify') {
      await i.reply({ flags: MessageFlags.Ephemeral,
        content: `10分以内に開いてください。このURLは他人に渡さないでください。\n${env.BASE_URL}/verify?state=${makeState(i.user.id)}` });
    }
  } catch (e) { console.error(e); }
});

const app = express();
app.set('trust proxy', 1);
const page = (res, title, body, code = 200) => res.status(code).send(
  `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title><body style="font-family:sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.8">
  <h1>${title}</h1>${body}</body></html>`);

app.get('/health', (req, res) => res.send('ok'));

app.get('/verify', (req, res) => {
  if (!readState(req.query.state)) return page(res, 'URLが無効です', '<p>Discordのボタンからやり直してください。</p>', 400);
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code',
    scope: 'openid', state: req.query.state, prompt: 'select_account' });
  page(res, 'VeriGate', `<p>認証のため、次の情報を扱います。</p>
  <ul><li>IPアドレス：VPN判定のためproxycheck.ioに送信します（当サービスには保存しません）</li>
  <li>GoogleアカウントID：重複防止のため、DiscordのユーザーIDと組にしてハッシュ化して保存します</li></ul>
  <p>削除を希望する場合はサーバー管理者に連絡してください。</p>
  <p><a href="${url}">同意してGoogleでログイン</a></p>`);
});

app.get('/callback', async (req, res) => {
  try {
    const userId = readState(req.query.state);
    if (!userId || !req.query.code) return page(res, '認証できません', '<p>Discordからやり直してください。</p>', 400);

    const ip = req.get('cf-connecting-ip') || req.ip;
    const check = await (await fetch(`https://proxycheck.io/v2/${encodeURIComponent(ip)}?key=${env.PROXYCHECK_KEY}&vpn=1`)).json();
    if (!['ok', 'warning'].includes(check.status) || !check[ip]) throw new Error(`proxycheck: ${check.status}`);
    if (check[ip].proxy === 'yes') return page(res, 'VPNを検出しました', '<p>VPNやプロキシを切って、Discordからやり直してください。誤判定の場合は管理者に連絡してください。</p>', 403);

    const token = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
      body: new URLSearchParams({ code: req.query.code, client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: REDIRECT, grant_type: 'authorization_code' }) })).json();
    if (!token.id_token) throw new Error('Googleトークン取得失敗');
    const { sub } = JSON.parse(Buffer.from(token.id_token.split('.')[1], 'base64url'));

    const key = `google:${hmac(sub)}`;
    await redis.set(key, userId, { nx: true });
    if (String(await redis.get(key)) !== userId) return page(res, '認証できません', '<p>このGoogleアカウントは別のユーザーが使用済みです。</p>', 403);

    const guild = await client.guilds.fetch(env.GUILD_ID);
    const member = await guild.members.fetch(userId);
    await member.roles.add(env.ROLE_ID);
    page(res, '認証完了', '<p>Discordに戻ってください。</p>');
  } catch (e) {
    console.error(e.message);
    page(res, 'エラーが発生しました', '<p>時間をおいてやり直すか、管理者に連絡してください。</p>', 500);
  }
});

app.listen(env.PORT || 3000);
client.login(env.DISCORD_TOKEN);
