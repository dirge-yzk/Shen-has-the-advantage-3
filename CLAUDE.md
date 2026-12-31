# シェン有利3

友だちと遊ぶための2D対戦格闘ゲーム（非売品）。Riot Games の "Legal Jibber Jabber" のもとで作るファンゲーム。

- ゲームの決まりは `docs/design.md` にある。決まりが変わったら、まずそこを直す。
- ChatGPT もこのリポジトリにコミットする（絵とプレビュー）。作業の前に `git pull` する。
- 絵の作り方（画像生成のプロンプト）は `Shen-prompts.txt` にある。
- このパソコンには Node も Python もない。道具は Git Bash のシェルと Edge（画面なしの実行）で作る。
- 配る物は1枚のHTMLにまとめる。
- 組み立て：`bash tools/build.sh`（`src/` と `assets/` を `dist/shen3.html` の1枚にまとめる。`dist/` は Git に入れない）。
- 試験：Edge の画面なし実行で `dist/shen3.html?test` を開き、`--dump-dom` で `<title>` が `PASS` かを見る。結果の中身は `<pre id="out">` にある。
- `assets/` は ChatGPT が描き直すので、こちらでは書き換えない。
