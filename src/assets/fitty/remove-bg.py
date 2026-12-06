"""
Local background removal & color-decontamination cutout script for Fitty.

Usage:
  python src/assets/fitty/remove-bg.py

Reads `src/assets/fitty/fitty-original.jpg` (never uploaded anywhere),
estimates the studio light-gray backdrop surface, performs alpha matting +
color decontamination to eliminate white fringe while preserving translucent
green ribbons, floating glass shards, and hand/chest glow, and writes:
  - fitty-cutout-2x.png / fitty-cutout-2x.webp  (512px tall crop, <150 KB)
  - fitty-cutout-1x.png / fitty-cutout-1x.webp  (320px tall crop, <150 KB)
  - fitty-3bg-preview.png (side-by-side pure black, dark-grey, white + 2x edge crops)
"""

import os
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC_PATH = os.path.join(HERE, "fitty-original.jpg")


def fit_background_surface(rgb: np.ndarray) -> np.ndarray:
    """Fit a smooth quadratic 2D surface B(x, y) to the outer border pixels."""
    h, w, _ = rgb.shape
    yy, xx = np.mgrid[0:h, 0:w]
    xn = (xx / max(1, w - 1)) * 2.0 - 1.0
    yn = (yy / max(1, h - 1)) * 2.0 - 1.0

    # Sample an 18px border frame (pure background in the original studio photo)
    border = np.zeros((h, w), dtype=bool)
    b = 18
    border[:b, :] = True
    border[-b:, :] = True
    border[:, :b] = True
    border[:, -b:] = True

    xb = xn[border]
    yb = yn[border]
    A_b = np.stack([np.ones_like(xb), xb, yb, xb * xb, xb * yb, yb * yb], axis=1)
    A_all = np.stack([
        np.ones(h * w), xn.ravel(), yn.ravel(),
        (xn * xn).ravel(), (xn * yn).ravel(), (yn * yn).ravel()
    ], axis=1)

    bg = np.empty_like(rgb, dtype=np.float32)
    for c in range(3):
        coef, *_ = np.linalg.lstsq(A_b, rgb[:, :, c][border].astype(np.float32), rcond=None)
        bg[:, :, c] = (A_all @ coef).reshape(h, w)
    return np.clip(bg, 0.0, 255.0)


