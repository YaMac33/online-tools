# online-tools

ブラウザの中だけで動くツール集です。**GitHub Pages で公開し、そのページにアクセスして使います。**
インストールは不要で、入力したファイルや文字は、使っている端末の外へ**一切送信されません**（処理も保存もすべてブラウザ内・端末内で完結します）。

公開先：`https://<ユーザー名>.github.io/online-tools/`（初回の設定は「公開のしかた」を参照）

## 方針

最優先は次の1つです。**クライアント側から外部へデータを送らない。**

- **処理・保存はすべて端末内**：ファイルは読み込んだブラウザの中で処理し、結果は「ダウンロード」で書き出す。保存が必要な場合も `localStorage` / IndexedDB / OPFS（どれも端末内）だけを使う。
- **通信は「このサイトの静的ファイルを読み込む」ことだけ**：既定では `fetch` / XHR / WebSocket も使えない設定にしている。
- **外部の部品は使わない**：CDN・外部 API・Web フォント・アクセス解析・外部画像はすべて禁止。第三者ライブラリは `common/lib/` に同梱する。
- **ビルド手順や HTML 以外の言語を使ってよい**（下の「使える技術」を参照）。ただし、上の3点は必ず守る。
- **共通部分は `common/` に集約**：見た目（CSS）・共通の小さな関数（JS）・第三者ライブラリは `common/` に1つだけ置き、全ツールが共有する。

## 方針をどう守るか

「気をつける」だけに頼らず、3段で機械的に止めています。

| 段 | 仕組み | 何をするか |
|---|---|---|
| 1 | **CSP（Content-Security-Policy）** | 各ページの `<meta>` で、ブラウザに「外部への通信・読み込みを全部拒否」と指示する。ツールのコードが間違っていても、悪意があっても、ブラウザが送信前に止める |
| 2 | **静的チェック** `npm run check` | 自作の HTML / JS に `fetch`・外部URL・別ページへの移動などが無いか、CSP が基準より緩んでいないか、同梱ライブラリが記録から変わっていないか（SHA-256）を調べる |
| 3 | **実ブラウザのテスト** `npm run verify` | Chrome で全ページを開いて外部通信・CSP 違反・エラーが無いことを確認し、さらに外部への送信を実際に試して止まることを確認する。各ツールの主要な操作（読み込み→処理→書き出し）も動かす |

GitHub Actions が 2・3 を毎回実行し、**合格したときだけ**公開します（`.github/workflows/pages.yml`）。

### 基準の CSP

```
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:;
media-src 'self' blob:; font-src 'self'; worker-src 'self' blob:; connect-src 'none';
form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'
```

定義は `scripts/csp.mjs` の1か所だけです。各ページへは `node scripts/check-egress.mjs --fix` で入ります。ツールが緩めてよいのは、次の2点だけです（外部オリジンは書けません。書くと静的チェックが失敗します）。

| 緩める内容 | 使う場面 |
|---|---|
| `script-src 'self' 'wasm-unsafe-eval'` | WebAssembly を使うとき |
| `connect-src 'self'` | 同じサイトに置いた `.wasm` やデータファイルを読み込むとき |

### 限界（正直に書いておくこと）

- **CSP では止められない経路がある**：WebRTC、`window.open` や `location = ...` による別ページへの移動（URL にデータを載せて送れてしまう）。これらは静的チェックで使用を禁止しているため、**コードを書く人が避けること**と、レビューで見ることが前提です。
- **GitHub Pages は HTTP ヘッダを設定できない**ため、CSP は `<meta>` で配っています。`frame-ancestors` など `<meta>` では効かない指示は使えません。
- **サイトそのものが書き換えられたら守れません**：公開サイトのコードは、開くたびにインターネットから届きます。リポジトリへの書き込み権限が奪われると、中身を差し替えられる恐れがあります。GitHub アカウントの二段階認証、`main` ブランチの保護（直接 push の制限・必須チェック）を有効にしてください。
- **ページを開いたこと自体は GitHub に記録されます**（アクセス元の IP アドレスなど）。入力した内容は含まれません。`referrer` は送らない設定にしています。
- 同梱ライブラリ（`common/lib/`）は圧縮済みで、中身の静的チェックはできません。CSP と実ブラウザのテスト、SHA-256 の記録で守っています。

