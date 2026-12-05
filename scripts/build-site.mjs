#!/usr/bin/env node
// 公開物だけを _site/ に組み立てる（GitHub Pages に載せるのはこの中身だけ）。
//  - 開発用のファイル（scripts/・package.json・*.md など）は含めない
//  - site.config.json の unpublished に書いたフォルダは含めず、入口ページのカードも消す。siteExclude のファイルも含めない
//  - フォルダに package.json と build スクリプトがあれば、ビルドして dist/ を公開する
//    （TypeScript・Rust/Go の WebAssembly など、HTML 以外の言語で書くツール用）
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, '_site');
const config = JSON.parse(readFileSync(join(ROOT, 'site.config.json'), 'utf8'));
const unpublished = new Set(config.unpublished ?? []);
const siteExclude = config.siteExclude ?? [];

const DEV_ONLY = new Set([
  '.git', '.github', '.gitignore', 'node_modules', '_site', 'scripts',
  'package.json', 'package-lock.json', 'site.config.json', 'prompt.md', 'README.md',
]);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

for (const name of readdirSync(ROOT)) {
  if (DEV_ONLY.has(name) || unpublished.has(name)) continue;
  const src = join(ROOT, name);
  if (!statSync(src).isDirectory()) { cpSync(src, join(OUT, name)); continue; }

  const pkgPath = join(src, 'package.json');
  const pkg = existsSync(pkgPath) ? JSON.parse(readFileSync(pkgPath, 'utf8')) : null;
  if (pkg?.scripts?.build) {
    console.log(`build: ${name}`);
    const run = (cmd, a) => execFileSync(cmd, a, { cwd: src, stdio: 'inherit' });
    run('npm', [existsSync(join(src, 'package-lock.json')) ? 'ci' : 'install', '--no-audit', '--no-fund']);
    run('npm', ['run', 'build']);
    const dist = join(src, 'dist');
    if (!existsSync(dist)) throw new Error(`${name}: build の出力 ${name}/dist/ がありません`);
    cpSync(dist, join(OUT, name), { recursive: true });
  } else {
    cpSync(src, join(OUT, name), { recursive: true });
  }
}

// 公開するフォルダの中でも出したくないファイル（配布用の原稿など）を消す
for (const f of siteExclude) rmSync(join(OUT, f), { force: true });

// 非公開にしたツールのカードを、公開用の入口ページから消す
const indexPath = join(OUT, 'index.html');
let index = readFileSync(indexPath, 'utf8');
for (const name of unpublished) {
  const card = new RegExp(`\\n?[ \\t]*<article\\b[^>]*data-tool="${name}"[^>]*>[\\s\\S]*?</article>\\n?`);
  index = index.replace(card, '\n');
}
writeFileSync(indexPath, index);
console.log(`site: ${OUT}（非公開: ${[...unpublished].join(', ') || 'なし'} / 除外ファイル: ${siteExclude.length}）`);
