#!/usr/bin/env node
// 「外部へデータを送らない」ルールの静的チェック（依存パッケージなし）。
//   node scripts/check-egress.mjs            検査だけ行う（問題があれば終了コード 1）
//   node scripts/check-egress.mjs --fix      CSP の meta が無いページに基準を挿入する
//   node scripts/check-egress.mjs --update-sums   common/lib の SHA-256 一覧を作り直す
//
// 何を見るか
//  1. すべての HTML に、スクリプトより前に置かれた CSP の meta があり、基準より緩んでいない
//  2. 自作の HTML / JS に、通信につながる記述（fetch・XHR・外部URL など）がない
//     例外にしたい行は、同じ行の末尾に「egress-ok: 理由」と書く
//  3. common/lib に同梱したライブラリが、記録した SHA-256 から変わっていない
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parse, validate, META_TAGS } from './csp.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP_DIRS = new Set(['.git', 'node_modules', '_site']);
const args = new Set(process.argv.slice(2));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const rel = (p) => relative(ROOT, p).split(sep).join('/');
const files = walk(ROOT);
const htmlFiles = files.filter((f) => f.endsWith('.html'));
const isLib = (f) => rel(f).startsWith('common/lib/');
// 自作のスクリプト（ビルド前のソースを含む）。ビルド出力 dist/ はバンドルされていて読めないので対象外（実行時テストと CSP で守る）
const jsFiles = files.filter((f) => /\.(js|mjs|jsx|ts|tsx)$/.test(f) && !isLib(f) && !rel(f).startsWith('scripts/') && !/(^|\/)dist\//.test(rel(f)));

const problems = [];
const add = (file, msg) => problems.push(`${rel(file)}: ${msg}`);

// ---------- 1. CSP の meta ----------
const CSP_RE = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*\/?>/i; // 値に ' を含むので " 囲みのみ対応
for (const f of htmlFiles) {
  let html = readFileSync(f, 'utf8');
  if (!CSP_RE.test(html) && args.has('--fix')) {
    // charset の meta の直後に、同じ字下げで挿入する
    html = html.replace(/^([ \t]*)(<meta\s+charset=[^>]*>)[ \t]*\n/im, (_all, indent, tag) =>
      `${indent}${tag}\n` + META_TAGS.split('\n').map((l) => indent + l.trim()).join('\n') + '\n');
    writeFileSync(f, html);
    console.log(`fixed: ${rel(f)}`);
  }
  const m = html.match(CSP_RE);
  if (!m) { add(f, 'CSP の <meta http-equiv="Content-Security-Policy"> がありません（--fix で挿入できます）'); continue; }
  for (const p of validate(parse(m[1]))) add(f, `CSP: ${p}`);
  const head = html.slice(0, m.index);
  if (/<(script|link|img|iframe|style)\b/i.test(head)) add(f, 'CSP の meta は、スクリプト・CSS の読み込みより前に置いてください');
  if (!/<meta\s+name=["']referrer["']\s+content=["']no-referrer["']/i.test(html)) add(f, '<meta name="referrer" content="no-referrer"> がありません');
}

// ---------- 2. 通信につながる記述 ----------
const HTML_RULES = [
  [/\b(src|href|action|formaction|poster|srcset|data|ping)\s*=\s*["']?\s*(https?:)?\/\//i, '外部URLを指す属性'],
  [/<a\b[^>]*\bping\s*=/i, '<a ping>（クリックを外部へ通知する）'],
  [/<link\b[^>]*\brel\s*=\s*["']?(prefetch|preconnect|dns-prefetch|prerender|modulepreload)/i, '先読み（接続だけでも相手に知られる）'],
  [/<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i, 'meta refresh（外部へ移動できてしまう）'],
  [/<iframe\b|<embed\b|<object\b/i, '埋め込み要素'],
];
const JS_RULES = [
  [/\bfetch\s*\(/, 'fetch()'],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
  [/\bWebSocket\b|\bEventSource\b/, 'WebSocket / EventSource'],
  [/\bsendBeacon\b/, 'navigator.sendBeacon'],
  [/\b(webkit)?RTCPeerConnection\b/, 'WebRTC（CSP では止められない）'],
  [/\bwindow\.open\s*\(|\blocation\s*(\.href|\.assign|\.replace)?\s*=[^=]|\blocation\.(assign|replace)\s*\(/, '別ページへの移動（URLにデータを載せて送れてしまう）'],
  [/\bimport\s*\(|\bimportScripts\s*\(/, '動的な読み込み'],
  [/["'`]\s*(https?:)?\/\/[a-z0-9]/i, '文字列中の外部URL'],
  [/\bnavigator\.serviceWorker\b/, 'Service Worker（導入するときは設計を見直す）'],
];
const URL_OK = /http:\/\/www\.w3\.org\//; // SVG などの名前空間は通信しない

function scan(file, text, rules) {
  text.split('\n').forEach((line, i) => {
    if (/egress-ok:/.test(line)) return;
    for (const [re, label] of rules) {
      if (re.test(line) && !(label === '文字列中の外部URL' && URL_OK.test(line))) {
        add(file, `${i + 1}行目: ${label} — ${line.trim().slice(0, 90)}`);
      }
    }
  });
}
for (const f of htmlFiles) scan(f, readFileSync(f, 'utf8'), HTML_RULES);
for (const f of jsFiles) scan(f, readFileSync(f, 'utf8'), JS_RULES);

// ---------- 3. 同梱ライブラリの改ざん・差し替え検知 ----------
const SUMS = join(ROOT, 'common/lib/SHA256SUMS');
const libFiles = files.filter(isLib).filter((f) => !f.endsWith('SHA256SUMS')).sort();
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const current = libFiles.map((f) => `${sha(f)}  ${rel(f).replace('common/lib/', '')}`);
if (args.has('--update-sums')) {
  writeFileSync(SUMS, current.join('\n') + '\n');
  console.log(`updated: ${rel(SUMS)} (${current.length} files)`);
} else if (!existsSync(SUMS)) {
  add(SUMS, '一覧がありません（--update-sums で作成）');
} else {
  const recorded = readFileSync(SUMS, 'utf8').trim().split('\n');
  for (const l of current) if (!recorded.includes(l)) add(SUMS, `記録と一致しない、または未記録: ${l.split('  ')[1]}`);
  for (const l of recorded) if (!current.includes(l)) add(SUMS, `記録にあるが見つからない/変更された: ${l.split('  ')[1]}`);
}

if (problems.length) {
  console.error(`\n外部通信チェック: ${problems.length} 件の問題\n` + problems.map((p) => ` - ${p}`).join('\n'));
  process.exit(1);
}
console.log(`外部通信チェック: OK（HTML ${htmlFiles.length} 件 / JS ${jsFiles.length} 件 / 同梱ライブラリ ${libFiles.length} 件）`);
