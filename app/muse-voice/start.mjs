// muse-voice（別Discordアプリ）を、ponde-uniと同じコンテナ内で
// 5つ目のクライアントとして起動する（同居方式）。
//
// 役割分担:
//   このクライアント（Koyeb）= Discord通話の「耳と口」
//     発話を録音して専用チャンネルへwav添付で送り、返答wavを再生する。
//   Muse側（VM）= 文字起こし（chibi-asr）・返答・音声合成（chibi-tts）
//     VMからは通話のUDPが出られないため、この分担にしている。
//
// 環境変数:
//   MUSE_VOICE_TOKEN            未設定の間は起動をスキップし、他に影響しない
//   MUSE_VOICE_DB_CHANNEL_ID    受け渡し用の非公開テキストチャンネルID
//   MUSE_VOICE_ALLOWED_USER_IDS コマンドを受け付けるユーザーID（カンマ区切り。
//                               未設定の間はサーバー所有者のみ）
//   MUSE_VOICE_GUILD_ID         任意。設定するとそのサーバー以外では反応しない。
//                               ponde-uni本体の対象サーバー判定は流用しない
//                               （muse-voiceの招待先が別サーバーの場合があるため）
//
// Discord側のコマンド（スラッシュ／従来形式の両対応）:
//   /muse-join / /muse-leave / /muse-say / /muse-voice / /muse-ping
//   !muse-join / !muse-leave / !muse-say 文章 / !muse-voice mio|yamato / !muse-ping

import { Client, GatewayIntentBits, ActivityType, AttachmentBuilder } from "discord.js";
import {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  EndBehaviorType,
  StreamType,
  entersState,
} from "@discordjs/voice";
import prism from "prism-media";
import { discordPcmTo16kMono, encodeWav, rmsInt16 } from "./audio.mjs";
import { TYPES, decodeMessage, encodeMessage, newId } from "./protocol.mjs";
import { SLASH_COMMANDS, SLASH_COMMAND_NAMES } from "./commands.mjs";

const SILENCE_MS = 800;

