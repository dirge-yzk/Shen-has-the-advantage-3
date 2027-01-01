#!/usr/bin/env bash
# 開発用のファイルを1枚のHTMLにまとめる。使い方: bash tools/build.sh [出力先]
# 絵の部分（base64）は時間がかかるので、dist/.assets.js に取っておき、絵が変わった時だけ作り直す
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:-dist/shen3.html}
mkdir -p "$(dirname "$out")" dist
tmp=$out.tmp
cache=dist/.assets.js
shopt -s nullglob
files=(assets/shen/*.png assets/olaf/*.png assets/thresh/*.png assets/stage/*.png assets/fx/*.png assets/*/*.json Shen-sprites.png tools/build.sh)
stale=0
[ -f "$cache" ] || stale=1
if [ $stale = 0 ]; then for f in "${files[@]}"; do [ "$f" -nt "$cache" ] && { stale=1; break; }; done; fi
if [ $stale = 1 ]; then
  {
    echo 'const ASSETS={img:{},meta:{}};'
    # 絵（PNG）とメモ（JSON）
    for f in assets/shen/*.png assets/olaf/*.png assets/thresh/*.png assets/stage/*.png assets/fx/*.png; do
      case $f in *-check.png) continue;; esac
      k=${f#assets/}; k=${k%.png}
      printf 'ASSETS.img["%s"]="data:image/png;base64,' "$k"; base64 -w0 "$f"; echo '";'
      j=${f%.png}.json
      if [ -f "$j" ]; then printf 'ASSETS.meta["%s"]=' "$k"; tr -d '\r\n' < "$j"; echo ';'; fi
    done
    printf 'ASSETS.img["shen/sheet"]="data:image/png;base64,'; base64 -w0 Shen-sprites.png; echo '";'
  } > "$cache.tmp"
  mv "$cache.tmp" "$cache"
fi
{
  sed -n '1,/<!--SCRIPT-->/p' src/page.html | sed '$d'
  echo '<script>'
  cat "$cache"
  for f in src/data.js src/sim.js src/cpu.js src/search.js src/render.js src/test.js src/main.js; do
    [ -f "$f" ] || continue
    echo "// ---- $f"; cat "$f"; echo
  done
  echo '</script>'
  sed -n '/<!--SCRIPT-->/,$p' src/page.html | sed '1d'
} > "$tmp"
mv "$tmp" "$out"
echo "built $out ($(wc -c < "$out") bytes)"
