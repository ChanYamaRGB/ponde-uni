// Fluxer版ponde-uniの設定。
// Discord側とはサーバー・チャンネル・ユーザーのIDがすべて別なので、
// Fluxer側のIDは環境変数で受け取る。未設定の自動投稿はその項目だけ止まり、
// コマンドとDiscord側には影響しない。
//
// FLUXER_BOT_TOKEN              Fluxer用botトークン（未設定ならFluxer版を起動しない）
// FLUXER_GUILD_ID               対象コミュニティID（未設定で参加が1件だけなら自動判定）
// FLUXER_EVENT_CHANNEL_ID       イベント告知チャンネル
// FLUXER_EVENT_DB_CHANNEL_ID    イベント告知の記録用チャンネル
// FLUXER_BOOST_CHANNEL_ID       ブースト告知チャンネル
// FLUXER_BOOST_DB_CHANNEL_ID    ブースト告知の記録用チャンネル
// FLUXER_BONUS_CHANNEL_ID       日替わりボーナスのボイスチャンネル
// FLUXER_SONG_CHANNEL_ID        日替わり楽曲のボイスチャンネル
// FLUXER_SCORE_DB_CHANNEL_ID    !uni-score のDBチャンネル（既定: uni-points-db）
// FLUXER_STAMP_SONG_CHANNEL_IDS スタンプ楽曲の対象チャンネル（カンマ区切り、未設定なら無効）
// FLUXER_STAMP_START_ID         開始スタンプID（未設定ならログ出力のみ）
// FLUXER_STAMP_STOP_ID          停止スタンプID（未設定ならログ出力のみ）
// FLUXER_STAMP_ID_CHANNEL_ID    スタンプID取得用チャンネル（未設定なら無効）
// FLUXER_EMOJI_EXCLUDED_CATEGORY_ID  !uni-emoji-count で除外するカテゴリ（任意）
// FLUXER_SCHEDULE_REQUEST_CHANNEL_ID スケジュール画像の投稿依頼チャンネル（未設定なら無効）
// FLUXER_SCHEDULE_POST_CHANNEL_ID    スケジュール画像の投稿先チャンネル（未設定なら無効）

// ログで確認済みの uni-points-db。環境変数が無くても !uni-score が動くよう既定値にする。
export const DEFAULT_SCORE_DB_CHANNEL_ID = "1583194116961865764";

function clean(value) {
  const text = String(value ?? "").trim();
  return text === "" ? null : text;
}

function cleanList(value) {
  const text = clean(value);
  if (!text) return [];
  return text.split(",").map((item) => item.trim()).filter(Boolean);
}

export function loadFluxerConfig(env = process.env) {
  return {
    token: clean(env.FLUXER_BOT_TOKEN) ?? clean(env.FLUXER_TOKEN),
    guildId: clean(env.FLUXER_GUILD_ID),
    eventChannelId: clean(env.FLUXER_EVENT_CHANNEL_ID),
    eventDbChannelId: clean(env.FLUXER_EVENT_DB_CHANNEL_ID),
    boostChannelId: clean(env.FLUXER_BOOST_CHANNEL_ID),
    boostDbChannelId: clean(env.FLUXER_BOOST_DB_CHANNEL_ID),
    bonusChannelId: clean(env.FLUXER_BONUS_CHANNEL_ID),
    songChannelId: clean(env.FLUXER_SONG_CHANNEL_ID),
    scoreDbChannelId:
      clean(env.FLUXER_SCORE_DB_CHANNEL_ID) ?? DEFAULT_SCORE_DB_CHANNEL_ID,
    stampSongChannelIds: cleanList(env.FLUXER_STAMP_SONG_CHANNEL_IDS),
    stampStartId: clean(env.FLUXER_STAMP_START_ID),
    stampStopId: clean(env.FLUXER_STAMP_STOP_ID),
    stampIdChannelId: clean(env.FLUXER_STAMP_ID_CHANNEL_ID),
    emojiExcludedCategoryId: clean(env.FLUXER_EMOJI_EXCLUDED_CATEGORY_ID),
    scheduleRequestChannelId: clean(env.FLUXER_SCHEDULE_REQUEST_CHANNEL_ID),
    schedulePostChannelId: clean(env.FLUXER_SCHEDULE_POST_CHANNEL_ID),
  };
}

// 対象コミュニティを決める。環境変数があればそれを優先し、
// なければ参加コミュニティが1件だけのときに自動判定する。
// 複数参加していて未指定の場合は、誤動作を避けるため対象なしにする。
export function resolveAllowedGuildId(config, guildIds) {
  if (config.guildId) return config.guildId;
  const ids = [...guildIds];
  return ids.length === 1 ? ids[0] : null;
}

export function missingAutoPostSettings(config) {
  const missing = [];
  if (!config.eventChannelId) missing.push("FLUXER_EVENT_CHANNEL_ID");
  if (!config.eventDbChannelId) missing.push("FLUXER_EVENT_DB_CHANNEL_ID");
  if (!config.boostChannelId) missing.push("FLUXER_BOOST_CHANNEL_ID");
  if (!config.boostDbChannelId) missing.push("FLUXER_BOOST_DB_CHANNEL_ID");
  if (!config.bonusChannelId) missing.push("FLUXER_BONUS_CHANNEL_ID");
  if (!config.songChannelId) missing.push("FLUXER_SONG_CHANNEL_ID");
  return missing;
}
