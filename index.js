const crypto = require('crypto');
const express = require('express');
const { Client, GatewayIntentBits, Events, ActionRowBuilder, ButtonBuilder,
  ButtonStyle, PermissionFlagsBits, MessageFlags, EmbedBuilder,
  SlashCommandBuilder, InteractionContextType, ChannelType } = require('discord.js');

const env = process.env;
for (const k of ['DISCORD_TOKEN','BASE_URL','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET',
  'PROXYCHECK_KEY','STATE_SECRET']) {
  if (!env[k]) throw new Error(`環境変数 ${k} がありません`);
}
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const REDIRECT = `${env.BASE_URL}/callback`;
const hmac = (s) => crypto.createHmac('sha256', env.STATE_SECRET).update(s).digest('base64url');

function makeState(guildId, roleId, logId, userId) {
  const body = `${guildId}.${roleId}.${logId}.${userId}.${Date.now() + 10 * 60 * 1000}`;
  return `${body}.${hmac(body)}`;
}
function readState(state) {
  const parts = String(state || '').split('.');
  if (parts.length !== 6) return null;
  const sig = parts.pop();
  const a = Buffer.from(sig), b = Buffer.from(hmac(parts.join('.')));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const [guildId, roleId, logId, userId, exp] = parts;
  return Number(exp) > Date.now() ? { guildId, roleId, logId, userId } : null;
}

const LOG_TOPIC = 'VeriGate認証ログ。投稿を消すと重複チェックの記録も消えます。';
async function getLogChannel(guild) {
  const channels = await guild.channels.fetch();
  const found = channels.find((c) => c?.type === ChannelType.GuildText && c.topic === LOG_TOPIC);
  if (found) return found;
  return guild.channels.create({ name: 'verigate-log', type: ChannelType.GuildText, topic: LOG_TOPIC,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory] }
    ] });
}

const maskIp = (ip) => ip.includes(':') ? `${ip.split(':').slice(0, 2).join(':')}:****` : `${ip.split('.').slice(0, 2).join('.')}.*.*`;
function maskEmail(email) {
  const [name, domain] = (email || '').split('@');
  if (!domain) return '不明';
  const masked = name.length > 4
    ? name.slice(0, 2) + '*'.repeat(name.length - 4) + name.slice(-2)
    : name[0] + '*'.repeat(Math.max(name.length - 1, 1));
  return `\`${masked}@${domain}\``;
}

const records = new Map();
async function loadRecords(channel) {
  if (records.has(channel.id)) return records.get(channel.id);
  const found = new Map();
  let before;
  for (;;) {
    const batch = await channel.messages.fetch({ limit: 100, before });
    for (const m of batch.values()) {
      const match = m.author.id === client.user.id && m.content.match(/<@(\d+)> key:([\w-]+)/);
      if (match) found.set(match[2], match[1]);
    }
    if (batch.size < 100) break;
    before = batch.last().id;
  }
  records.set(channel.id, found);
  return found;
}

let queue = Promise.resolve();
function claim(channel, key, userId, info) {
  const task = queue.then(async () => {
    const found = await loadRecords(channel);
    if (found.has(key)) return found.get(key) === userId;
    await channel.send({ content: `✅ 認証成功 <@${userId}> key:${key}\n${info}`, allowedMentions: { parse: [] } });
    found.set(key, userId);
    return true;
  });
  queue = task.catch(() => {});
  return task;
}

const STYLES = { green: ButtonStyle.Success, blue: ButtonStyle.Primary, gray: ButtonStyle.Secondary, red: ButtonStyle.Danger };
const setup = new SlashCommandBuilder().setName('setup').setDescription('認証パネルを設置します')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .setContexts(InteractionContextType.Guild)
  .addRoleOption((o) => o.setName('role').setDescription('認証後に付けるロール').setRequired(true))
  .addStringOption((o) => o.setName('title').setDescription('パネルの見出し').setMaxLength(256))
  .addStringOption((o) => o.setName('description').setDescription('説明文。\\n で改行').setMaxLength(2000))
  .addStringOption((o) => o.setName('button').setDescription('ボタンの文字').setMaxLength(80))
  .addStringOption((o) => o.setName('button_color').setDescription('ボタンの色')
    .addChoices(...Object.keys(STYLES).map((v) => ({ name: v, value: v }))))
  .addStringOption((o) => o.setName('color').setDescription('枠の色。例 #4cc38a'))
  .addAttachmentOption((o) => o.setName('image').setDescription('パネルの画像'))
  .addStringOption((o) => o.setName('footer').setDescription('下部の小さな文字').setMaxLength(2048));

