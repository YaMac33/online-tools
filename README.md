# tools

LGWAN 環境内で使える、ブラウザだけで動くオフラインツール集です。
インストール不要で、最上部の `index.html`（ツール一覧）か、各ツールのフォルダの `index.html` をブラウザ（Microsoft Edge / Google Chrome）で開くだけで使えます。ツールは今後随時追加していきます。

## 方針

- **オフライン動作**：処理はすべて端末内で完結し、ファイルは外部に送信されません。
- **ビルド不要**：フレームワークや `npm` は使わず、HTML / CSS / JavaScript だけで動きます。
- **共通部分は `common/` に集約**：見た目（CSS）・共通の小さな関数（JS）・第三者ライブラリは `common/` に1つだけ置き、全ツールが共有します。
- **`tools/` ごと配置して使う**：各ツールは `../common/` を参照するため、`tools/` ディレクトリごと置いてください（ツールのフォルダだけを単体で持ち出すと動きません）。
- **ライブラリは同梱**：第三者ライブラリは CDN ではなく `common/lib/` に置きます。

## ツール一覧

| ツール | フォルダ | できること | 同梱ライブラリ | オフライン |
|---|---|---|---|---|
| 音声 切り取り・結合ツール | `audio-cut-join/` | 音声・動画（mp3 / wav / m4a / mp4 など）を読み込み、波形を見ながら範囲の切り取り・分割・並べ替え・結合を行い、MP3 または WAV で書き出す | lamejs | ○ |
| MP4→MP3 音声抽出ツール | `mp4-to-mp3/` | 動画から音声だけを取り出して MP3 で保存する。ビットレート等のプリセットあり、複数ファイルの一括変換・一括保存に対応 | lamejs | ○ |
| オフラインPDFツール | `pdf-tools/` | PDF の分割（ページ指定）、結合、画像から PDF への変換 | pdf-lib | ○ |
| PDF書き込みビューアー | `pdf-annotator/` | PDF 上への描画・テキスト注釈・消しゴム、元に戻す／やり直し、拡大縮小、注釈入り PDF の保存 | PDF.js, pdf-lib | ○ |
| 窓口受付当番表作成アプリ | `window-duty-app/` | 1か月分の窓口受付当番表を自動割当で作成し、セル入れ替え・名前書き換えで微調整、CSV（BOM 付き UTF-8）で出力する。データは localStorage に保存。使い方は `window-duty-app/README.html` | なし | ○ |

> `pdf-annotator/` は個人利用を想定した配布物で、再配布は禁止です（詳細は `pdf-annotator/README.txt`）。

## ディレクトリ構成

```
tools/
├── README.md
├── index.html                    入口ページ（ツール一覧）
├── prompt.md                     新しいツールを Claude に作らせるときの依頼文テンプレート
├── common/                       全ツール共通（ここを直すと全ツールに反映される）
│   ├── css/common.css            配色（ライト／ダーク）・ボタン・パネル・フォーム・表・メッセージなどの共通スタイル
│   ├── js/common.js              共通の小さな関数（グローバル Tools）
│   ├── lib/                      第三者ライブラリ（lamejs / pdf-lib / pdfjs）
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
2. `index.html` の `<head>` で `../common/css/common.css` → `style.css`（あれば）の順に読み込み、`</body>` の直前で `../common/lib/` のライブラリ → `../common/js/common.js` → `app.js` の順に `<script src>` で読み込む。
3. 見た目は `common.css` の部品と `var(--…)` の色を使う。色を直接（`#fff` など）書かない。ツール固有のレイアウトだけを `style.css` に書く。
4. 同じ処理を2つのツールで書きそうになったら、`common/js/common.js` に移す。共通CSSに足りない部品が出たら `common.css` に足す（ツール側にコピーしない）。
5. CSS・JavaScript を `index.html` に直接書かない。
6. 外部 CDN・外部 API・Web フォントなど、外部への通信が発生するものは使わない。ライブラリは `common/lib/<名前>/` に置き、`common/third-party-licenses.txt` に名前とライセンスを書く。
7. `file://` で開いて動くこと。ES Modules（`type="module"`）は `file://` で動かないため使わない。
8. 個人名・自治体名・部署名などの固有名詞は、サンプルや画面文言に含めず `〇〇` にする。
9. 追加したら、この README の「ツール一覧」と、最上部の `index.html`（入口ページ）に、それぞれ1件足す。
10. 作業は別ブランチで行い、`main` にマージして push する。

## 注意点

- **`common/` を直すと全ツールに影響します。** 変更したら、すべてのツールの画面を開いて崩れていないか確認してください。
- **`pdf-annotator/` は、フォルダだけを ZIP にして配る使い方ができなくなりました。** `common/` を参照するため、配る場合は `common/` と一緒に入れる必要があります（`pdf-annotator/README.txt` の「ZIPを解凍して index.html を開く」は、この構成が前提です）。
