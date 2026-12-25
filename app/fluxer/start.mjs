// Fluxer版ponde-uniを、Discord版・VXTらいおんと同じコンテナ内で
// 3つ目のクライアントとして起動する（同居方式）。
// Discord側はそのまま残し、Fluxer側へ並行して自動投稿と簡単なコマンドを提供する。
//
// FLUXER_BOT_TOKEN が未設定の間は起動をスキップし、Discord側には影響しない。

import { Client, Events } from "@fluxerjs/core";
import {
  loadFluxerConfig,
  resolveAllowedGuildId,
  missingAutoPostSettings,
} from "./config.mjs";
import { handleFluxerMessage } from "./commands.mjs";
import {
  runFluxerAutoPosts,
  scheduleFluxerAutoPosts,
} from "./auto-posts.mjs";
import aa from "../handlers/messageCreate/aa.mjs";
import { fluxerStampSong } from "./stamp-song.mjs";
import {
  isFluxerScheduleRequest,
  handleFluxerScheduleMessage,
  processPendingFluxerScheduleRequests,
  scheduleFluxerSchedulePolling,
} from "./schedule.mjs";

function guildList(client) {
  return [...(client.guilds?.values?.() ?? [])];
}

// Ready直後はコミュニティ名やチャンネル一覧がまだ同期されていないことがあるため、
// resolveで取得し直してからログへ出す（チャンネルID設定の確認用）。
export async function logGuildsAndChannels(client) {
  for (const cached of guildList(client)) {
    let guild = cached;
    try {
      guild = (await client.guilds.resolve(cached.id)) ?? cached;
    } catch (error) {
      console.error(`[fluxer] コミュニティ（${cached.id}）の取得に失敗しました:`, error);
    }
    console.log(`[fluxer] コミュニティ「${guild.name ?? ""}」(ID: ${guild.id})`);

    let channels = [...(guild.channels?.values?.() ?? [])];
    if (channels.length === 0) {
      channels = [...(client.channels?.values?.() ?? [])].filter(
        (channel) => channel.guildId === guild.id,
      );
    }
    if (channels.length === 0) {
      console.warn("[fluxer]   チャンネル一覧を取得できませんでした。");
    }
    for (const channel of channels) {
      console.log(
        `[fluxer]   チャンネル「${channel.name ?? "?"}」(ID: ${channel.id}, type: ${channel.type})`,
      );
    }
  }
}

export default async function startFluxerBot(env = process.env) {
  const config = loadFluxerConfig(env);
  if (!config.token) {
    console.log("[fluxer] FLUXER_BOT_TOKEN 未設定のため、Fluxer版は起動しません。");
    return null;
  }

  const client = new Client();
  const state = { allowedGuildId: config.guildId };

  client.once(Events.Ready, async () => {
    const name = client.user?.username ?? "ponde-uni";
    console.log(`[fluxer] ${name} がログインしました。参加コミュニティ: ${guildList(client).length}件`);
    await logGuildsAndChannels(client);

    state.allowedGuildId = resolveAllowedGuildId(
      config,
      guildList(client).map((guild) => guild.id),
    );
    if (state.allowedGuildId) {
      console.log(`[fluxer] 対象コミュニティ: ${state.allowedGuildId}`);
    } else {
      console.warn(
        "[fluxer] 対象コミュニティを判定できませんでした。FLUXER_GUILD_ID を設定してください。コマンドは無効のままです。",
      );
    }

    const missing = missingAutoPostSettings(config);
    if (missing.length > 0) {
      console.warn(
        `[fluxer] 自動投稿の未設定項目: ${missing.join(", ")}（設定されるまでその項目はスキップします）`,
      );
    }

    try {
      client.user?.setPresence({
        status: "online",
        customStatus: { text: "developed by @CRGB_2112" },
      });
    } catch (error) {
      console.error("[fluxer] ステータス設定に失敗しました:", error);
    }

    await runFluxerAutoPosts(client, config).catch((error) => {
      console.error("[fluxer] 起動時の自動投稿に失敗しました:", error);
    });
    scheduleFluxerAutoPosts(client, config);

    // スケジュール画像の投稿依頼（環境変数設定時のみ）。
    await processPendingFluxerScheduleRequests(client, config).catch((error) => {
      console.error("[fluxer] 起動時のスケジュール投稿依頼確認に失敗しました:", error);
    });
    scheduleFluxerSchedulePolling(client, config);
  });

  client.on(Events.MessageCreate, async (message) => {
    if (message.author?.id === client.user?.id) return;
    try {
      // 対象コミュニティ以外は一切処理しない。
      if (!state.allowedGuildId || message.guildId !== state.allowedGuildId) return;

      // スケジュール画像の投稿依頼（Webhook経由）はbot投稿でも処理する。
      if (isFluxerScheduleRequest(message, config)) {
        await handleFluxerScheduleMessage(message, client, config);
        return;
      }

      const handled = await handleFluxerMessage(message, {
        allowedGuildId: state.allowedGuildId,
        client,
        config,
        stampSong: fluxerStampSong,
      });
      if (handled) return;

      // キーワードAA返信（Discord版と共有）。
      await aa(message);

      // スタンプID取得・スタンプ楽曲（対象外・未設定時はログのみ）。
      await fluxerStampSong.handleMessage(message, client, config);
    } catch (error) {
      console.error("[fluxer] messageCreate の処理中にエラーが発生しました:", error);
    }
  });

  client.on(Events.GuildCreate, (guild) => {
    console.log(`[fluxer] コミュニティ「${guild.name}」(ID: ${guild.id}) に参加しました。`);
    if (!state.allowedGuildId && guildList(client).length === 1) {
      state.allowedGuildId = guild.id;
      console.log(`[fluxer] 対象コミュニティ: ${state.allowedGuildId}`);
    }
  });

  await client.login(config.token);
  return client;
}