export default async function startMuseVoice() {
  const token = process.env.MUSE_VOICE_TOKEN;
  if (!token) {
    console.log("[muse-voice] MUSE_VOICE_TOKEN 未設定のため、muse-voiceは起動しません。");
    return null;
  }
  const dbChannelId = process.env.MUSE_VOICE_DB_CHANNEL_ID || "";
  const allowedUserIds = (process.env.MUSE_VOICE_ALLOWED_USER_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedGuildId = process.env.MUSE_VOICE_GUILD_ID || "";

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildVoiceStates,
    ],
  });

  const state = {
    connection: null,
    guildId: null,
    voiceChannelId: null,
    textChannelId: null,
    voice: "mio",
    speaking: false,
    recordingUsers: new Set(),
    playQueue: [],
    utteranceMessages: new Map(), // utterance id -> dbチャンネルのメッセージID
  };

  const player = createAudioPlayer();
  player.on("error", (err) => console.error("[muse-voice] player error:", err.message));
  player.on(AudioPlayerStatus.Idle, () => {
    state.speaking = false;
    void playNext();
  });

  async function dbChannel() {
    if (!dbChannelId) return null;
    const channel = await client.channels.fetch(dbChannelId).catch(() => null);
    return channel?.isTextBased?.() ? channel : null;
  }

  async function postToDb(payload, attachment) {
    const channel = await dbChannel();
    if (!channel) {
      console.error("[muse-voice] MUSE_VOICE_DB_CHANNEL_ID のチャンネルが見つかりません。");
      return null;
    }
    return channel.send({
      content: encodeMessage(payload),
      ...(attachment ? { files: [attachment] } : {}),
    });
  }

  // ---------- 再生 ----------
  async function playNext() {
    if (state.speaking) return;
    const item = state.playQueue.shift();
    if (!item) return;
    if (!state.connection) {
      console.log("[muse-voice] 通話に参加していないため、返答の再生をスキップします。");
      await cleanupMessages(item);
      return playNext();
    }
    state.speaking = true;
    try {
      const resource = createAudioResource(item.url, {
        inputType: StreamType.Arbitrary,
      });
      player.play(resource);
      await entersState(player, AudioPlayerStatus.Playing, 15_000).catch(() => {});
      await entersState(player, AudioPlayerStatus.Idle, 180_000);
    } catch (err) {
      console.error("[muse-voice] 再生に失敗しました:", err.message);
    } finally {
      state.speaking = false;
      await cleanupMessages(item);
      void playNext();
    }
  }

  async function cleanupMessages(item) {
    const channel = await dbChannel();
    if (!channel) return;
    const ids = [item.messageId];
    if (item.inReplyTo && state.utteranceMessages.has(item.inReplyTo)) {
      ids.push(state.utteranceMessages.get(item.inReplyTo));
      state.utteranceMessages.delete(item.inReplyTo);
    }
    for (const id of ids) {
      if (id) await channel.messages.delete(id).catch(() => {});
    }
  }

  // ---------- 受信 ----------
  async function handleUtterance(userId, pcm48kStereo) {
    const samples = discordPcmTo16kMono(pcm48kStereo);
    const seconds = samples.length / 16_000;
    if (seconds < 0.4 || rmsInt16(samples) < 0.004) return;
    const guild = client.guilds.cache.get(state.guildId);
    const member = guild?.members?.cache?.get(userId);
    const id = newId("utt");
    const wav = encodeWav(samples, 16_000);
    const message = await postToDb(
      {
        type: TYPES.utterance,
        id,
        userId,
        userName: member?.displayName ?? member?.user?.username ?? userId,
        guildId: state.guildId,
        voiceChannelId: state.voiceChannelId,
        textChannelId: state.textChannelId,
        voice: state.voice,
        seconds: Number(seconds.toFixed(2)),
      },
      new AttachmentBuilder(wav, { name: `${id}.wav` }),
    );
    if (message) state.utteranceMessages.set(id, message.id);
    console.log(`[muse-voice] utterance ${id} ${seconds.toFixed(1)}s from ${userId}`);
  }

  function subscribeToUser(userId) {
    if (!state.connection || state.recordingUsers.has(userId)) return;
    state.recordingUsers.add(userId);
    const opusStream = state.connection.receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: SILENCE_MS },
    });
    const decoder = new prism.opus.Decoder({
      rate: 48_000,
      channels: 2,
      frameSize: 960,
    });
    const chunks = [];
    let total = 0;
    const maxBytes = 48_000 * 2 * 2 * 60; // 最大60秒
    opusStream.pipe(decoder);
    decoder.on("data", (chunk) => {
      if (total < maxBytes) {
        chunks.push(chunk);
        total += chunk.length;
      }
    });
    decoder.on("end", () => {
      state.recordingUsers.delete(userId);
      if (state.speaking) return; // 自分の声の回り込みを拾わない
      void handleUtterance(userId, Buffer.concat(chunks));
    });
    decoder.on("error", (err) => {
      console.error("[muse-voice] decoder error:", err.message);
      state.recordingUsers.delete(userId);
    });
    opusStream.on("error", (err) =>
      console.error("[muse-voice] opus stream error:", err.message),
    );
  }

  // ---------- 参加・退出 ----------
  async function join(voiceChannel, textChannelId) {
    if (state.connection && state.voiceChannelId === voiceChannel.id) {
      if (textChannelId) state.textChannelId = textChannelId;
      return;
    }
    if (state.connection) leave();
    const connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: voiceChannel.guild.id,
      adapterCreator: voiceChannel.guild.voiceAdapterCreator,
      selfDeaf: false, // 聞くために必須
      selfMute: false,
    });
    state.connection = connection;
    state.guildId = voiceChannel.guild.id;
    state.voiceChannelId = voiceChannel.id;
    if (textChannelId) state.textChannelId = textChannelId;
    connection.subscribe(player);
    connection.receiver.speaking.on("start", (userId) => {
      const member = voiceChannel.guild.members.cache.get(userId);
      if (member?.user?.bot) return;
      subscribeToUser(userId);
    });
    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        console.log("[muse-voice] voice disconnected; destroying connection");
        leave();
      }
    });
    connection.on("error", (err) =>
      console.error("[muse-voice] connection error:", err.message),
    );
    await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
    console.log(`[muse-voice] joined voice channel ${voiceChannel.id}`);
    // Muse側に挨拶の合成を依頼する（受け渡し全体の疎通確認も兼ねる）
    await postToDb({
      type: TYPES.event,
      id: newId("evt"),
      event: "joined",
      guildId: state.guildId,
      voiceChannelId: state.voiceChannelId,
      textChannelId: state.textChannelId,
      voice: state.voice,
    });
  }

  function leave() {
    try {
      state.connection?.destroy();
    } catch {
      // 既に切れている場合は無視
    }
    state.connection = null;
    state.voiceChannelId = null;
    state.recordingUsers.clear();
  }

  function ignoreReason({ guildId, userId, ownerId }) {
    if (allowedGuildId && guildId !== allowedGuildId) {
      return `guild ${guildId} is not MUSE_VOICE_GUILD_ID`;
    }
    if (allowedUserIds.length > 0) {
      return allowedUserIds.includes(userId)
        ? null
        : `user ${userId} is not in MUSE_VOICE_ALLOWED_USER_IDS (${allowedUserIds.length} ids)`;
    }
    return ownerId === userId
      ? null
      : `user ${userId} is not the guild owner`;
  }

  // スラッシュコマンドと従来形式で共通のコマンド実行。
  // command は "muse-join" 形式、reply は文字列を返す関数。
  async function executeCommand({ command, arg, member, channelId, reply }) {
    if (command === "muse-ping") {
      await reply("pong。通話に参加できます。");
    } else if (command === "muse-join") {
      const voiceChannel = member?.voice?.channel;
      if (!voiceChannel) {
        await reply("先にボイスチャンネルへ入ってから、もう一度送ってください。");
        return;
      }
      if (!dbChannelId) {
        await reply("受け渡し用チャンネル（MUSE_VOICE_DB_CHANNEL_ID）が未設定です。");
        return;
      }
      await join(voiceChannel, channelId);
      await reply(`「${voiceChannel.name}」に参加しました。話しかけてください。`);
    } else if (command === "muse-leave") {
      leave();
      await reply("通話から退出しました。");
    } else if (command === "muse-say") {
      if (!state.connection) {
        await reply("まだ通話に参加していません。/muse-join を先に送ってください。");
        return;
      }
      state.textChannelId = channelId;
      await postToDb({
        type: TYPES.sayRequest,
        id: newId("say"),
        text: arg || "テストです。",
        voice: state.voice,
        textChannelId: state.textChannelId,
      });
      await reply("読み上げを依頼しました。");
    } else if (command === "muse-voice") {
      if (arg === "mio" || arg === "yamato") {
        state.voice = arg;
        await reply(`声を ${arg} に切り替えました。`);
      } else {
        await reply("声は mio か yamato を指定してください。");
      }
    }
  }

  client.once("ready", async () => {
    console.log(
      `[muse-voice] ${client.user.tag} がログインしました。参加サーバー: ${client.guilds.cache.size}件`,
    );
    // スラッシュコマンドをギルドコマンドとして登録する（反映は即時）
    for (const guild of client.guilds.cache.values()) {
      try {
        await client.application.commands.set(SLASH_COMMANDS, guild.id);
        console.log(`[muse-voice] スラッシュコマンドを登録しました（guild ${guild.id}）`);
      } catch (err) {
        console.error("[muse-voice] スラッシュコマンド登録に失敗しました:", err.message);
      }
    }
    if (!dbChannelId) {
      console.log("[muse-voice] MUSE_VOICE_DB_CHANNEL_ID 未設定のため、受け渡しはできません。");
    }
    if (allowedUserIds.length === 0) {
      console.log("[muse-voice] MUSE_VOICE_ALLOWED_USER_IDS 未設定のため、コマンドはサーバー所有者のみ受け付けます。");
    }
    client.user.setPresence({
      activities: [
        {
          name: "developed by @CRGB_2112",
          type: ActivityType.Custom,
          state: "developed by @CRGB_2112",
        },
      ],
      status: "online",
    });
  });

  client.on("messageCreate", async (message) => {
    // dbチャンネルの返答・指示は、同じbotアカウント名義でも処理する
    if (dbChannelId && message.channelId === dbChannelId) {
      const payload = decodeMessage(message.content);
      if (!payload) return;
      if (payload.type === TYPES.reply) {
        const attachment = message.attachments.first();
        if (!attachment) return;
        state.playQueue.push({
          url: attachment.url,
          messageId: message.id,
          inReplyTo: payload.inReplyTo ?? null,
        });
        void playNext();
      } else if (payload.type === TYPES.control) {
        try {
          if (payload.action === "leave") {
            leave();
          } else if (payload.action === "join" && payload.channelId) {
            const channel = await client.channels.fetch(payload.channelId);
            if (channel?.isVoiceBased?.()) await join(channel, state.textChannelId);
          }
        } catch (err) {
          console.error("[muse-voice] control failed:", err.message);
        }
      }
      return;
    }

    if (message.author.bot || !message.guild) return;
    const content = message.content.trim();
    if (!content.startsWith("!muse-")) return;
    const reason = ignoreReason({
      guildId: message.guildId,
      userId: message.author.id,
      ownerId: message.guild.ownerId,
    });
    if (reason) {
      console.log(`[muse-voice] ignored command: ${reason}`);
      return;
    }
    const [rawCommand, ...rest] = content.split(/\s+/);
    try {
      await executeCommand({
        command: rawCommand.slice(1),
        arg: rest.join(" "),
        member: message.member,
        channelId: message.channelId,
        reply: (text) => message.reply(text),
      });
    } catch (err) {
      console.error("[muse-voice] command failed:", err.message);
      await message.reply(`失敗しました：${err.message}`).catch(() => {});
    }
  });

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    if (!SLASH_COMMAND_NAMES.has(interaction.commandName)) return;
    if (!interaction.guild) return;
    const reason = ignoreReason({
      guildId: interaction.guildId,
      userId: interaction.user.id,
      ownerId: interaction.guild.ownerId,
    });
    if (reason) {
      console.log(`[muse-voice] ignored slash command: ${reason}`);
      await interaction
        .reply({ content: "このコマンドを使う権限がありません。", ephemeral: true })
        .catch(() => {});
      return;
    }
    // 参加処理などで3秒を超える場合があるため、先に応答を保留する
    await interaction.deferReply({ ephemeral: true }).catch(() => {});
    const arg =
      interaction.options.getString("text") ??
      interaction.options.getString("voice") ??
      "";
    try {
      await executeCommand({
        command: interaction.commandName,
        arg,
        member: interaction.member,
        channelId: interaction.channelId,
        reply: (text) => interaction.editReply(text),
      });
    } catch (err) {
      console.error("[muse-voice] slash command failed:", err.message);
      await interaction
        .editReply(`失敗しました：${err.message}`)
        .catch(() => {});
    }
  });

  await client.login(token);
  return client;
}