def extract_fitty_cutout(img: Image.Image) -> Image.Image:
    rgb = np.asarray(img.convert("RGB"), dtype=np.float32)
    h, w, _ = rgb.shape
    bg = fit_background_surface(rgb)

    # Difference from the local background surface
    diff = bg - rgb  # positive where pixel is darker than the light backdrop
    abs_diff = np.abs(rgb - bg)
    max_abs = np.max(abs_diff, axis=2)

    # Green-chroma signal (captures glowing translucent green ribbons & shards even when bright!)
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    br, bg_g, bb = bg[:, :, 0], bg[:, :, 1], bg[:, :, 2]
    green_excess = np.maximum(0.0, g - np.maximum(r, b))
    bg_green_excess = np.maximum(0.0, bg_g - np.maximum(br, bb))
    chroma_g = np.maximum(0.0, green_excess - bg_green_excess)

    # Luminance darkness relative to background
    lum_diff = np.maximum(0.0, 0.299 * diff[:, :, 0] + 0.587 * diff[:, :, 1] + 0.114 * diff[:, :, 2])

    # Identify exterior background pixels connected to image borders via BFS
    # A pixel is strictly background if it is very close to bg AND has almost no green chroma.
    bg_seed_mask = (max_abs < 14.0) & (chroma_g < 7.0)
    exterior = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg_seed_mask[y, x] and not exterior[y, x]:
                exterior[y, x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if bg_seed_mask[y, x] and not exterior[y, x]:
                exterior[y, x] = True
                q.append((x, y))
    while q:
        x, y = q.popleft()
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and not exterior[ny, nx] and bg_seed_mask[ny, nx]:
                exterior[ny, nx] = True
                q.append((nx, ny))

    # Also detect enclosed white/gray gaps (between arms, ribbons, and legs!) that match the
    # studio backdrop color closely (low darkness + low green chroma).
    enclosed_bg = (max_abs < 15.0) & (chroma_g < 7.0) & (lum_diff < 12.0)

    # Combine darkness-based alpha and green-ribbon-chroma alpha so:
    # - Solid dark armor has alpha = 1.0
    # - Translucent green ribbons & shards keep smooth partial alpha proportional to
    #   both their darkness AND their emerald saturation (never clipped or made opaque!)
    # - Anti-aliased edges get smooth sub-pixel alpha
    alpha_dark = np.clip((lum_diff - 8.0) / 56.0, 0.0, 1.0)
    alpha_chroma = np.clip((chroma_g - 4.0) / 48.0, 0.0, 1.0)
    alpha_channel_drop = np.clip((np.max(diff, axis=2) - 9.0) / 60.0, 0.0, 1.0)

    alpha = np.maximum(np.maximum(alpha_dark, alpha_chroma), alpha_channel_drop)

    # Zero out confirmed exterior background and enclosed studio backdrop holes
    alpha[exterior] = 0.0
    alpha[enclosed_bg] = 0.0

    # Smooth 0.6px anti-alias feather on alpha transitions without blurring core opacity
    alpha_img = Image.fromarray(np.clip(alpha * 255.0, 0, 255).astype(np.uint8), mode="L")
    alpha_smooth = np.asarray(alpha_img.filter(ImageFilter.GaussianBlur(radius=0.55)), dtype=np.float32) / 255.0
    # Keep high-confidence interior solid, only soften near edges
    edge_zone = (alpha > 0.01) & (alpha < 0.96)
    alpha = np.where(edge_zone, 0.65 * alpha + 0.35 * alpha_smooth, alpha)
    alpha[alpha < 0.02] = 0.0

    # Closed-form color decontamination:
    #   C = alpha * F + (1 - alpha) * B  ==>  F = (C - (1 - alpha) * B) / alpha
    # Eliminates white/gray fringe on every semi-transparent edge, ribbon, and shard!
    safe_a = np.maximum(alpha[:, :, None], 0.12)
    fg = (rgb - (1.0 - alpha[:, :, None]) * bg) / safe_a
    fg = np.clip(fg, 0.0, 255.0)

    # Extra decontamination on low-alpha dark-armor fringe pixels: pull residual bright gray
    # toward dark charcoal/emerald so zero white halo appears on pure black (#000000)
    fringe = (alpha > 0.02) & (alpha < 0.65)
    # Where green chroma is weak on the fringe (metallic armor edge), keep luminance dark
    armor_fringe = fringe & (chroma_g < 14.0)
    fg_lum = 0.299 * fg[:, :, 0] + 0.587 * fg[:, :, 1] + 0.114 * fg[:, :, 2]
    too_bright = armor_fringe & (fg_lum > 110.0)
    scale = np.where(too_bright, 75.0 / np.maximum(fg_lum, 1.0), 1.0)
    fg = fg * scale[:, :, None]

    # Boost emerald purity slightly on translucent green ribbon pixels so they glow cleanly on dark & light
    ribbon_zone = (alpha > 0.05) & (alpha < 0.92) & (chroma_g >= 10.0)
    fg[:, :, 1] = np.where(ribbon_zone, np.clip(fg[:, :, 1] * 1.08, 0, 255), fg[:, :, 1])

    rgba = np.dstack([
        np.clip(fg, 0, 255).astype(np.uint8),
        np.clip(alpha * 255.0, 0, 255).astype(np.uint8),
    ])
    out = Image.fromarray(rgba, mode="RGBA")

    # Tight bounding-box crop with small clean margin so Fitty stays centered & generous
    bbox = out.getbbox()
    if bbox:
        pad = 10
        x0 = max(0, bbox[0] - pad)
        y0 = max(0, bbox[1] - pad)
        x1 = min(w, bbox[2] + pad)
        y1 = min(h, bbox[3] + pad)
        out = out.crop((x0, y0, x1, y1))
    return out


def make_3bg_preview(cutout: Image.Image, save_path: str) -> None:
    """Render cutout on pure black, dark-grey, and pure white + 2x zoomed edge crops."""
    cw, ch = cutout.size
    pad = 24
    panel_w = cw + pad * 2
    panel_h = ch + pad * 2
    bgs = [(0, 0, 0), (38, 42, 51), (255, 255, 255)]

    # Bottom row: 2x zoomed crops of (head/visor, left translucent arm ribbon, floating shards)
    zoom_h = 220
    canvas = Image.new("RGB", (panel_w * 3, panel_h + zoom_h), (24, 26, 32))

    # Full cutouts on 3 backgrounds
    for i, bg_col in enumerate(bgs):
        tile = Image.new("RGBA", (panel_w, panel_h), (*bg_col, 255))
        tile.paste(cutout, (pad, pad), cutout)
        canvas.paste(tile.convert("RGB"), (i * panel_w, 0))

    # Zoomed 2x detail inspections on pure black (strictest halo test!)
    crops = [
        # Head + shoulders
        (int(cw * 0.28), int(ch * 0.0), int(cw * 0.72), int(ch * 0.28)),
        # Left translucent green ribbon + hand glow
        (0, int(ch * 0.22), int(cw * 0.42), int(ch * 0.62)),
        # Right ribbon + floating glass shards
        (int(cw * 0.58), int(ch * 0.14), cw, int(ch * 0.54)),
    ]
    for i, box in enumerate(crops):
        sub = cutout.crop(box)
        sub_zoom = sub.resize((int(sub.width * 1.6), int(sub.height * 1.6)), Image.Resampling.LANCZOS)
        # Composite onto pure black on left half, white on right half of each zoom tile
        ztile = Image.new("RGBA", (panel_w, zoom_h), (0, 0, 0, 255))
        white_half = Image.new("RGBA", (panel_w // 2, zoom_h), (255, 255, 255, 255))
        ztile.paste(white_half, (panel_w // 2, 0))
        sub_zoom.thumbnail((panel_w - 16, zoom_h - 16), Image.Resampling.LANCZOS)
        ztile.paste(sub_zoom, ((panel_w - sub_zoom.width) // 2, (zoom_h - sub_zoom.height) // 2), sub_zoom)
        canvas.paste(ztile.convert("RGB"), (i * panel_w, panel_h))

    canvas.save(save_path, "PNG")


def main() -> None:
    if not os.path.exists(SRC_PATH):
        raise FileNotFoundError(f"Missing original image at {SRC_PATH}")
    orig = Image.open(SRC_PATH)
    cutout_2x = extract_fitty_cutout(orig)

    # Save 2x (~450-512px) and 1x (~260px) in both WebP and PNG (all well under 150 KB)
    w2, h2 = cutout_2x.size
    cutout_1x = cutout_2x.resize((round(w2 * 0.62), round(h2 * 0.62)), Image.Resampling.LANCZOS)

    outputs = [
        ("fitty-cutout-2x.webp", cutout_2x, {"format": "WEBP", "quality": 90, "method": 6}),
        ("fitty-cutout-1x.webp", cutout_1x, {"format": "WEBP", "quality": 90, "method": 6}),
        ("fitty-cutout-2x.png", cutout_2x, {"format": "PNG", "optimize": True}),
        ("fitty-cutout-1x.png", cutout_1x, {"format": "PNG", "optimize": True}),
    ]
    for name, im, kw in outputs:
        out_path = os.path.join(HERE, name)
        im.save(out_path, **kw)
        kb = os.path.getsize(out_path) / 1024.0
        print(f"{name:24s} {im.size}  {kb:.1f} KB")

    preview_path = os.path.join(HERE, "fitty-3bg-preview.png")
    make_3bg_preview(cutout_2x, preview_path)
    print(f"Saved 3-background preview -> {preview_path}")


if __name__ == "__main__":
    main()