## 使える技術

GitHub Pages は**静的ファイルを配るだけ**で、サーバー側で動く処理（バックエンド）は置けません。置かないことがこの方針の前提でもあります。ここでいう「バックエンド」は、**ブラウザの中で動く処理**のことです。

| 使いたいもの | 方法 |
|---|---|
| TypeScript、バンドラ（Vite / esbuild など） | ツールのフォルダに `package.json` を置き、`build` スクリプトで `dist/` に出力する。CI がビルドして `dist/` を公開する |
| Rust / Go / C++ など | WebAssembly にビルドして、同じ手順で `dist/` に出す。CSP は上の表のとおり必要分だけ緩める |
| Python など | WebAssembly 版（Pyodide など）を使える可能性がある。**本体ごと同梱**し、CDN からは読まない（容量と CSP は実際に試して確認する） |
| 重い処理 | Web Worker を使う（`worker-src 'self' blob:` は許可済み） |
| データの保存 | `localStorage` / IndexedDB / OPFS（端末内）。何がどこに保存されるかを画面にも書く |
| ES Modules | 使ってよい（`file://` で開く縛りは無くなった）。動的な `import()` は静的チェックの対象なので、必要な場合は同じ行に `egress-ok: 理由` と書く |

注意：GitHub Pages では `Cross-Origin-Opener-Policy` などを設定できないため、`SharedArrayBuffer` を使うマルチスレッドの WebAssembly は、標準のままでは使えません。

### ビルドが必要なツールの置き方

```
<tool-name>/
├── package.json       "scripts": { "build": "..." } を持つ（出力先は dist/）
├── src/               ソース（公開されない）
└── dist/              build の出力（公開される。コミットしなくてよい）
```

`scripts/build-site.mjs` が、`build` スクリプトを持つフォルダだけをビルドして `dist/` を `_site/<tool-name>/` に置きます。静的チェックは `src/` の `.ts` / `.js` までを見ます。`dist/` はバンドルされて読めないため、CSP と実ブラウザのテストで守ります（`_site/` のページはすべて実際に開いて検査されます）。

## 公開のしかた

初回だけ、リポジトリの設定が必要です（コードからは変更できません）。

1. GitHub のリポジトリで **Settings → Pages → Build and deployment → Source** を **GitHub Actions** にする。
2. `main` に push する。検査に合格すると自動で公開される。

以降は `main` への push のたびに「検査 → ビルド → 公開」が走ります。検査に失敗すると、公開は更新されません。

**公開しないツール**は `site.config.json` の `unpublished` に書きます。リポジトリには残したまま、公開サイトからはフォルダも入口ページのカードも消えます（カードは `index.html` の `data-tool` で対応づけています）。ツールのフォルダは公開したいが、配布用の原稿など一部のファイルは出したくないときは、`siteExclude` にファイルのパスを書きます（現在は `pdf-annotator/` 内の記事原稿3点が対象）。

## ツール一覧

| ツール | フォルダ | できること | 同梱ライブラリ |
|---|---|---|---|
| 音声 切り取り・結合ツール | `audio-cut-join/` | 音声・動画（mp3 / wav / m4a / mp4 など）を読み込み、波形を見ながら範囲の切り取り・分割・並べ替え・結合を行い、MP3 または WAV で書き出す | lamejs |
| MP4→MP3 音声抽出ツール | `mp4-to-mp3/` | 動画から音声だけを取り出して MP3 で保存する。ビットレート等のプリセットあり、複数ファイルの一括変換・一括保存に対応 | lamejs |
| PDFツール | `pdf-tools/` | PDF の分割（ページ指定）、結合、画像から PDF への変換 | pdf-lib |
| PDF書き込みビューアー | `pdf-annotator/` | PDF 上への描画・テキスト注釈・消しゴム、元に戻す／やり直し、拡大縮小、注釈入り PDF の保存 | PDF.js, pdf-lib |
| 窓口受付当番表作成アプリ | `window-duty-app/` | 1か月分の窓口受付当番表を自動割当で作成し、セル入れ替え・名前書き換えで微調整、CSV（BOM 付き UTF-8）で出力する。データは localStorage に保存。使い方は `window-duty-app/README.html` | なし |

