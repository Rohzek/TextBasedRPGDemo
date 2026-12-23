#!/usr/bin/env python3
"""Generate the RPG install icons (web/icons/*.png).

Night City terminal mark: a cyan ">_" prompt and magenta "RPG"
on near-black, matching rpg.css. Re-run after tweaking; the PNGs
are committed so the build itself needs no Python/Pillow.

    python3 tools/make-icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "icons"
BG = (5, 7, 15)
PANEL = (10, 14, 29)
EDGE = (0, 229, 255)
CYAN = (0, 229, 255)
MAGENTA = (255, 46, 166)
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"


def draw(size: int, maskable: bool = False) -> Image.Image:
    # Supersample for clean edges, then downscale.
    scale = 4
    s = size * scale
    img = Image.new("RGB", (s, s), BG)
    d = ImageDraw.Draw(img)
    # Maskable icons get cropped to a circle/squircle: keep the
    # mark inside the centre 80% safe zone, background full-bleed.
    inset = int(s * (0.16 if maskable else 0.07))
    radius = int(s * 0.16)
    d.rounded_rectangle(
        [inset, inset, s - inset, s - inset],
        radius=radius, fill=PANEL, outline=EDGE, width=max(2, s // 90),
    )
    prompt_font = ImageFont.truetype(FONT, int(s * 0.30))
    name_font = ImageFont.truetype(FONT, int(s * 0.21))
    d.text((s / 2, s * 0.40), ">_", font=prompt_font, fill=CYAN, anchor="mm")
    d.text((s / 2, s * 0.70), "RPG", font=name_font, fill=MAGENTA, anchor="mm")
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(exist_ok=True)
    draw(192).save(OUT / "icon-192.png")
    draw(512).save(OUT / "icon-512.png")
    draw(512, maskable=True).save(OUT / "icon-maskable-512.png")
    draw(180).save(OUT / "apple-touch-icon.png")
    print("icons written to", OUT)


if __name__ == "__main__":
    main()
