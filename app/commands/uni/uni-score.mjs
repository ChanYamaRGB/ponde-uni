import {
  SlashCommandBuilder,
  EmbedBuilder, 
  PermissionFlagsBits
} from "discord.js";

import {
  createCanvas,
  GlobalFonts
} from "@napi-rs/canvas";
import { AttachmentBuilder } from "discord.js";

import fs from "fs";
import path from "path";

const __dirname = path.dirname(new URL(import.meta.url).pathname);

const nicknamesPath = path.join(
  __dirname,
  "data",
  "nicknames.json"
);

const DB_CHANNEL_ID = "1463094897174380587";

const fontPath = path.join(
  process.cwd(),
  "fonts",
  "NotoSansJP-Regular.ttf"
);

// console.log("fontPath:", fontPath);
// console.log("exists:", fs.existsSync(fontPath));

const registered = GlobalFonts.registerFromPath(
  fontPath,
  "Noto Sans JP"
);

// console.log("registered:", registered);
// console.log("families:", GlobalFonts.families);

// ===== タグ定義 =====
// Fluxer版（fluxer/score.mjs）と共有する
export const TAGS = {
  BOOST: {
    points: -100,
    label: "ブースト日設定券",
    color: 0xFF8C00
  },

  COURSE: {
    points: -100,
    label: "チームコース作成券",
    color: 0xFF0055
  },

  ROLE_NAME: {
    points: -50,
    label: "ロールの名前作成券",
    color: 0x5865F2
  },

  ROLE_COLOR: {
    points: -50,
    label: "ロールの色変更券",
    color: 0x57F287
  }
};

function loadNicknames() {
  try {
    if (!fs.existsSync(nicknamesPath)) {
      console.warn("[NICKNAMES] ファイルが存在しません");
      return {};
    }

    return JSON.parse(fs.readFileSync(nicknamesPath, "utf8"));
  } catch (err) {
    console.error("[NICKNAMES] 読み込み失敗:", err);
    return {};
  }
}

function parseData(content) {
  try {
    return JSON.parse(content);
  } catch {
    return null;
  }
}

async function getAllUserData(channel) {
  const data = [];

  // 直近100件だけでは登録ユーザーが100人を超えた時に漏れるため、
  // 古い方へ辿って全件取得する
  let before;
  while (true) {
    const options = { limit: 100 };
    if (before) options.before = before;

    const messages = await channel.messages.fetch(options);
    if (messages.size === 0) break;

    for (const msg of messages.values()) {
      if (!msg.author.bot) continue;

      const parsed = parseData(msg.content);

      if (parsed && parsed.id) {
        data.push({
          message: msg,
          data: parsed
        });
      }
    }

    if (messages.size < 100) break;
    const lastId = messages.last()?.id;
    if (!lastId || lastId === before) break;
    before = lastId;
  }

  return data;
}