> `pdf-annotator/` は、公開サイトでの利用は自由ですが、ZIP などでの再配布は禁止です（詳細は `pdf-annotator/README.txt`）。

## ディレクトリ構成

```
online-tools/
├── README.md
├── index.html                    入口ページ（ツール一覧）
├── prompt.md                     新しいツールを Claude に作らせるときの依頼文テンプレート
├── site.config.json              公開しないツールの一覧
├── package.json                  検査・公開用の補助（ツール本体の実行には不要）
├── .github/workflows/pages.yml   検査 → ビルド → GitHub Pages へ公開
├── scripts/
│   ├── csp.mjs                   基準の CSP と、緩め方の許可範囲
│   ├── check-egress.mjs          静的チェック（CSP・通信につながる記述・同梱ライブラリのハッシュ）
│   ├── build-site.mjs            公開物だけを _site/ に組み立てる
│   └── verify-pages.mjs          Chrome での実行時テスト
├── common/                       全ツール共通（ここを直すと全ツールに反映される）
│   ├── css/common.css            配色（ライト／ダーク）・ボタン・パネル・フォーム・表・メッセージなどの共通スタイル
│   ├── js/common.js              共通の小さな関数（グローバル Tools）
│   ├── lib/                      第三者ライブラリ（lamejs / pdf-lib / pdfjs）と SHA256SUMS
│   └── third-party-licenses.txt  同梱ライブラリのライセンス表記
└── <tool-name>/                  ツールごと
    ├── index.html                画面の構造（必須）
    ├── app.js                    そのツール固有の処理
    └── style.css                 そのツール固有のレイアウト（共通CSSで足りるなら不要）
```

### 共通CSS（`common/css/common.css`）で使えるもの

| 種類 | クラス・要素 |
|---|---|
| 配色 | `var(--bg)` `--panel` `--panel-alt` `--text` `--muted` `--line` `--accent` `--ok` `--ng` `--warn` など。ダークモードは自動で切り替わる |
| ページ | `.wrap`（幅 980px）／`.wrap.wide`（幅 1180px）、見出し `h1` ＋説明 `.sub`、`.panel`（枠付きの区画）、`.panel-head`（区画の見出し行） |
| ボタン | `button`（標準）、`.primary`、`.danger`、`.active`、`.sm`、`.icon`、`.block`（全幅）、リンクをボタン風にする `.btn`、保存リンク `a.dl` |
| フォーム | `input` / `select` / `textarea`（そのまま整う）、`.cap`（項目名）、`.field`（項目名＋入力欄）、`.w-full`、`.settings`（設定欄のグリッド）、`.presets` |
| ファイル入力 | `.drop`（ドロップ領域。中身は `.drop-title` `.drop-note`） |
| メッセージ | `.msg` ＋ `.ok` / `.ng` / `.warn` / `.info` / `.working` |
| 表 | `.table-wrap` の中に `table`（空の行は `td.empty-cell`） |
| その他 | `.row` `.actions` `.spacer`（横並び）、`.muted` `.small` `.note` `.hint` `.empty` `.ok` `.ng`（文字）、`.badge` |

### 共通JS（`common/js/common.js`）で使えるもの

`Tools.$` / `Tools.$$`（要素取得）、`Tools.esc`（HTMLエスケープ）、`Tools.clamp`、`Tools.sleep`、`Tools.fmtSize`（バイト数表示）、`Tools.fmtTime`（秒数表示）、`Tools.downloadBlob`（ファイル保存）、`Tools.showMsg`（`.msg` に文字を出す）。

