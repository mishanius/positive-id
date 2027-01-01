#!/bin/bash
# Builds the map, checks it, and only when everything is right puts the files in their places:
#   tools/world/out/    city.json, ground.bin      the full map for the tools at home, facts.json, the survey as this map was made from it, and tint.json, the
#                                                  real colour of the ground (cache/plan: how the drawing shows it without light, from the city's builder)
#   public/world/       centre.bin, ring.bin       what the page loads (and the two of the full map, as long as somebody still reads them there)
#   public/city/        houses and ground, baked from the map by tools/city/finish.ts
#   tools/world/release.sh [--no-build]            --no-build: the files are in tools/world/cache/new already
set -euo pipefail
cd "$(dirname "$0")"
new=cache/new
mkdir -p $new out
[ "${1:-}" = --no-build ] || .venv/bin/python build.py $new
.venv/bin/python check.py $new > $new/check.log || { grep -E "BAD|WRONG" $new/check.log; echo "NOT released: check.py"; exit 1; }
(cd ../.. && node --experimental-strip-types --no-warnings tools/world/compare.ts tools/world/$new) > $new/compare.log 2>&1 || { tail -12 $new/compare.log; echo "NOT released: compare.ts"; exit 1; }
tail -1 $new/check.log; grep -E "steps|agree|cells" $new/compare.log
.venv/bin/python -W ignore tint.py $new cache/plan > $new/tint.log || { tail -3 $new/tint.log; echo "NOT released: tint.py"; exit 1; }
# the houses and the ground baked from the new map, straight into public/city: the last step that can fail
(cd ../.. && node --experimental-strip-types --no-warnings tools/city/finish.ts tools/world/$new) > $new/finish.log 2>&1 || {
  tail -12 $new/finish.log; echo "NOT released: tools/city/finish.ts. Run it again with tools/world/out, public/city may be half new"; exit 1; }
put() { cp "$new/$1" "$2/.$1.part"; mv "$2/.$1.part" "$2/$1"; }
for f in city.json ground.bin facts.json tint.json; do put $f out; done
for f in centre.bin ring.bin city.json ground.bin; do put $f ../../public/world; done
for f in centre.bin ring.bin city.json ground.bin; do echo "$f $(wc -c < $new/$f | tr -d ' ') bytes, packed $(gzip -6 -c $new/$f | wc -c | tr -d ' ')"; done
echo "released: map $(grep -o '"stamp":"[0-9a-f]*"' $new/city.json)"
