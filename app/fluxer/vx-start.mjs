// VXTらいおん（x.com→vxtwitter変換bot）のFluxer版を、同じコンテナ内で
// 4つ目のクライアントとして起動する（同居方式）。
// 変換ロジックはDiscord版と共通（app/vxbot/handler.mjs）で、
// 投稿まわりだけFluxerの形式に合わせる。
//
// 環境変数 VX_FLUXER_BOT_TOKEN が未設定の間は起動をスキップし、
// 他のbotには影響しない。

import { Client, Events } from "@fluxerjs/core";
import { handleMessage } from "../vxbot/handler.mjs";
import { decorateFluxerVxPayload } from "./vx-embed.mjs";

export { toFluxerPayload } from "./webhook.mjs";
import { sendViaWebhook, toFluxerPayload } from "./webhook.mjs";

// 共通ハンドラが期待する形へFluxerのメッセージを合わせる。
export async function adaptFluxerMessage(client, message) {
  const channel =
    message.channel ??
    (await client.channels.fetch(message.channelId).catch(() => null));
  return {
    content: message.content,
    author: message.author,
    member: message.member ?? null,
    guildId: message.guildId ?? null,
    attachments: message.attachments,
    channel: channel
      ? {
          id: channel.id,
          send: (payload) => channel.send(toFluxerPayload(payload)),
        }
      : null,
    reply: (payload) => message.reply(toFluxerPayload(payload)),
    delete: () => message.delete(),
    _rawChannel: channel,
  };
}

// 投稿者の名前・アイコンで投稿する（Webhook共通処理を使う）。
export async function sendAsAuthor(client, adapted, payload) {
  const displayName =
    adapted.member?.displayName ||
    adapted.author.displayName ||
    adapted.author.globalName ||
    adapted.author.username;
  const avatarUrl =
    adapted.member?.displayAvatarURL?.({ size: 256 }) ||
    adapted.author.displayAvatarURL?.({ size: 256 }) ||
    undefined;
  return sendViaWebhook(client, adapted._rawChannel, payload, {
    username: displayName,
    avatarUrl,
    webhookName: "VXTらいおん",
  });
}

export default async function startFluxerVxBot(env = process.env) {
  const token = env.VX_FLUXER_BOT_TOKEN?.trim();
  if (!token) {
    console.log("[fluxer-vx] VX_FLUXER_BOT_TOKEN 未設定のため、Fluxer版VXTらいおんは起動しません。");
    return null;
  }

  const client = new Client();

  client.once(Events.Ready, () => {
    const guildCount = [...(client.guilds?.values?.() ?? [])].length;
    console.log(
      `[fluxer-vx] ${client.user?.username ?? "VXTらいおん"} がログインしました。参加コミュニティ: ${guildCount}件`,
    );
    try {
      client.user?.setPresence({
        status: "online",
        customStatus: { text: "developed by @CRGB_2112" },
      });
    } catch (error) {
      console.error("[fluxer-vx] ステータス設定に失敗しました:", error);
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    if (message.author?.id === client.user?.id) return;
    try {
      const adapted = await adaptFluxerMessage(client, message);
      if (!adapted.channel) return;
      await handleMessage(adapted, {
        sendAsAuthor: (msg, payload) => sendAsAuthor(client, msg, payload),
        deleteOriginal: env.VX_DELETE_ORIGINAL !== "false",
        suppressOriginalEmbed: false, // Fluxerには埋め込み抑制の操作が無い
        maxUrlsPerMessage: Number(env.VX_MAX_URLS_PER_MESSAGE ?? 5) || 5,
        // Fluxerではvxtwitterリンクが展開されないためEmbedで擬似表示する。
        decoratePayload: decorateFluxerVxPayload,
      });
    } catch (err) {
      console.error("[fluxer-vx] messageCreate の処理中にエラーが発生しました:", err);
    }
  });

  await client.login(token);
  return client;
}
