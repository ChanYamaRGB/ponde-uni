// Fluxerではvxtwitterリンクが展開されないため、
// api.vxtwitter.com の情報からEmbedで擬似vxtwitter表示を作る。

import { EmbedBuilder } from "@fluxerjs/core";
import { fetchPostTranslation } from "../vxbot/postInfo.mjs";

const MAX_EMBEDS = 10;

function truncate(text, max) {
  const value = String(text ?? "");
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function mediaItems(info) {
  if (Array.isArray(info?.media) && info.media.length > 0) {
    return info.media
      .map((item) => ({
        type: item.type ?? (String(item.url ?? "").includes("video") ? "video" : "image"),
        url: item.url,
        thumbnailUrl: item.thumbnail_url ?? item.thumbnailUrl ?? null,
      }))
      .filter((item) => item.url);
  }
  return (info?.mediaUrls ?? []).map((url) => ({
    type: /video\.twimg\.com|\.mp4($|\?)/i.test(url) ? "video" : "image",
    url,
    thumbnailUrl: null,
  }));
}

function statsText(info) {
  const parts = [];
  if (info.likes != null) parts.push(`❤️ ${info.likes.toLocaleString("ja-JP")}`);
  if (info.retweets != null) parts.push(`🔁 ${info.retweets.toLocaleString("ja-JP")}`);
  if (info.replies != null) parts.push(`💬 ${info.replies.toLocaleString("ja-JP")}`);
  return parts.join("　");
}

function baseEmbed(info, vxUrl) {
  const embed = new EmbedBuilder().setColor(0x1d9bf0).setURL(vxUrl);
  const authorName = info.authorName ?? info.authorScreenName;
  if (authorName) {
    embed.setAuthor({
      name: info.authorScreenName
        ? `${authorName} (@${info.authorScreenName})`
        : authorName,
      ...(info.authorAvatarUrl ? { iconURL: info.authorAvatarUrl } : {}),
      url: vxUrl,
    });
  }
  if (info.dateEpoch) embed.setTimestamp(new Date(info.dateEpoch * 1000));
  const stats = statsText(info);
  embed.setFooter({ text: stats ? `${stats}　X` : "X" });
  return embed;
}

// info から Embed 一覧と添付ファイル（動画・GIF）を作る。
export function buildPseudoVxEmbeds(info, vxUrl) {
  if (!info) return { embeds: [], files: [] };

  const embeds = [];
  const files = [];
  const main = baseEmbed(info, vxUrl);

  // 日本語訳がある場合は訳文だけを表示し、原文は付けない。
  const description = info.translation || info.text;
  if (description) main.setDescription(truncate(description, 4000));

  const media = info.sensitive ? [] : mediaItems(info);
  const images = media.filter((item) => item.type === "image");
  const videos = media.filter((item) => item.type !== "image");

  if (images.length > 0) main.setImage(images[0].url);
  embeds.push(main);

  // Embedは1メッセージ10個までなので、11枚目以降は同じメッセージへ
  // 添付ファイルとして付ける（Embedのギャラリー内には入らない）。
  let imageIndex = 1;
  for (const image of images.slice(1)) {
    imageIndex += 1;
    if (embeds.length < MAX_EMBEDS) {
      embeds.push(new EmbedBuilder().setColor(0x1d9bf0).setURL(vxUrl).setImage(image.url));
    } else {
      const ext = image.url.split(".").pop()?.split("?")[0] || "jpg";
      files.push({ url: image.url, name: `image-${imageIndex}.${ext}` });
    }
  }

  if (info.quote && embeds.length < MAX_EMBEDS) {
    const quote = baseEmbed(info.quote, vxUrl);
    quote.setTitle("引用ポスト");
    if (info.quote.text) quote.setDescription(truncate(info.quote.text, 2000));
    const quoteImages = info.quote.sensitive
      ? []
      : mediaItems(info.quote).filter((item) => item.type === "image");
    if (quoteImages.length > 0) quote.setImage(quoteImages[0].url);
    embeds.push(quote);
  }

  for (const video of videos) {
    const name = video.url.split("/").pop()?.split("?")[0] || "video.mp4";
    files.push({ url: video.url, name });
  }

  return { embeds, files };
}

// 共通ハンドラの decoratePayload として使う。
export async function decorateFluxerVxPayload(payload, { post, info, vxUrl, japanese }) {
  if (!info || post.spoiler) return payload;

  let enriched = info;
  if (japanese === false && !info.translation) {
    const translation = await fetchPostTranslation(post).catch(() => null);
    if (translation) enriched = { ...info, translation };
  }

  const { embeds, files } = buildPseudoVxEmbeds(enriched, vxUrl);
  if (embeds.length === 0 && files.length === 0) return payload;

  // Embedが付けられた場合は、本文のvxtwitter URLは表示しない
  // （Embedを押せば開ける）。付けられなかった場合はURLを残す。
  let content = payload.content ?? "";
  if (embeds.length > 0 && vxUrl) {
    content = content
      .replaceAll(vxUrl, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  return {
    ...payload,
    content,
    embeds,
    ...(files.length > 0 ? { files: [...(payload.files ?? []), ...files] } : {}),
  };
}
