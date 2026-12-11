// x-vxtwitter-ja-bot（単体版リポジトリ）から同居用に取り込んだファイル。
// x.com / twitter.com のポストURL検出・vxtwitter変換・言語判定・
// 言語判定に関する純粋ロジック。
// Discord.js には依存しないので、そのまま単体テストできる。

// 対応ドメイン: x.com / twitter.com（www. / mobile. 付きも可）
// パス: /<ユーザー名>/status/<ID>（末尾に /photo/1 等が付いていても可）
// すでに vxtwitter / fixvx のURLは変換対象にしない。
const X_URL_RE =
  /https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})(?:\/[A-Za-z0-9_]+(?:\/\d+)?)?(?:\?[^\s<>"')\]]*)?/gi;

/**
 * メッセージ本文からXポストURLを抽出する。
 * - <https://x.com/...> のように山括弧で囲まれたもの（埋め込み抑制の意図）は除外
 * - ||https://x.com/...|| のスポイラーは spoiler=true として返す
 * - 同じポストの重複は1件にまとめる
 * @returns {{user:string, id:string, raw:string, spoiler:boolean}[]}
 */
export function extractXPostUrls(content) {
  if (!content) return [];
  const found = [];
  const seen = new Set();
  for (const match of content.matchAll(X_URL_RE)) {
    const raw = match[0];
    const start = match.index;
    const before = content.slice(Math.max(0, start - 2), start);
    const after = content.slice(start + raw.length, start + raw.length + 2);
    if (before.endsWith('<')) continue; // <URL> は意図的な埋め込み抑制
    const spoiler = before === '||' && after.startsWith('||');
    const user = match[1];
    const id = match[2];
    // /i/status/... のような特殊パスはユーザー名 "i" として拾われるが、
    // vxtwitter側はIDで解決できるためそのまま使える。
    const key = id;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ user, id, raw, spoiler });
  }
  return found;
}

/** 本文にX以外のURLが残っているか（元メッセージの埋め込み抑制をしてよいかの判定用） */
export function hasOtherUrls(content, xUrls) {
  let rest = content ?? '';
  for (const u of xUrls) rest = rest.split(u.raw).join(' ');
  return /https?:\/\/[^\s<>"')\]]+/i.test(rest);
}

const KANA_RE = /[ぁ-んァ-ヶ]/;

/**
 * ポストが日本語かどうかを判定する。
 * APIの lang を最優先し、lang が無い／und のときだけ本文のかな有無で推定する。
 * @returns {boolean|null} true=日本語, false=日本語以外, null=判定不能
 */
export function isJapanesePost({ lang, text } = {}) {
  if (lang && lang !== 'und') return lang === 'ja';
  const body = (text ?? '').replace(/https?:\/\/\S+/g, ' ').trim();
  if (!body) return null;
  return KANA_RE.test(body);
}

/**
 * vxtwitter URLを組み立てる。日本語以外（false）のときだけ末尾に /ja を付ける。
 * 判定不能（null）のときは付けない（日本語ポストに誤って翻訳表示を付けないため）。
 */
export function buildVxUrl({ user, id }, japanese) {
  const base = `https://vxtwitter.com/${user}/status/${id}`;
  return japanese === false ? `${base}/ja` : base;
}