async function sendPanel(i) {
  const fail = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });
  const role = await i.guild.roles.fetch(i.options.getRole('role').id);
  const me = await i.guild.members.fetchMe();
  const owner = i.guild.ownerId === i.user.id;
  if (role.id === i.guild.id || role.managed) return fail('このロールは指定できません。');
  if (role.permissions.any([PermissionFlagsBits.Administrator, PermissionFlagsBits.ManageGuild,
    PermissionFlagsBits.ManageRoles, PermissionFlagsBits.BanMembers])) return fail('管理権限を持つロールは指定できません。');
  if (!owner && role.comparePositionTo(i.member.roles.highest) >= 0) return fail('自分より上のロールは指定できません。');
  if (!role.editable) return fail('Botのロールを指定ロールより上に移動し、ロールの管理権限を付けてください。');

  const color = i.options.getString('color') ?? '#4cc38a';
  if (!/^#[0-9a-f]{6}$/i.test(color)) return fail('色は #4cc38a の形式で指定してください。');
  const image = i.options.getAttachment('image');
  if (image && !image.contentType?.startsWith('image/')) return fail('画像ファイルを指定してください。');

  const embed = new EmbedBuilder().setColor(color)
    .setTitle(i.options.getString('title') ?? '認証')
    .setDescription((i.options.getString('description') ?? '下のボタンから認証してください。').replaceAll('\\n', '\n'));
  const footer = i.options.getString('footer');
  if (footer) embed.setFooter({ text: footer });
  const files = [];
  if (image) {
    const name = `panel.${image.contentType.split('/')[1].split('+')[0]}`;
    files.push({ attachment: image.url, name });
    embed.setImage(`attachment://${name}`);
  }
  const button = new ButtonBuilder().setCustomId(`verify:${role.id}`)
    .setLabel(i.options.getString('button') ?? '認証する')
    .setStyle(STYLES[i.options.getString('button_color') ?? 'green']);

  await i.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const log = await getLogChannel(i.guild);
    button.setCustomId(`verify:${role.id}:${log.id}`);
    await i.channel.send({ embeds: [embed], files, components: [new ActionRowBuilder().addComponents(button)] });
    await i.editReply('パネルを設置しました。');
  } catch (e) {
    console.error(e.message);
    await i.editReply('設置できませんでした。Botのチャンネル管理権限と送信権限を確認してください。');
  }
}

client.once(Events.ClientReady, async () => {
  await client.application.commands.set([setup.toJSON()]);
  console.log(`ログイン: ${client.user.tag}`);
});

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (i.isChatInputCommand() && i.commandName === 'setup') {
      await sendPanel(i);
    } else if (i.isButton() && i.customId.startsWith('verify:')) {
      const [, roleId, logId] = i.customId.split(':');
      if (!logId) return void await i.reply({ flags: MessageFlags.Ephemeral, content: 'このパネルは古いため、管理者が置き直してください。' });
      const state = makeState(i.guildId, roleId, logId, i.user.id);
      await i.reply({ flags: MessageFlags.Ephemeral,
        content: `10分以内に開いてください。このURLは他人に渡さないでください。\n${env.BASE_URL}/verify?state=${state}` });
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
    scope: 'openid email', state: req.query.state, prompt: 'select_account' });
  page(res, 'VeriGate', `<p>認証のため、次の情報を扱います。</p>
  <ul><li>IPアドレス：VPN判定のためproxycheck.ioに送り、一部を伏せてログに記録します</li>
  <li>メールアドレス：一部を伏せてログに記録します</li>
  <li>GoogleアカウントID：重複防止のためハッシュ化し、DiscordのユーザーIDと一緒に記録します</li></ul>
  <p>ログはサーバーの管理者が閲覧できます。</p>
  <p>削除を希望する場合はサーバー管理者に連絡してください。</p>
  <p><a href="${url}">同意してGoogleでログイン</a></p>`);
});

app.get('/callback', async (req, res) => {
  try {
    const data = readState(req.query.state);
    if (!data || !req.query.code) return page(res, '認証できません', '<p>Discordからやり直してください。</p>', 400);

    const token = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
      body: new URLSearchParams({ code: req.query.code, client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: REDIRECT, grant_type: 'authorization_code' }) })).json();
    if (!token.id_token) throw new Error('Googleトークン取得失敗');
    const { sub, email } = JSON.parse(Buffer.from(token.id_token.split('.')[1], 'base64url'));

    const ip = req.get('cf-connecting-ip') || req.ip;
    const check = await (await fetch(`https://proxycheck.io/v2/${encodeURIComponent(ip)}?key=${env.PROXYCHECK_KEY}&vpn=1`)).json();
    if (!['ok', 'warning'].includes(check.status) || !check[ip]) throw new Error(`proxycheck: ${check.status}`);
    const { guildId, roleId, logId, userId } = data;
    const guild = await client.guilds.fetch(guildId);
    const log = await guild.channels.fetch(logId);
    const note = (text) => log.send({ content: `<@${userId}> ${text}`, allowedMentions: { parse: [] } });
    if (check[ip].proxy === 'yes') {
      await note(`❌ VPN検出\nIP: ${maskIp(ip)}\nメール: ${maskEmail(email)}\nVPN: あり`);
      return page(res, 'VPNを検出しました', '<p>VPNやプロキシを切って、Discordからやり直してください。誤判定の場合は管理者に連絡してください。</p>', 403);
    }

    const info = `IP: ${maskIp(ip)}\nメール: ${maskEmail(email)}\nVPN: なし`;
    if (!(await claim(log, hmac(`${guildId}:${sub}`), userId, info))) {
      await note(`⚠️ 重複アカウント\n${info}`);
      return page(res, '認証できません', '<p>このGoogleアカウントは別のユーザーが使用済みです。</p>', 403);
    }

    const member = await guild.members.fetch(userId);
    await member.roles.add(roleId);
    page(res, '認証完了', '<p>Discordに戻ってください。</p>');
  } catch (e) {
    console.error(e.message);
    page(res, 'エラーが発生しました', '<p>時間をおいてやり直すか、管理者に連絡してください。</p>', 500);
  }
});

app.listen(env.PORT || 3000);
client.login(env.DISCORD_TOKEN);
