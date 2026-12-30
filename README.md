# PNG Structure Inspector

PNG・APNG・JPEG の内部構造とメタデータを調べるデスクトップアプリです。画像のプレビューや、ファイル順のチャンク・マーカーの詳細を確認し、2枚の画像の基本情報・メタデータ・構造を比較できます。元の画像やメタデータは読み取り専用です。

## 入手と起動

[GitHub Releases の v1.1.0](https://github.com/mikoto2000/PSI/releases/tag/v1.1.0) から、OS と CPU に合ったファイルをダウンロードしてください。

| 対象 | 配布ファイル | 起動手順 |
| --- | --- | --- |
| Windows x64（ポータブル） | [png-structure-inspector-1.1.0-windows-x64.exe](https://github.com/mikoto2000/PSI/releases/download/v1.1.0/png-structure-inspector-1.1.0-windows-x64.exe) | EXE を直接実行します。 |
| Windows x64（インストーラー） | [PNG.Structure.Inspector_1.1.0_x64-setup.exe](https://github.com/mikoto2000/PSI/releases/download/v1.1.0/PNG.Structure.Inspector_1.1.0_x64-setup.exe) | セットアップ EXE を実行し、インストール後にアプリを起動します。 |
| macOS Intel（x64） | [PNG.Structure.Inspector_1.1.0_x64.dmg](https://github.com/mikoto2000/PSI/releases/download/v1.1.0/PNG.Structure.Inspector_1.1.0_x64.dmg) | DMG を開き、アプリを「アプリケーション」に移して起動します。 |
| macOS Apple Silicon（arm64） | [PNG.Structure.Inspector_1.1.0_aarch64.dmg](https://github.com/mikoto2000/PSI/releases/download/v1.1.0/PNG.Structure.Inspector_1.1.0_aarch64.dmg) | DMG を開き、アプリを「アプリケーション」に移して起動します。 |
| Linux amd64（DEB・APT 対応環境） | [PNG.Structure.Inspector_1.1.0_amd64.deb](https://github.com/mikoto2000/PSI/releases/download/v1.1.0/PNG.Structure.Inspector_1.1.0_amd64.deb) | ダウンロード先で `sudo apt install ./PNG.Structure.Inspector_1.1.0_amd64.deb` を実行し、インストール後にアプリを起動します。 |

主対象は **Windows 11 x64** です。開発ガイドに Windows 11 25H2 での動作確認記録があります。v1.1.0 は Windows x64、macOS x64・arm64、Linux x64 向けの CI ビルドが成功しています。表にある v1.1.0 の公開配布物の実機起動と操作は、Windows・macOS・Linux の全対象で未確認です。[v1.1.0 の CI 実行結果](https://github.com/mikoto2000/PSI/actions/runs/52730468437)

開発ビルドは、利用可能な場合に [GitHub Actions のビルド一覧](https://github.com/mikoto2000/PSI/actions/workflows/build.yml) の各実行結果の **Artifacts** から取得できます。ソースからの起動とビルドは [開発ガイド](DEVELOPMENT.md) を参照してください。

## 単一画像を調べる

1. **画像を開く** でファイルを選ぶか、画像を 1 個ウィンドウにドロップします。
2. 一覧で PNG のチャンクまたは JPEG のマーカーを選びます。詳細にはファイル先頭からのオフセットと項目固有の情報が表示されます。PNG ではファイルに保存された CRC と計算した CRC も確認できます。
3. PNG の **テキストメタデータ** では、同一 Keyword の項目もファイル順に個別表示します。JSON 本文は **整形 JSON** と **元のテキスト** を切り替えられ、コピーすると現在の表示形式の本文がクリップボードに入ります。

画像を開いた後は **←** で前の画像、**→** で次の画像へ移動できます。同じフォルダーの PNG / APNG / JPG / JPEG をファイル名順にたどり、先頭と末尾で止まります。

## 2枚を比較する

1. **2枚を比較** を選び、**左の画像を開く** と **右の画像を開く** でそれぞれファイルを選びます。
2. 2枚を開くと **基本情報の比較** と **画像の差分** が表示されます。初期表示は **メタデータ** です。チャンクやマーカーの一覧は **構造** に切り替えます。行を選ぶと **比較詳細** が表示されます。
3. **単一画像に戻る** を選ぶと単一画像表示に戻ります。比較前に画像を開いていた場合は、その画像が再表示されます。

### 判定の読み方

- **判定** 列の文字で **一致**、**変更**、**左のみ**、**右のみ** を区別できます。メタデータの本文や表示項目は行を選ぶと読み込みます。**未比較** は、本文がまだ読み込まれていないか、本文の判定に必要な情報が限られる状態です。**表示項目一致** は表示される項目の一致を示します。
- **構造** は順序・サイズ・オフセット・CRC を比較します。画素の差分やファイル全体のバイト一致は判定対象外です。
- 両方の走査が完了してメタデータ行が空の場合は **メタデータの項目はありません**、走査が未完了で行が空の場合は **読み取れたメタデータの項目はありません** と表示します。走査中断や Keyword の読み取り失敗で項目の有無を確定できない場合や、詳細の読み取りに失敗した場合は **取得不能** と表示することがあります。**構造警告 0 件** は警告の件数です。
- PNG と JPEG の組み合わせでも基本情報を比較できます。形式固有の項目は左右別々に表示します。APNG のチャンクは PNG 系として比較します。

### PNG テキストと JSON

PNG のテキストはチャンクの型（`tEXt`／`zTXt`／`iTXt`）と Keyword で対応づけます。同じ型・Keyword に複数の候補がある場合などは **対応未確定** と表示します。**左の項目** と **右の項目** で、ファイル順の番号とオフセットを確認して比較する候補を選びます。

通常テキストは本文と属性を比較します。少なくとも片側の本文を JSON として整形できれば **整形 JSON** と **元のテキスト** を切り替えられます。両側を整形できると **JSON の値の差分** に比較結果が表示されます。値に差分があればパスと左右の値が表に並び、値が一致すれば **JSON の値は一致しています。** と表示されます。差分の表では、片側に値がなければ **項目なし** と表示され、長い値が省略された場合は **完全な値を表示** で展開できます。特定の画像生成ツールの書式は不要です。

## 合成画像で試す

[compare-left.png](docs/demo/compare-left.png?raw=true) と [compare-right.png](docs/demo/compare-right.png?raw=true) を保存してください。どちらも 320 × 180 ピクセルの幾何図形と、この例用の `tEXt` を含みます。

1. **画像を開く** で `compare-left.png` を開き、**テキストメタデータ** の一覧で `Title` を選びます。本文に `Geometric demo` が表示されます。
2. **2枚を比較** を選び、左に `compare-left.png`、右に `compare-right.png` を開きます。**メタデータ** の `Title` と `Workflow` の行を順に選ぶと、一覧の判定がそれぞれ **一致** と **変更** になります。`LeftNote` は **左のみ**、`RightNote` は **右のみ** です。

   ![左右のプレビューとメタデータ一覧。Title は一致、Workflow は変更、LeftNote は左のみ、RightNote は右のみ、Tag は対応未確定](docs/screenshots/comparison-overview.png)

3. `Workflow` の **JSON の値の差分** で、パス `$["seed"]` の左の値が `42`、右の値が `43` であることを確認します。

   ![Workflow の比較詳細。JSON の値の差分に seed の左の値 42 と右の値 43 が表示されている](docs/screenshots/comparison-json.png)

4. `Tag` の判定は **対応未確定** です。行を選び、**左の項目** で `#5`、**右の項目** で `#6` を選ぶと、両側の本文が `draft` になり、比較詳細の **本文・属性** は **一致** になります。
5. **単一画像に戻る** を選ぶと、最初に開いた `compare-left.png` に戻ります。

画面例は、合成画像を使い、ファイル選択を模擬した環境でアプリの比較 UI を撮影したものです。

## 確認できる情報

### PNG / APNG

| 種類 | 表示内容 |
| --- | --- |
| `IHDR`, `PLTE`, `IDAT`, `IEND` | 画像ヘッダー、RGB パレット、画像データのサイズと CRC、終端 |
| `tEXt`, `zTXt`, `iTXt` | Latin-1 または UTF-8 のテキスト、Keyword、iTXt の言語タグと翻訳 Keyword、圧縮の有無 |
| `pHYs`, `gAMA`, `sRGB`, `cHRM`, `tIME` | ピクセル密度と参考 DPI、ガンマ、レンダリングインテント、色度、UTC 更新日時 |
| `iCCP`, `eXIf` | ICC プロファイルのヘッダー概要、Exif の TIFF バイト順と最初の IFD の概要 |
| その他 | 名称、サイズ、オフセット、CRC、Critical / Ancillary、Public / Private、Safe-to-copy。未知の Critical チャンクには警告を表示 |

### JPEG

JPEG ではマーカーの種類、データサイズ、オフセット、画像寸法、コメントを確認できます。JFIF のバージョンと Exif / XMP / ICC プロファイルの識別情報も表示します。マーカー構造は [ITU-T T.81](https://www.w3.org/Graphics/JPEG/itu-t81.pdf) に基づきます。

## ファイルに問題がある場合

ファイルの先頭から PNG または JPEG と判定できない場合は、開くときにエラーが表示されます。途中で切り詰められた画像やデータ長が不正な画像は、読み取れた項目と構造警告を確認できます。プレビューや個別項目の詳細を表示できない場合も、読み取れた構造は閲覧できます。

## 既知の制限

- 走査は画像ごとに 20,000 チャンクまたはマーカーで停止し、一覧は 200 件ずつ表示します。
- PNG のテキスト、ICC、Exif の詳細入力と圧縮ストリームの展開は、それぞれ 4 MiB が上限です。
- プレビューは静止 PNG と 8 ビットの JPEG（SOF0 / SOF1 / SOF2）が対象です。上限はファイル 8 MiB、1,200 万画素、各辺 16,384 ピクセルです。PNG の圧縮メタデータには合計展開サイズ 8 MiB の上限もあります。APNG や上限を超えた画像は、読み取れた構造を閲覧・比較できます。
- JSON の整形はネスト 120 段、出力 8 Mi UTF-16 コード単位までです。上限を超えた本文は元のテキストを表示します。
- ICC と Exif は概要表示です。構造検査は基本的な順序、終端、CRC と対応するメタデータを対象とし、画像データの表示可否は WebView のデコーダーが判定します。

## ライセンス

[MIT License](LICENSE)
