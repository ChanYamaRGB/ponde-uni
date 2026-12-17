// x-vxtwitter-ja-bot（単体版リポジトリ）から同居用に取り込んだファイル。
// ポストの言語を取得する（/ja を付けるかの判定用）。
// 1) api.vxtwitter.com（埋め込み本体と同じサービス。lang が取れる）
// 2) api.fxtwitter.com（予備。tweet.lang が取れる）
// どちらも公開ポストの読み取り専用APIで、ログインは不要。

const UA = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
const TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;

const cache = new Map(); // id -> { at:number, info:object|null }

async function fetchJson(url, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

function normalizeVx(data) {
  if (!data || typeof data !== 'object' || !data.tweetID) return null;
  return {
    lang: data.lang ?? null,
    text: data.text ?? '',
    source: 'vxtwitter',
    authorName: data.user_name ?? null,
    authorScreenName: data.user_screen_name ?? null,
    authorAvatarUrl: data.user_profile_image_url ?? null,
    dateEpoch: data.date_epoch ?? null,
    likes: data.likes ?? null,
    retweets: data.retweets ?? null,
    replies: data.replies ?? null,
    media: Array.isArray(data.media_extended) ? data.media_extended : [],
    mediaUrls: Array.isArray(data.mediaURLs) ? data.mediaURLs : [],
    sensitive: Boolean(data.possibly_sensitive),
    translation: data.translation?.text ?? null,
    quote: data.qrt ? normalizeVx(data.qrt) : null,
  };
}

function normalizeFx(data) {
  const tweet = data?.tweet;
  if (!tweet) return null;
  const media = [
    ...(tweet.media?.photos ?? []).map((m) => ({ type: 'image', url: m.url })),
    ...(tweet.media?.videos ?? []).map((m) => ({
      type: m.type ?? 'video',
      url: m.url,
      thumbnail_url: m.thumbnail_url ?? null,
    })),
  ];
  return {
    lang: tweet.lang ?? null,
    text: tweet.text ?? '',
    source: 'fxtwitter',
    authorName: tweet.author?.name ?? null,
    authorScreenName: tweet.author?.screen_name ?? null,
    authorAvatarUrl: tweet.author?.avatar_url ?? null,
    dateEpoch: tweet.created_timestamp ?? null,
    likes: tweet.likes ?? null,
    retweets: tweet.retweets ?? null,
    replies: tweet.replies ?? null,
    media,
    mediaUrls: media.map((m) => m.url).filter(Boolean),
    sensitive: false,
    translation: null,
    quote: tweet.quote ? normalizeFx({ tweet: tweet.quote }) : null,
  };
}

/**
 * @returns {Promise<{lang:string|null,text:string,source:string}|null>}
 * 取得できなければ null（呼び出し側は素のvxtwitterリンクだけを投稿する）。
 */
export async function fetchPostInfo({ user, id }, fetchImpl = fetch) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.info;

  let info = null;
  try {
    info = normalizeVx(
      await fetchJson(`https://api.vxtwitter.com/${user}/status/${id}`, fetchImpl),
    );
  } catch (err) {
    console.warn(`[vx] api.vxtwitter.com 取得失敗 (${id}): ${err.message}`);
  }
  if (!info) {
    try {
      info = normalizeFx(
        await fetchJson(`https://api.fxtwitter.com/${user}/status/${id}`, fetchImpl),
      );
    } catch (err) {
      console.warn(`[vx] api.fxtwitter.com 取得失敗 (${id}): ${err.message}`);
    }
  }

  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(id, { at: Date.now(), info });
  return info;
}

/**
 * 日本語訳だけを取得する（api.vxtwitter.com の /ja 付き）。
 * 取得できなければ null。
 */
export async function fetchPostTranslation({ user, id }, fetchImpl = fetch) {
  try {
    const data = await fetchJson(
      `https://api.vxtwitter.com/${user}/status/${id}/ja`,
      fetchImpl,
    );
    return data?.translation?.text ?? null;
  } catch (err) {
    console.warn(`[vx] 翻訳取得失敗 (${id}): ${err.message}`);
    return null;
  }
}

export function clearPostInfoCache() {
  cache.clear();
}
