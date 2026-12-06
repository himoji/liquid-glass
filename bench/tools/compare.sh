#!/usr/bin/env bash
# Score out/<impl>_<variant>_<scheme> against ref/cap_<variant>_<scheme> with ffmpeg's ssim + psnr filters, over the
# glass region of each frame (capsule box + 24 pt margin, device px), and write a native|impl comparison video.
# usage: tools/compare.sh <impl> <variant> <scheme>   -> prints "SSIM PSNR" averaged over the 12 frames
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$here/../.."
impl=$1 variant=$2 scheme=$3
ref="$root/ref/${REF:-cap}_${variant}_${scheme}" # REF=photo scores against the photo captures
got="$root/out/${impl}_${variant}_${scheme}"
work="$root/out/metrics/${impl}_${variant}_${scheme}"
mkdir -p "$work"
: >"$work/frames.txt"
ssum=0 psum=0
for i in $(seq 0 11); do
  f=$(printf 'f%02d.png' "$i")
  # glass box in device px: centre from GlassRef positions, 360x160 pt + 24 pt margin each side
  read -r x y < <(awk -v i="$i" 'BEGIN{t=i/12*2*3.141592653589793; printf "%d %d\n", (640+380*cos(t)-180-24)*2, (400+220*sin(t)-80-24)*2}')
  crop="crop=816:416:$x:$y"
  line=$(ffmpeg -hide_banner -nostats -i "$ref/$f" -i "$got/$f" -lavfi "[0]$crop,format=rgb24[a];[1]$crop,format=rgb24[b];[a][b]ssim;[0]$crop,format=rgb24[c];[1]$crop,format=rgb24[d];[c][d]psnr" -f null - 2>&1 | grep -E 'SSIM|PSNR' | tr '\n' ' ')
  s=$(sed -E 's/.*All:([0-9.]+).*/\1/' <<<"$line")
  p=$(sed -E 's/.*average:([0-9.inf]+).*/\1/' <<<"$line")
  echo "$f ssim=$s psnr=$p" >>"$work/frames.txt"
  ssum=$(awk -v a="$ssum" -v b="$s" 'BEGIN{print a+b}')
  psum=$(awk -v a="$psum" -v b="$p" 'BEGIN{print a+b}')
done
awk -v s="$ssum" -v p="$psum" 'BEGIN{printf "%.4f %.2f\n", s/12, p/12}'