async function getUserData(channel, userId) {
  const all = await getAllUserData(channel);
  return all.find(d => d.data.id === userId);
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// rows: [{ name, points, usable }]（累計ポイント順、上位20件まで）
// Fluxer版（fluxer/score.mjs）と共有する
export async function createRankingImage(rows) {
  const W = 640;
  const PAD = 28;
  const TITLE_H = 122;
  const POD_H = 70;
  const ROW_H = 48;
  const BOT = 26;
  const podCount = Math.min(3, rows.length);
  const H = TITLE_H + POD_H * podCount + ROW_H * (rows.length - podCount) + BOT;
  const maxPoints = rows[0]?.points || 1;
  const fmt = v => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // 背景（白→薄い青のグラデーション）
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#ffffff");
  bg.addColorStop(1, "#eef2f9");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // --- 1ヶ月前の年月を計算（タイトル用） ---
  const date = new Date();
  date.setMonth(date.getMonth() - 1); // 1ヶ月前に戻す
  const titleText = `貢献度ランキング（${date.getFullYear()}年${date.getMonth() + 1}月現在）`;

  // タイトル
  ctx.textAlign = "left";
  ctx.fillStyle = "#182238";
  ctx.font = "bold 27px 'Noto Sans JP'";
  ctx.fillText(titleText, PAD, 52);

  ctx.fillStyle = "#68738a";
  ctx.font = "14px 'Noto Sans JP'";
  ctx.fillText(
    rows.length >= 20
      ? "累計ポイント順 ・ 上位20名"
      : `累計ポイント順 ・ 全${rows.length}名`,
    PAD,
    80
  );

  // 金のライン
  ctx.fillStyle = "#f1c40f";
  ctx.fillRect(PAD, 94, W - PAD * 2, 3);

  // 列見出し
  ctx.fillStyle = "#8490a6";
  ctx.font = "bold 15px 'Noto Sans JP'";
  ctx.textAlign = "right";
  ctx.fillText("累計", 472, 112);
  ctx.fillText("使用可能", W - PAD, 112);
  ctx.textAlign = "left";

  const MEDAL = ["#d9a62e", "#a8b0bc", "#c47b4a"];
  const POD_FILL = [
    "rgba(224,170,62,0.15)",
    "rgba(150,160,175,0.14)",
    "rgba(205,127,50,0.15)"
  ];
  const BAR_TOP = ["#e3a81c", "#93a1b3", "#cf8138"];

  let y = TITLE_H;

  rows.forEach((row, i) => {
    const rank = i + 1;
    const pod = rank <= 3;
    const h = pod ? POD_H : ROW_H;
    const cy = y + h / 2;

    // 行の背景（上位3名は色付き、4位以降は1行おきに薄い帯）
    if (pod) {
      ctx.fillStyle = POD_FILL[i];
      roundRectPath(ctx, PAD - 8, y + 4, W - (PAD - 8) * 2, h - 8, 12);
      ctx.fill();
    } else if (i % 2 === 1) {
      ctx.fillStyle = "#f1f4f9";
      roundRectPath(ctx, PAD - 8, y + 2, W - (PAD - 8) * 2, h - 4, 8);
      ctx.fill();
    }

    // 順位バッジ
    const br = pod ? 20 : 15;
    ctx.beginPath();
    ctx.arc(PAD + br - 6, cy, br, 0, Math.PI * 2);
    ctx.fillStyle = pod ? MEDAL[i] : "#e6ebf3";
    ctx.fill();
    ctx.fillStyle = pod ? "#ffffff" : "#54627c";
    ctx.font = `bold ${pod ? 20 : 14}px 'Noto Sans JP'`;
    ctx.textAlign = "center";
    ctx.fillText(String(rank), PAD + br - 6, cy + (pod ? 7 : 5));
    ctx.textAlign = "left";

    const nx = PAD + 58;

    // ユーザー名
    ctx.fillStyle = "#1d2637";
    ctx.font = pod ? "bold 22px 'Noto Sans JP'" : "19px 'Noto Sans JP'";
    ctx.fillText(row.name, nx, pod ? cy - 2 : cy - 1, 300);

    // ポイントバー（1位の累計を100%とする）
    const bw = 452 - nx;
    const bh = pod ? 7 : 5;
    const by = pod ? cy + 12 : cy + 8;
    ctx.fillStyle = "rgba(24,34,56,0.08)";
    roundRectPath(ctx, nx, by, bw, bh, bh / 2);
    ctx.fill();
    ctx.fillStyle = pod ? BAR_TOP[i] : "#4f7fe0";
    roundRectPath(ctx, nx, by, Math.max(bh, (bw * row.points) / maxPoints), bh, bh / 2);
    ctx.fill();

    // 累計・使用可能（カンマ区切り、右揃え）
    ctx.textAlign = "right";
    ctx.fillStyle = "#1d2637";
    ctx.font = `bold ${pod ? 25 : 20}px 'Noto Sans JP'`;
    ctx.fillText(fmt(row.points), 472, pod ? cy - 2 : cy - 1);
    ctx.fillStyle = "#45536c";
    ctx.font = `${pod ? 19 : 17}px 'Noto Sans JP'`;
    ctx.fillText(fmt(row.usable), W - PAD, pod ? cy - 2 : cy - 1);
    ctx.textAlign = "left";

    y += h;
  });

  return canvas.toBuffer("image/png");
}

// ===== Slash Command =====

export const data = new SlashCommandBuilder()
  .setName("uni-score")
  .setDescription("ポイント管理")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)

  // ===== add =====
  .addSubcommand(sub =>
    sub
      .setName("add")
      .setDescription("獲得ポイントを追加")
      .addUserOption(o =>
        o
          .setName("user")
          .setDescription("対象ユーザー")
          .setRequired(true)
      )
      .addIntegerOption(o =>
        o
          .setName("value")
          .setDescription("加算ポイント")
          .setRequired(true)
          .setMinValue(1)
      )
  )

  // ===== remove =====
  .addSubcommand(sub =>
    sub
      .setName("remove")
      .setDescription("獲得ポイントを減算")
      .addUserOption(o =>
        o
          .setName("user")
          .setDescription("対象ユーザー")
          .setRequired(true)
      )
      .addIntegerOption(o =>
        o
          .setName("value")
          .setDescription("減算ポイント")
          .setRequired(true)
          .setMinValue(1)
      )
  )

  // ===== usable =====
  .addSubcommand(sub =>
    sub
      .setName("usable")
      .setDescription("使用可能ポイント操作")

      .addStringOption(o =>
        o
          .setName("type")
          .setDescription("add / remove")
          .setRequired(true)
          .addChoices(
            { name: "add", value: "add" },
            { name: "remove", value: "remove" }
          )
      )

      .addUserOption(o =>
        o
          .setName("user")
          .setDescription("対象ユーザー")
          .setRequired(true)
      )

      .addIntegerOption(o =>
        o
          .setName("value")
          .setDescription("数値")
          .setRequired(true)
          .setMinValue(1)
      )
  )

  // ===== tag =====
  .addSubcommand(sub =>
    sub
      .setName("tag")
      .setDescription("タグによるポイント操作")

      .addUserOption(o =>
        o
          .setName("user")
          .setDescription("対象ユーザー")
          .setRequired(true)
      )

      .addStringOption(o =>
        o
          .setName("type")
          .setDescription("タグ")
          .setRequired(true)
          .addChoices(
            { name: "BOOST (-100pt)", value: "BOOST" },
            { name: "COURSE (-100pt)", value: "COURSE" },
            { name: "ROLE_NAME (-50pt)", value: "ROLE_NAME" },
            { name: "ROLE_COLOR (-50pt)", value: "ROLE_COLOR" }
          )
      )
  )

  // ===== ranking =====
  .addSubcommand(sub =>
    sub
      .setName("ranking")
      .setDescription("ポイントランキングを表示")
  );