## ツールを追加するときのルール

1. フォルダ名は英小文字とハイフン（例: `csv-viewer`）。上の構成にそろえる。
2. `index.html` の `<head>` の先頭（`<meta charset>` の直後）に CSP の `<meta>` を置く。自分で書かず、`node scripts/check-egress.mjs --fix` で入れる。その後、`../common/css/common.css` → `style.css`（あれば）の順に読み込み、`</body>` の直前で `../common/lib/` のライブラリ → `../common/js/common.js` → `app.js` の順に `<script src>` で読み込む。
3. 見た目は `common.css` の部品と `var(--…)` の色を使う。色を直接（`#fff` など）書かない。ツール固有のレイアウトだけを `style.css` に書く。
4. 同じ処理を2つのツールで書きそうになったら、`common/js/common.js` に移す。共通CSSに足りない部品が出たら `common.css` に足す（ツール側にコピーしない）。
5. **CSS・JavaScript を `index.html` に直接書かない。** `style="..."` 属性、`onclick="..."` などのインライン記述も使えない（CSP が止める）。見た目の指定は `style.css` のクラスで、イベントは `app.js` の `addEventListener` で書く。JavaScript から `el.style.width = ...` と値を設定するのは問題ない。
6. **外部への通信は一切しない。** CDN・外部 API・Web フォント・解析タグ・外部画像・`fetch` / XHR / WebSocket / `sendBeacon` / WebRTC / `window.open` / `location` での移動は使わない。ライブラリは `common/lib/<名前>/` に置き、`common/third-party-licenses.txt` に名前とライセンスを書き、`node scripts/check-egress.mjs --update-sums` で SHA-256 を記録し直す。
7. 同じサイトのファイルを `fetch` で読み込む必要があるとき（WebAssembly など）だけ、そのページの CSP を許可範囲で緩め、理由を `index.html` のコメントに書く。外部オリジンは書かない。
8. 個人名・自治体名・部署名などの固有名詞は、サンプルや画面文言に含めず `〇〇` にする。
9. 追加したら、この README の「ツール一覧」と、最上部の `index.html`（入口ページ）に、それぞれ1件足す。入口ページのカードには `data-tool="フォルダ名"` を付ける。
10. `npm test`（静的チェック → ビルド → 実ブラウザのテスト）が通ることを確認する。新しいツールの主要な操作は、`scripts/verify-pages.mjs` の「主要な操作」に1つ足す。
11. 作業は別ブランチで行い、`main` にマージして push する。

## 開発のしかた

```bash
npm install        # 初回のみ（playwright-core だけ。ブラウザは入れず、インストール済みの Chrome を使う）
npm run check      # 静的チェック
npm run build      # 公開物を _site/ に組み立てる
npm run verify     # _site/ を Chrome で開いて検証する
npm test           # 上の3つを順に実行（CI と同じ）
```

Chrome の場所は自動で探します。見つからない場合は `CHROME_PATH=/path/to/chrome npm run verify` と指定してください。ツールの動作を手元で見るだけなら、`npm install` は不要で、`index.html` をブラウザで開けば動きます。

## 注意点

- **`common/` を直すと全ツールに影響します。** 変更したら `npm test` を通し、すべてのツールの画面を開いて崩れていないか確認してください。
- **以前の「`tools/` ごと配置して `file://` で開く」使い方**（LGWAN 内など、GitHub Pages に接続できない環境向け）は、保証の対象外です。現在のツールではページの読み込みに問題はありませんが、今後 ES Modules や WebAssembly を使うツールが増えると動かなくなります。
- **`pdf-annotator/` は、フォルダだけを ZIP にして配る使い方ができません。** `common/` を参照するため、配る場合は `common/` と一緒に入れる必要があります（`pdf-annotator/README.txt` の「ZIPを解凍して index.html を開く」は、この構成が前提です）。
