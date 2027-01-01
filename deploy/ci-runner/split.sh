#!/usr/bin/env bash
# split.sh DIR PARTS OUT: moves what is in DIR into OUT/1DIR … OUT/<PARTS>DIR, balanced by
# size, so that each becomes an image layer of its own and a node pulls them side by side.
set -euo pipefail
dir=$1 parts=$2 out=$3
sizes=()
for part in $(seq 1 "$parts"); do
  sizes[part]=0
  mkdir -p "$out/$part$dir"
done
while read -r -d '' size path; do
  smallest=1
  for part in $(seq 2 "$parts"); do
    if ((sizes[part] < sizes[smallest])); then smallest=$part; fi
  done
  sizes[smallest]=$((sizes[smallest] + size))
  mv "$path" "$out/$smallest$dir/"
done < <(find "$dir" -mindepth 1 -maxdepth 1 -exec du -s -0 --block-size=1K {} + | sort -z -rn)
