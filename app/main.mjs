import fs from "fs";
import path from "path";
import express from "express";
import { Client, Collection, GatewayIntentBits, ActivityType } from "discord.js";
import CommandsRegister from "./regist-commands.mjs";
import schedule_update from './utils/schedule-update.mjs';
import song_update from './utils/song-update.mjs';
import boostDates, { reconcileBoostPost } from './utils/boostDates.mjs';
import { updateEvents, scheduleEventUpdates } from './utils/eventMessages.mjs';
import { isScheduleImageRequestMessage, processPendingScheduleImageRequests, scheduleScheduleImageRequestPolling } from './utils/schedule-image-post.mjs';
import startVxBot from './vxbot/start.mjs';
import startFluxerBot from './fluxer/start.mjs';
import startFluxerVxBot from './fluxer/vx-start.mjs';
import startMuseVoice from './muse-voice/start.mjs';
import { isAllowedGuild, getAllowedGuildId, setAllowedGuildId } from './utils/guild-guard.mjs';
import {
  FormData as UndiciFormData,
  Agent as UndiciAgent,
  setGlobalDispatcher,
} from "undici";

// Fluxer 用 undici 8 が読み込み時に全体の通信先（global dispatcher）を
// 自前の Agent に設定するため、discord.js（undici 5）の画像添付投稿が
// 「body must be a FormData created by this undici package instance」で
// 弾かれる。全体の FormData と通信先を discord.js と同じ undici 5 に
// そろえる。Fluxer 側は自前の Agent と FormData を明示的に使うため
// 影響しない。
globalThis.FormData = UndiciFormData;
setGlobalDispatcher(new UndiciAgent());

// Koyeb等のヘルスチェック／常駐確認用にポートを開けるだけのサーバー。
// 以前あった「POSTが10回届いたら trigger() を呼ぶ」処理は、trigger が
// 未定義でエラーになるため削除しました。
const app = express();
app.get('/', function(req, res) {
  res.send('ponde-uni bot is running.');
});
app.post('/', function(req, res) {
  res.send('POST response by GitHub');
});
app.listen(3000);

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessageReactions,
  ],
});

client.commands = new Collection();
const handlers = new Map();

// コマンドをすべて読み込み終えてから次へ進む（起動直後の競合を防ぐ）
async function loadCommands() {
  const categoryFoldersPath = path.join(process.cwd(), "commands");
  const commandFolders = fs.readdirSync(categoryFoldersPath);

  const jobs = [];
  for (const folder of commandFolders) {
    const commandsPath = path.join(categoryFoldersPath, folder);
    const commandFiles = fs.readdirSync(commandsPath).filter((file) => file.endsWith(".mjs"));

    for (const file of commandFiles) {
      // カスタムプロフィール機能は一旦保留（2026-12-18）。
      // 再開時はこのスキップを外すだけでよい（コード自体は残してある）。
      if (file === "uni-profile.mjs") continue;
      const filePath = path.join(commandsPath, file);
      jobs.push(
        import(filePath).then((module) => {
          // エラー回避用の安全対策
          if (!module.data || !module.data.name) {
            console.error(`[警告] ${file} の読み込みをスキップしました (export const data がありません)`);
            return;
          }
          client.commands.set(module.data.name, module);
        }).catch(err => {
          console.error(`[エラー] ${file} のインポート中にエラーが発生しました:`, err);
        })
      );
    }
  }

  await Promise.all(jobs);
  console.log(`[INIT] コマンドを ${client.commands.size} 件読み込みました`);
}

// ハンドラをすべて読み込み終えてから次へ進む
async function loadHandlers() {
  const handlersPath = path.join(process.cwd(), "handlers");
  const handlerFiles = fs.readdirSync(handlersPath).filter((file) => file.endsWith(".mjs"));

  await Promise.all(handlerFiles.map(async (file) => {
    const filePath = path.join(handlersPath, file);
    const module = await import(filePath);
    handlers.set(file.slice(0, -4), module);
  }));
  console.log(`[INIT] ハンドラを ${handlers.size} 件読み込みました`);
}

client.on("interactionCreate", async (interaction) => {
  const handler = handlers.get("interactionCreate");
  if (!handler) {
    console.error("[エラー] interactionCreate ハンドラが読み込まれていません");
    return;
  }
  try {
    await handler.default(interaction);
  } catch (err) {
    console.error("[エラー] interactionCreate の処理中にエラーが発生しました:", err);
  }
});

client.on("messageCreate", async (message) => {
  if (!client.user || message.author.id == client.user.id) return;
  // スケジュール画像の投稿依頼（Webhook）だけはbot投稿でも処理する。
  if (message.author.bot && !isScheduleImageRequestMessage(message)) return;
  const handler = handlers.get("messageCreate");
  if (!handler) {
    console.error("[エラー] messageCreate ハンドラが読み込まれていません");
    return;
  }
  try {
    await handler.default(message);
  } catch (err) {
    console.error("[エラー] messageCreate の処理中にエラーが発生しました:", err);
  }
});

client.on("messageDelete", async (message) => {
  const handler = handlers.get("messageDelete");
  if (!handler) {
    console.error("[エラー] messageDelete ハンドラが読み込まれていません");
    return;
  }
  try {
    await handler.default(message);
  } catch (err) {
    console.error("[エラー] messageDelete の処理中にエラーが発生しました:", err);
  }
});

client.on("messageReactionAdd", async (reaction, user) => {
  const handler = handlers.get("messageReactionAdd");
  if (!handler) {
    console.error("[エラー] messageReactionAdd ハンドラが読み込まれていません");
    return;
  }
  try {
    await handler.default(reaction, user);
  } catch (err) {
    console.error("[エラー] messageReactionAdd の処理中にエラーが発生しました:", err);
  }
});

