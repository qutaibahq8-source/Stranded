#!/usr/bin/env bash
# Fetch CC0 source models (Poly Haven, mirrored on GitHub by zuujis-cc0) for the
# cc0 asset pipeline. Downloads each asset's 1k glTF + bin(s) + 1k textures into
#   assets_src/cc0/<asset>/   (gitignored)
# Usage:
#   tools/cc0_fetch.sh                 # fetch every asset in the list below
#   tools/cc0_fetch.sh boulder_01 ...  # fetch only these (must be in the list)
# Then run: /tmp/claude-0/bpyvenv/bin/python blender/cc0_optimize.py
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/assets_src/cc0"
RAW="https://raw.githubusercontent.com/zuujis-cc0"
mkdir -p "$SRC/_manifests"

# repo  asset
read -r -d '' LIST <<'EOF' || true
polyhaven-models-nature boulder_01
polyhaven-models-nature coast_rocks_05
polyhaven-models-nature coastal_cliff_01
polyhaven-models-nature coastal_cliff_02
polyhaven-models-nature-3 namaqualand_boulder_02
polyhaven-models-nature-3 namaqualand_boulder_03
polyhaven-models-nature-3 namaqualand_boulder_04
polyhaven-models-nature-3 namaqualand_boulder_06
polyhaven-models-nature-3 namaqualand_cliff_01
polyhaven-models-nature-3 namaqualand_cliff_02
polyhaven-models-nature-3 namaqualand_rocks_01
polyhaven-models-nature-5 rock_moss_set_01
polyhaven-models-nature-5 rock_moss_set_02
polyhaven-models-nature-5 rock_07
polyhaven-models-nature-5 rock_09
polyhaven-models-nature-5 rock_face_01
polyhaven-models-nature-5 rock_face_02
polyhaven-models-nature-3 mountainside
polyhaven-models-nature fern_02
polyhaven-models-nature-2 grass_medium_01
polyhaven-models-nature anthurium_botany_01
polyhaven-models-nature calathea_orbifolia_01
polyhaven-models-nature-3 pachira_aquatica_01
polyhaven-models-nature-5 shrub_01
polyhaven-models-nature-5 shrub_02
polyhaven-models-nature-5 shrub_03
polyhaven-models-nature-5 shrub_04
polyhaven-models-nature-5 weed_plant_02
polyhaven-models-nature-3 nettle_plant
polyhaven-models-nature-3 periwinkle_plant
polyhaven-models-nature dead_tree_trunk
polyhaven-models-nature dead_tree_trunk_02
polyhaven-models-nature-5 tree_stump_01
polyhaven-models-nature-5 tree_stump_02
polyhaven-models-nature bark_debris_01
polyhaven-models-nature dry_branches_medium_01
polyhaven-models-nature-5 root_cluster_01
polyhaven-models-containers-and-storage Barrel_01
polyhaven-models-containers-and-storage Barrel_02
polyhaven-models-containers-and-storage barrel_03
polyhaven-models-containers-and-storage wooden_crate_01
polyhaven-models-containers-and-storage wooden_crate_02
polyhaven-models-containers-and-storage old_military_crate
polyhaven-models-containers-and-storage wooden_military_crate
polyhaven-models-containers-and-storage ammo_box
polyhaven-models-containers-and-storage metal_jerrycan
polyhaven-models-containers-and-storage metal_jerrycan_green
polyhaven-models-containers-and-storage plastic_jerrycan
polyhaven-models-containers-and-storage propane_tank
polyhaven-models-industrial-and-infrastructure portable_generator
polyhaven-models-tools-and-equipment metal_toolbox
polyhaven-models-vehicles-and-transport lifebuoy
polyhaven-models-vehicles-and-transport ocean_buoy
polyhaven-models-vehicles-and-transport old_tyre
polyhaven-models-architecture stone_fire_pit
polyhaven-models-architecture modular_wooden_pier
polyhaven-models-containers-and-storage trashbag
polyhaven-models-containers-and-storage cardboard_box_01
polyhaven-models-containers-and-storage can_rusted
polyhaven-models-containers-and-storage oil_tin
polyhaven-models-containers-and-storage wooden_bucket_01
polyhaven-models-containers-and-storage cement_bag
polyhaven-models-tools-and-equipment rusted_spade_01
polyhaven-models-tools-and-equipment crowbar_01
polyhaven-models-tools-and-equipment pipe_wrench
EOF

want=" $* "
jobs_file="$(mktemp)"
trap 'rm -f "$jobs_file"' EXIT

while read -r repo asset; do
  [ -z "$repo" ] && continue
  if [ $# -gt 0 ] && [[ "$want" != *" $asset "* ]]; then continue; fi
  man="$SRC/_manifests/$repo.tsv"
  if [ ! -s "$man" ]; then
    curl -sfL "$RAW/$repo/HEAD/MANIFEST.tsv" -o "$man.tmp" && mv "$man.tmp" "$man"
  fi
  printf '%s\n' "$repo/HEAD/previews/$asset.webp	$SRC/$asset/preview.webp	0" >> "$jobs_file"
  # path<TAB>bytes  ->  url<TAB>dest<TAB>bytes
  awk -F'\t' -v a="$asset" -v r="$repo" -v d="$SRC/$asset" \
    'index($1, a "/1k/")==1 { rel=substr($1, length(a)+5); print r "/HEAD/" $1 "\t" d "/" rel "\t" $2 }' "$man" >> "$jobs_file"
  grep -q "	$SRC/$asset/" "$jobs_file" || echo "WARN: $asset not found in $repo manifest" >&2
done <<< "$LIST"

fetch_one() {
  url="$1"; dest="$2"; size="$3"
  if [ -s "$dest" ] && { [ "$size" = 0 ] || [ "$(stat -c %s "$dest")" = "$size" ]; }; then return 0; fi
  mkdir -p "$(dirname "$dest")"
  for i in 1 2 3; do
    curl -sfL "https://raw.githubusercontent.com/zuujis-cc0/$url" -o "$dest.part" && mv "$dest.part" "$dest" && return 0
    sleep 2
  done
  echo "FAIL $url" >&2; return 1
}
export -f fetch_one

n=$(wc -l < "$jobs_file")
echo "fetching $n files into $SRC"
tr '\t' '\n' < "$jobs_file" | xargs -d '\n' -n 3 -P 6 bash -c 'fetch_one "$0" "$1" "$2"'
du -sh "$SRC"
