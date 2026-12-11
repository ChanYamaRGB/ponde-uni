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
  if (!data || typeof data !== 'object') return null;
  return {
    lang: data.lang ?? null,
    text: data.text ?? '',
    source: 'vxtwitter',
  };
}

function normalizeFx(data) {
  const tweet = data?.tweet;
  if (!tweet) return null;
  return {
    lang: tweet.lang ?? null,
    text: tweet.text ?? '',
    source: 'fxtwitter',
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

export function clearPostInfoCache() {
  cache.clear();
}
