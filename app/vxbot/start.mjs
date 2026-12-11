// x.com → vxtwitter 変換bot（別Discordアプリ）を、ponde-uniと同じ
// コンテナ内で2つ目のクライアントとして起動する（同居方式）。
// Koyebの無料インスタンス枠が1つだけのため、サービスを分けずに常時稼働させる。
// 元の単体版: https://github.com/ChanYamaRGB/x-vxtwitter-ja-bot
//
// 環境変数 VX_DISCORD_TOKEN が未設定の間は起動をスキップし、
// ponde-uni本体には影響しない。

import { Client, GatewayIntentBits, AttachmentBuilder } from 'discord.js';
import { handleMessage } from './handler.mjs';

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

async function downloadMedia(media) {
  const res = await fetch(media.url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Discordbot/2.0)' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return null;
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_ATTACHMENT_BYTES) return null;
  const buffer = Buffer.from(await res.arrayBuffer());
  return buffer.length <= MAX_ATTACHMENT_BYTES ? buffer : null;
}

function makeAttachment(buffer, { name, description, spoiler }) {
  return new AttachmentBuilder(buffer, {
    name,
    description: description || undefined,
    spoiler,
  });
}

export default async function startVxBot() {
  const token = process.env.VX_DISCORD_TOKEN;
  if (!token) {
    console.log('[vxbot] VX_DISCORD_TOKEN 未設定のため、変換botは起動しません。');
    return null;
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.DirectMessages,
    ],
  });

  client.once('ready', () => {
    console.log(`[vxbot] ${client.user.tag} がログインしました。参加サーバー: ${client.guilds.cache.size}件`);
  });

  client.on('messageCreate', async (message) => {
    if (message.author.id === client.user?.id) return;
    try {
      await handleMessage(message, {
        downloadMedia,
        makeAttachment,
        suppressOriginalEmbed: process.env.VX_SUPPRESS_ORIGINAL_EMBED !== 'false',
        maxUrlsPerMessage: Number(process.env.VX_MAX_URLS_PER_MESSAGE ?? 5) || 5,
      });
    } catch (err) {
      console.error('[vxbot] messageCreate の処理中にエラーが発生しました:', err);
    }
  });

  await client.login(token);
  return client;
}
