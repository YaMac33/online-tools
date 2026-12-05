// 「外部へデータを送らない」ための Content-Security-Policy の基準と検査ロジック。
// GitHub Pages は HTTP ヘッダを設定できないため、各 HTML の <meta http-equiv> で配る。
// 基準を変えるときはここだけを直し、`node scripts/check-egress.mjs --fix` で全ページに反映する。

// 基準ポリシー（すべての通信先を同一オリジンの静的ファイルだけに絞る）
export const BASELINE = {
  'default-src': ["'none'"],
  'script-src': ["'self'"],
  'style-src': ["'self'"],
  'img-src': ["'self'", 'data:', 'blob:'],
  'media-src': ["'self'", 'blob:'],
  'font-src': ["'self'"],
  'worker-src': ["'self'", 'blob:'],
  // 'none' = fetch / XHR / WebSocket / EventSource / sendBeacon をすべて禁止
  'connect-src': ["'none'"],
  'form-action': ["'none'"],
  'base-uri': ["'none'"],
  'object-src': ["'none'"],
  'frame-src': ["'none'"],
};

// ツール側が「理由を書いたうえで」緩めてよいもの。外部オリジンは決して許可しない。
export const ALLOWED_RELAXATIONS = {
  // WebAssembly を使うツール
  'script-src': ["'self'", "'wasm-unsafe-eval'"],
  // 同じサイトの .wasm やデータファイルを読み込むツール（外部は不可）
  'connect-src': ["'none'", "'self'"],
};

export function serialize(policy) {
  return Object.entries(policy).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

export function parse(text) {
  const policy = {};
  for (const part of text.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length) policy[tokens[0].toLowerCase()] = tokens.slice(1);
  }
  return policy;
}

// ポリシーが基準より緩んでいないかを調べ、問題の一覧を返す（空なら合格）
export function validate(policy) {
  const problems = [];
  for (const [dir, base] of Object.entries(BASELINE)) {
    const got = policy[dir];
    if (!got) { problems.push(`${dir} がありません`); continue; }
    const allowed = new Set(ALLOWED_RELAXATIONS[dir] ?? base);
    for (const s of base) allowed.add(s);
    for (const s of got) {
      if (!allowed.has(s)) problems.push(`${dir} に許可されていない値があります: ${s}`);
    }
    if (dir === 'connect-src' && got.includes("'none'") && got.length > 1) {
      problems.push("connect-src は 'none' と他の値を同時に書けません");
    }
  }
  for (const dir of Object.keys(policy)) {
    if (!(dir in BASELINE)) problems.push(`基準にないディレクティブです: ${dir}（基準を直してから使う）`);
  }
  return problems;
}

export const META_TAGS =
  `<meta http-equiv="Content-Security-Policy" content="${serialize(BASELINE)}">\n` +
  `  <meta name="referrer" content="no-referrer">`;
