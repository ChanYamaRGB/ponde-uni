// Fluxer版の簡単なコマンド。
// Fluxerのbotにはスラッシュコマンド・ボタン・モーダルがまだ無いため、
// 「!uni-gacha」のようなプレフィックスコマンドで受け付ける。

import { EmbedBuilder, parsePrefixCommand } from "@fluxerjs/core";
import songsData from "../utils/DB/songs.mjs";
import blackboardMap from "../commands/uni/DB/blackboard.mjs";
import boldMap from "../commands/uni/DB/bold.mjs";
import cursiveMap from "../commands/uni/DB/cursive.mjs";
import frakturMap from "../commands/uni/DB/fraktur.mjs";
import minchoMap from "../commands/uni/DB/mincho.mjs";
import typewriterMap from "../commands/uni/DB/typewriter.mjs";

export const FLUXER_PREFIX = "!";

const GENRES = [
  "POPS&ANIME",
  "niconico",
  "東方Project",
  "VARIETY",
  "イロドリミドリ",
  "ゲキマイ",
  "ORIGINAL",
];

const SORTS = [
  "ジャンル順",
  "楽曲名順",
  "追加日順",
  "LEVEL順",
  "SCORE順",
  "AJ/FC順",
  "クリアマーク順",
  "FULL CHAIN順",
];

const DIFFICULTIES = ["EXPERT", "MASTER", "ULTIMA（無ければ MASTER）"];

const STRING_MAPS = {
  blackboard: blackboardMap,
  bold: boldMap,
  cursive: cursiveMap,
  fraktur: frakturMap,
  mincho: minchoMap,
  typewriter: typewriterMap,
};

export const HELP_TEXT = [
  "Fluxer版ponde-uniのコマンドです。",
  "",
  "`!uni-gacha` ランダムに選曲します",
  "`!uni-roulette 100` 1〜指定した数値までのルーレットを回します",
  "`!uni-string bold Hello` 文字列を指定形式に変換します",
  "　変換モード: blackboard / bold / cursive / fraktur / mincho / typewriter",
  "`!uni-intro` 自己紹介テンプレを表示します",
  "`!uni-help` この使い方を表示します",
].join("\n");

const INTRO_TEXT = `\`\`\`
自己紹介テンプレ

1. 名前（可能ならTwitter IDも）
2. 遊んでるゲームや趣味
3. 一言コメント
\`\`\``;

function pick(items, random) {
  return items[Math.floor(random() * items.length)];
}

export function buildGachaEmbed(random = Math.random) {
  const genre = pick(GENRES, random);
  const genreIndex = GENRES.indexOf(genre);
  const trackMax = (songsData[genreIndex] ?? []).length;
  const track = trackMax > 0 ? Math.floor(random() * trackMax) + 1 : 1;

  return new EmbedBuilder()
    .setTitle("🎲 選曲結果（カテゴリはジャンル）")
    .addFields(
      { name: "ソート", value: pick(SORTS, random), inline: true },
      { name: "ジャンル", value: genre, inline: true },
      { name: "曲目", value: String(track), inline: true },
      { name: "難易度", value: pick(DIFFICULTIES, random), inline: true },
    )
    .setColor(0xfdd500)
    .setTimestamp();
}

export function convertString(mode, input) {
  const map = STRING_MAPS[mode];
  if (!map) return null;
  return [...input].map((ch) => map[ch] ?? ch).join("");
}

async function reply(message, payload) {
  if (typeof message.reply === "function") {
    return message.reply(payload);
  }
  return message.channel.send(payload);
}

// 処理したら true、対象外なら false を返す。
export async function handleFluxerMessage(message, { allowedGuildId = null, random = Math.random } = {}) {
  if (!message?.content || message.author?.bot) return false;

  const guildId = message.guildId ?? message.guild?.id ?? null;
  if (!guildId) return false;
  if (allowedGuildId && guildId !== allowedGuildId) return false;
  if (!allowedGuildId) return false;

  const parsed = parsePrefixCommand(message.content, FLUXER_PREFIX);
  if (!parsed) return false;

  const { command, args } = parsed;

  switch (command) {
    case "uni-help":
      await reply(message, HELP_TEXT);
      return true;

    case "uni-gacha":
      await reply(message, { embeds: [buildGachaEmbed(random)] });
      return true;

    case "uni-roulette": {
      const value = Number(args[0]);
      if (!Number.isInteger(value) || value < 1 || value > 100000) {
        await reply(
          message,
          "使い方: `!uni-roulette 100`（1〜100000の整数を指定してください）",
        );
        return true;
      }
      const result = Math.floor(random() * value) + 1;
      const embed = new EmbedBuilder()
        .setTitle("ルーレット")
        .setColor(0x00bfff)
        .addFields(
          { name: "範囲", value: `1 ～ ${value}`, inline: true },
          { name: "結果", value: `**${result}**`, inline: true },
        )
        .setFooter({ text: `実行者: ${message.author.username}` });
      await reply(message, { embeds: [embed] });
      return true;
    }

    case "uni-string": {
      const mode = String(args[0] ?? "").toLowerCase();
      const input = args.slice(1).join(" ");
      if (!mode || !input) {
        await reply(
          message,
          "使い方: `!uni-string bold Hello`\n変換モード: blackboard / bold / cursive / fraktur / mincho / typewriter",
        );
        return true;
      }
      const result = convertString(mode, input);
      if (result === null) {
        await reply(message, `❌ 未対応の変換モードです: ${mode}`);
        return true;
      }
      await reply(message, result);
      return true;
    }

    case "uni-intro":
      await reply(message, INTRO_TEXT);
      return true;

    default:
      if (command.startsWith("uni-")) {
        await reply(
          message,
          "そのコマンドはFluxer版ではまだ使えません。`!uni-help` で使えるコマンドを確認できます。",
        );
        return true;
      }
      return false;
  }
}
