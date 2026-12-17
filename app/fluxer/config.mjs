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

function clean(value) {
  const text = String(value ?? "").trim();
  return text === "" ? null : text;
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