client.on("messageReactionRemove", async (reaction, user) => {
  const handler = handlers.get("messageReactionRemove");
  if (!handler) {
    console.error("[エラー] messageReactionRemove ハンドラが読み込まれていません");
    return;
  }
  try {
    await handler.default(reaction, user);
  } catch (err) {
    console.error("[エラー] messageReactionRemove の処理中にエラーが発生しました:", err);
  }
});

function updatePresence() {
  if (!client.user) return;
  const guildCount = client.guilds.cache.size;

  client.user.setPresence({
    activities: [
      {
        name: `in ${guildCount} server`,
        type: ActivityType.Watching
      }
    ],
    status: "online"
  });
}

client.on("ready", async () => {
  console.log(`${client.user.tag} がログインしました！`);
  console.log(`BotがいるGuild一覧:`);
  client.guilds.cache.forEach(g => console.log(`- ${g.name} (ID: ${g.id})`));

  updatePresence();

  await detectAllowedGuild();

  await boostDates(client);
  await reconcileBoostPost(client).catch((error) => {
    console.error("[boost] 起動時のブースト告知確認に失敗しました:", error);
  });
  await schedule_update(client);
  await song_update(client, true);
  await updateEvents(client);
  scheduleEventUpdates(client);
  await processPendingScheduleImageRequests(client).catch((error) => {
    console.error("[schedule-image] 起動時の投稿依頼確認に失敗しました:", error);
  });
  scheduleScheduleImageRequestPolling(client);
});

// 既存の専用チャンネル（DB・告知・ボーナス等）の所属サーバーから、
// 機能を使える対象サーバーを自動判定する。
const KNOWN_CHANNEL_IDS = [
  "1463094897174380587", // uni-score / profile DB
  "1465227812884578346", // boost DB
  "1509439643156873226", // イベント告知
  "1349297616839770122", // 日替わりボーナス（ボイス）
  "1185543219241562172", // スタンプ対象
];

async function detectAllowedGuild() {
  if (getAllowedGuildId()) {
    console.log(`[guild-guard] 対象サーバー: ${getAllowedGuildId()}（環境変数で固定）`);
    return;
  }
  const counts = new Map();
  for (const channelId of KNOWN_CHANNEL_IDS) {
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (channel?.guildId) {
      counts.set(channel.guildId, (counts.get(channel.guildId) ?? 0) + 1);
    }
  }
  const [guildId, hits] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!guildId) {
    console.warn("[guild-guard] 対象サーバーを判定できませんでした。制限なしで継続します。");
    return;
  }
  setAllowedGuildId(guildId);
  const guild = client.guilds.cache.get(guildId);
  console.log(`[guild-guard] 対象サーバーを「${guild?.name ?? '?'}」(ID: ${guildId}) に限定しました（チャンネル${hits}件で一致）。`);
  client.guilds.cache.forEach((g) => {
    if (g.id !== guildId) {
      console.log(`[guild-guard] 対象外サーバー「${g.name}」(ID: ${g.id}) では機能を無効化します（退出はしません）。`);
    }
  });
  // コマンドをギルド限定へ切り替え、グローバル登録を消す。
  if (process.env.APPLICATION_ID) {
    await CommandsRegister(guildId);
  }
}

// 専用サーバー以外に招待されても退出はしない（機能だけ無効化する）。
client.on("guildCreate", (guild) => {
  if (!isAllowedGuild(guild.id)) {
    console.log(`[guild-guard] 対象外サーバー「${guild.name}」(ID: ${guild.id}) に参加しました。機能は無効化します。`);
  }
  updatePresence();
});
client.on("guildDelete", updatePresence);

// 起動: 読み込み → コマンド登録 → ログイン の順に、終わるまで待つ
async function start() {
  if (!process.env.TOKEN) {
    console.error("[エラー] 環境変数 TOKEN が設定されていません。起動を中止します。");
    process.exit(1);
  }

  await loadCommands();
  await loadHandlers();

  if (process.env.APPLICATION_ID) {
    await CommandsRegister();
  } else {
    console.warn("[警告] 環境変数 APPLICATION_ID が未設定のため、スラッシュコマンドの登録をスキップします");
  }

  await client.login(process.env.TOKEN);

  // x.com→vxtwitter変換bot（別アプリ）を同じコンテナで同居起動する。
  // 失敗してもponde-uni本体は止めない。
  await startVxBot().catch((err) => {
    console.error("[vxbot] 起動に失敗しました（ponde-uniは継続します）:", err);
  });

  // Fluxer版ponde-uni（別アプリ）を同じコンテナで同居起動する。
  // 失敗してもDiscord側は止めない。
  await startFluxerBot().catch((err) => {
    console.error("[fluxer] 起動に失敗しました（Discord側は継続します）:", err);
  });

  // VXTらいおんのFluxer版（別アプリ）も同じコンテナで同居起動する。
  await startFluxerVxBot().catch((err) => {
    console.error("[fluxer-vx] 起動に失敗しました（他は継続します）:", err);
  });

  // muse-voice（別アプリ、Discord通話の耳と口）も同じコンテナで同居起動する。
  // トークン未設定の間はスキップし、失敗しても他は止めない。
  await startMuseVoice().catch((err) => {
    console.error("[muse-voice] 起動に失敗しました（他は継続します）:", err);
  });
}

start().catch((err) => {
  console.error("[エラー] 起動に失敗しました:", err);
  process.exit(1);
});