// ===== Execute =====

export async function execute(interaction) {

  const channel = await interaction.client.channels.fetch(DB_CHANNEL_ID);

  if (!channel || !channel.isTextBased()) {
    return interaction.reply({
      content: "DBチャンネルが見つかりません",
      ephemeral: true
    });
  }

  const sub = interaction.options.getSubcommand();

  // ===== tag =====
  if (sub === "tag") {

    const user = interaction.options.getUser("user");
    const type = interaction.options.getString("type");

    const tag = TAGS[type];

    if (!tag) {
      return interaction.reply({
        content: "無効なタグです",
        ephemeral: true
      });
    }

    const point = tag.points;

    let entry = await getUserData(channel, user.id);

    if (!entry) {

      const msg = await channel.send(
        JSON.stringify({
          id: user.id,
          points: 0,
          usable: point
        })
      );

      entry = {
        message: msg,
        data: {
          id: user.id,
          points: 0,
          usable: point
        }
      };

    } else {

      entry.data.usable += point;

      await entry.message.edit(
        JSON.stringify(entry.data)
      );
    }

    const sign = point >= 0 ? "+" : "";

    return interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setTitle("🏷 タグポイント適用")
          .setDescription(
            `**${user.username}** に **${type}** を適用しました\n` +
            `ポイント変動： **${sign}${point}pt**`
          )
          .setColor(tag.color)
      ]
    });
  }

  // ===== add =====
  if (sub === "add") {

    const user = interaction.options.getUser("user");
    const value = interaction.options.getInteger("value");

    let entry = await getUserData(channel, user.id);

    if (!entry) {

      const msg = await channel.send(
        JSON.stringify({
          id: user.id,
          points: value,
          usable: value
        })
      );

      entry = {
        message: msg,
        data: {
          id: user.id,
          points: value,
          usable: value
        }
      };

    } else {

      entry.data.points += value;
      entry.data.usable += value;

      await entry.message.edit(
        JSON.stringify(entry.data)
      );
    }

    return interaction.reply(
      `${user.username} に **${value}pt 追加**しました（使用可能 **+${value}pt**）`
    );
  }

  // ===== remove =====
  if (sub === "remove") {

    const user = interaction.options.getUser("user");
    const value = interaction.options.getInteger("value");

    const entry = await getUserData(channel, user.id);

    if (!entry) {
      return interaction.reply({
        content: "データが存在しません",
        ephemeral: true
      });
    }

    entry.data.points = Math.max(
      0,
      entry.data.points - value
    );

    entry.data.usable = Math.max(
      0,
      entry.data.usable - value
    );

    await entry.message.edit(
      JSON.stringify(entry.data)
    );

    return interaction.reply(
      `${user.username} から **${value}pt 削除**しました（使用可能 **-${value}pt**）`
    );
  }

  // ===== usable =====
  if (sub === "usable") {

    const type = interaction.options.getString("type");
    const user = interaction.options.getUser("user");
    const value = interaction.options.getInteger("value");

    const entry = await getUserData(channel, user.id);

    if (!entry) {
      return interaction.reply({
        content: "データが存在しません",
        ephemeral: true
      });
    }

    if (type === "add") {

      entry.data.usable += value;

      await entry.message.edit(
        JSON.stringify(entry.data)
      );

      return interaction.reply(
        `${user.username} に使用可能ポイントを **${value}pt 追加**しました`
      );
    }

    if (type === "remove") {

      // マイナス突入OK
      entry.data.usable -= value;

      await entry.message.edit(
        JSON.stringify(entry.data)
      );

      return interaction.reply(
        `${user.username} から使用可能ポイントを **${value}pt 削除**しました`
      );
    }
  }

  // ===== ranking =====
  if (sub === "ranking") {

    await interaction.deferReply();

    const nicknames = loadNicknames();

    const allData = await getAllUserData(channel);

    // サーバーに参加していないメンバーはランキングに表示しない
    const rows = [];

    for (const { data } of allData) {
      let member = null;

      try {
        member = await interaction.guild.members.fetch(data.id);
      } catch {
        member = null;
      }

      if (!member) continue;

      rows.push({
        name: nicknames[data.id] ?? member.nickname ?? member.user.username,
        points: data.points,
        usable: data.usable
      });
    }

    if (rows.length === 0) {
      return interaction.editReply(
        "まだポイントデータがありません。"
      );
    }

    const sorted = rows
      .sort((a, b) => b.points - a.points)
      .slice(0, 20);

    const imageBuffer = await createRankingImage(sorted);

    const attachment =
      new AttachmentBuilder(
        imageBuffer,
        { name: "ranking.png" }
      );

    const embed =
      new EmbedBuilder()
        .setColor(0xf1c40f)
        .setImage(
          "attachment://ranking.png"
        );

    return interaction.editReply({
      embeds: [embed],
      files: [attachment]
    });
  }
}
