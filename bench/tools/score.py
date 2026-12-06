#!/usr/bin/env python3
"""Score every web implementation against the native captures in bench/data.

For each of the 54 frames, crop the glass box plus a 24 pt margin (device px) from the native frame and from the
implementation's frame, run ffmpeg's ssim and psnr filters on the pair, and average over the frames.

usage: tools/score.py [impl ...]      default: ours v1 glisse oc0 aave   (needs ffmpeg; frames come from capture.mjs)
"""
import json, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

bench = Path(__file__).resolve().parent.parent
geo = json.loads((bench / "geometry.json").read_text())
impls = sys.argv[1:] or ["ours", "v1", "glisse", "oc0", "aave"]
sets = [("regular", "dark"), ("regular", "light"), ("clear", "dark")]
MARGIN = 24
W, H = (geo["GW"] + 2 * MARGIN) * 2, (geo["GH"] + 2 * MARGIN) * 2


def frame(args):
    impl, variant, scheme, i = args
    cx, cy = geo["positions"][i]
    x, y = (cx - geo["GW"] // 2 - MARGIN) * 2, (cy - geo["GH"] // 2 - MARGIN) * 2
    crop = f"crop={W}:{H}:{x}:{y},format=rgb24"
    ref = bench / "data" / f"native_{variant}_{scheme}" / f"f{i:02d}.png"
    got = bench / "data" / f"{impl}_{variant}_{scheme}" / f"f{i:02d}.png"
    out = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", str(ref), "-i", str(got), "-lavfi",
         f"[0]{crop},split[a1][a2];[1]{crop},split[b1][b2];[a1][b1]ssim;[a2][b2]psnr", "-f", "null", "-"],
        capture_output=True, text=True).stderr
    return float(re.search(r"SSIM.*All:([0-9.]+)", out).group(1)), float(re.search(r"PSNR.*average:([0-9.]+)", out).group(1))


with ThreadPoolExecutor(8) as pool:
    print(f"{'':8}" + "".join(f"{v + ' ' + s:>26}" for v, s in sets))
    for impl in impls:
        cells = []
        for v, s in sets:
            r = list(pool.map(frame, [(impl, v, s, i) for i in range(len(geo["positions"]))]))
            cells.append(f"{sum(a for a, _ in r) / len(r):.3f} / {sum(b for _, b in r) / len(r):5.1f} dB")
        print(f"{impl:8}" + "".join(f"{c:>26}" for c in cells))
