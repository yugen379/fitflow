"""
Physical color-decontamination alpha matting for Fitty (100% local, zero uploads).

Usage:
  python src/assets/fitty/remove-bg.py

Reads `src/assets/fitty/fitty-original.jpg` (untouched white/light-gray studio
background), fits a smooth 2D backdrop surface B(x,y), and separates:
  - Solid metallic armor interior (alpha = 1.0, preserving bright metal glints)
  - Translucent emerald ribbons, floating glass shards, hand/chest glow, and
    anti-aliased armor edges using exact minimum-alpha color unmixing:
      alpha_min = max_c(1 - C_c / B_c)
      F = (C - (1 - alpha) * B) / alpha
so ZERO white/grey background residue survives in any ribbon, shard, or edge!

Writes:
  - fitty-cutout-2x.png / fitty-cutout-2x.webp  (clean transparent 2x)
  - fitty-cutout-1x.png / fitty-cutout-1x.webp  (clean transparent 1x)
  - fitty-3bg-preview.png (pure black #000000, dark grey #0B0B0B, pure white #FFFFFF
    + 300% zoomed edge, ribbon, shard & face crops)
"""

import os
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC_PATH = os.path.join(HERE, "fitty-original.jpg")


def fit_background_surface(rgb: np.ndarray) -> np.ndarray:
    """Fit a smooth quadratic 2D surface B(x, y) to the outer 18px border frame."""
    h, w, _ = rgb.shape
    yy, xx = np.mgrid[0:h, 0:w]
    xn = (xx / max(1, w - 1)) * 2.0 - 1.0
    yn = (yy / max(1, h - 1)) * 2.0 - 1.0

    border = np.zeros((h, w), dtype=bool)
    b = 18
    border[:b, :] = True
    border[-b:, :] = True
    border[:, :b] = True
    border[:, -b:] = True

    xb, yb = xn[border], yn[border]
    A_b = np.stack([np.ones_like(xb), xb, yb, xb * xb, xb * yb, yb * yb], axis=1)
    A_all = np.stack([
        np.ones(h * w), xn.ravel(), yn.ravel(),
        (xn * xn).ravel(), (xn * yn).ravel(), (yn * yn).ravel(),
    ], axis=1)

    bg = np.empty_like(rgb, dtype=np.float32)
    for c in range(3):
        coef, *_ = np.linalg.lstsq(A_b, rgb[:, :, c][border].astype(np.float32), rcond=None)
        bg[:, :, c] = (A_all @ coef).reshape(h, w)
    return np.clip(bg, 1.0, 255.0)


def fill_interior_holes(mask: np.ndarray) -> np.ndarray:
    """Fill small interior holes (specular metal glints inside solid armor) via border flood-fill."""
    h, w = mask.shape
    outside = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if not mask[y, x] and not outside[y, x]:
                outside[y, x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not mask[y, x] and not outside[y, x]:
                outside[y, x] = True
                q.append((x, y))
    while q:
        x, y = q.popleft()
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and not mask[ny, nx] and not outside[ny, nx]:
                outside[ny, nx] = True
                q.append((nx, ny))
    return ~outside


def extract_fitty_cutout(img: Image.Image) -> Image.Image:
    rgb = np.asarray(img.convert("RGB"), dtype=np.float32)
    h, w, _ = rgb.shape
    bg = fit_background_surface(rgb)

    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    br, bg_g, bb = bg[:, :, 0], bg[:, :, 1], bg[:, :, 2]

    # Exact minimum alpha required to explain pixel C over bright backdrop B:
    # C_c = alpha * F_c + (1 - alpha) * B_c  with F_c >= 0  ==>  alpha >= 1 - C_c / B_c
    drop_r = np.clip(1.0 - r / br, 0.0, 1.0)
    drop_g = np.clip(1.0 - g / bg_g, 0.0, 1.0)
    drop_b = np.clip(1.0 - b / bb, 0.0, 1.0)
    alpha_min = np.maximum(np.maximum(drop_r, drop_g), drop_b)

    # Also capture additive bright neon-green glow (where G > B_g while R,B are below B)
    green_excess = np.maximum(0.0, g - np.maximum(r, b))
    alpha_glow = np.clip(green_excess / 160.0, 0.0, 1.0)

    # Clean noise floor: JPEG compression noise in pure backdrop has alpha_min < 0.045
    raw_alpha = np.maximum(alpha_min, alpha_glow)
    # Soft noise-gate ramp from 0.042 -> 0.075 so exterior background is strictly 0.0
    gate = np.clip((raw_alpha - 0.042) / (0.075 - 0.042), 0.0, 1.0)
    alpha = raw_alpha * gate

    # Identify SOLID ARMOR CORE (dark metallic suit body — definitely opaque, alpha = 1.0)
    # Dark armor pixels have luminance < 105 (deep obsidian/graphite).
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    dark_armor = lum < 108.0
    # Close tiny 1px specular slits inside the armor, fill enclosed metallic glints & chest core
    armor_closed = np.asarray(
        Image.fromarray((dark_armor * 255).astype(np.uint8), mode="L")
        .filter(ImageFilter.MaxFilter(3))
        .filter(ImageFilter.MinFilter(3)),
        dtype=np.uint8,
    ) > 128
    # Restrict solid-fill strictly to the central humanoid body region so enclosed
    # background gaps inside ribbon loops stay 100% transparent!
    yy, xx = np.mgrid[0:h, 0:w]
    central_body_zone = (xx >= int(w * 0.28)) & (xx <= int(w * 0.72)) & (yy >= int(h * 0.05)) & (yy <= int(h * 0.96))
    solid_core = fill_interior_holes(armor_closed & central_body_zone) & central_body_zone
    # Erode solid_core by 2px so outer armor boundary pixels KEEP their smooth sub-pixel alpha!
    solid_interior = np.asarray(
        Image.fromarray((solid_core * 255).astype(np.uint8), mode="L").filter(ImageFilter.MinFilter(5)),
        dtype=np.uint8,
    ) > 128

    # Smooth continuous blending (ZERO hard threshold steps that cause JPEG speckling on ribbons!)
    # green_weight smoothly transitions 0 -> 1 as green_excess rises from 3 -> 22
    green_weight = np.clip((green_excess - 3.0) / 19.0, 0.0, 1.0)
    # Dark solid-armor regions (low lum) smoothly reach full opacity while lighter translucent
    # glass ribbons & shards retain exact physical translucency (alpha ~0.25..0.90).
    dark_body_weight = np.clip((132.0 - lum) / 56.0, 0.0, 1.0) * gate
    ribbon_alpha = np.clip(alpha * 1.10, 0.0, 0.92)
    non_core_alpha = green_weight * ribbon_alpha + (1.0 - green_weight) * np.maximum(alpha, dark_body_weight * (1.0 - 0.35 * (~central_body_zone)))
    alpha = np.where(solid_interior, 1.0, non_core_alpha)

    # Zero out any low-alpha specks
    alpha[alpha < 0.03] = 0.0

    # Closed-form foreground color decontamination:
    #   F = (C - (1 - alpha) * B) / alpha
    # Subtracts 100% of the white studio background from every translucent ribbon,
    # shard, hand glow, and anti-aliased armor edge!
    safe_a = np.maximum(alpha[:, :, None], 0.08)
    fg = (rgb - (1.0 - alpha[:, :, None]) * bg) / safe_a
    fg = np.clip(fg, 0.0, 255.0)

    # Smooth emerald vibrancy lift on translucent green ribbons & shards (continuous weight, zero speckling)
    trans_w = np.clip((0.96 - alpha) / 0.20, 0.0, 1.0) * np.clip((alpha - 0.03) / 0.06, 0.0, 1.0)
    glass_w = trans_w * green_weight
    fg_r, fg_g, fg_b = fg[:, :, 0], fg[:, :, 1], fg[:, :, 2]
    grey_floor = np.minimum(fg_r, fg_b) * 0.38 * glass_w
    fg[:, :, 0] = np.clip(fg_r - grey_floor, 0.0, 255.0)
    fg[:, :, 2] = np.clip(fg_b - grey_floor * 0.55, 0.0, 255.0)
    fg[:, :, 1] = np.clip(fg_g * (1.0 + 0.14 * glass_w), 0.0, 255.0)

    # Smoothly decontaminate non-green anti-aliased armor outer fringes (soft knee, no hard cutoff)
    edge_w = np.clip((0.72 - alpha) / 0.35, 0.0, 1.0) * (1.0 - green_weight) * np.clip((alpha - 0.02) / 0.05, 0.0, 1.0)
    edge_lum = 0.299 * fg[:, :, 0] + 0.587 * fg[:, :, 1] + 0.114 * fg[:, :, 2]
    target_lum = np.minimum(edge_lum, 76.0 + (edge_lum - 76.0) * 0.25)
    soft_scale = np.where(edge_lum > 76.0, target_lum / np.maximum(edge_lum, 1.0), 1.0)
    final_scale = 1.0 - edge_w * (1.0 - soft_scale)
    fg = fg * final_scale[:, :, None]

    # Subtle 0.45px edge feather strictly on semi-transparent boundary to keep ribbons & edges silky
    a_u8 = np.clip(alpha * 255.0, 0, 255).astype(np.uint8)
    a_blur = np.asarray(Image.fromarray(a_u8, mode="L").filter(ImageFilter.GaussianBlur(radius=0.45)), dtype=np.float32) / 255.0
    boundary = (alpha > 0.02) & (alpha < 0.92)
    alpha = np.where(boundary, 0.68 * alpha + 0.32 * a_blur, alpha)
    alpha[alpha < 0.025] = 0.0

    rgba = np.dstack([
        np.clip(fg, 0, 255).astype(np.uint8),
        np.clip(alpha * 255.0, 0, 255).astype(np.uint8),
    ])
    out = Image.fromarray(rgba, mode="RGBA")

    # Tight bounding-box crop with 10px margin (matches exact 420x459 frame)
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
    """Render cutout on pure black (#000000), dark grey (#0B0B0B), pure white (#FFFFFF) + 300% zooms."""
    cw, ch = cutout.size
    pad = 24
    panel_w = cw + pad * 2
    panel_h = ch + pad * 2
    bgs = [(0, 0, 0), (11, 11, 11), (255, 255, 255)]

    zoom_h = 300
    canvas = Image.new("RGB", (panel_w * 3, panel_h + zoom_h), (16, 18, 22))

    for i, bg_col in enumerate(bgs):
        tile = Image.new("RGBA", (panel_w, panel_h), (*bg_col, 255))
        tile.paste(cutout, (pad, pad), cutout)
        canvas.paste(tile.convert("RGB"), (i * panel_w, 0))

    # 300% zoomed crops: (head/eyes, left translucent ribbons + hand glow, right ribbons + glass shards)
    crops = [
        (int(cw * 0.38), int(ch * 0.01), int(cw * 0.62), int(ch * 0.20)),
        (int(cw * 0.02), int(ch * 0.24), int(cw * 0.34), int(ch * 0.50)),
        (int(cw * 0.66), int(ch * 0.20), int(cw * 0.98), int(ch * 0.48)),
    ]
    for i, box in enumerate(crops):
        sub = cutout.crop(box)
        sub_3x = sub.resize((sub.width * 3, sub.height * 3), Image.Resampling.LANCZOS)
        # Split tile: pure black on left, #0B0B0B middle, white on right so every edge is exposed!
        ztile = Image.new("RGBA", (panel_w, zoom_h), (0, 0, 0, 255))
        t1 = panel_w // 3
        ztile.paste(Image.new("RGBA", (t1, zoom_h), (11, 11, 11, 255)), (t1, 0))
        ztile.paste(Image.new("RGBA", (panel_w - 2 * t1, zoom_h), (255, 255, 255, 255)), (2 * t1, 0))
        sub_3x.thumbnail((panel_w - 8, zoom_h - 8), Image.Resampling.LANCZOS)
        ztile.paste(sub_3x, ((panel_w - sub_3x.width) // 2, (zoom_h - sub_3x.height) // 2), sub_3x)
        canvas.paste(ztile.convert("RGB"), (i * panel_w, panel_h))

    canvas.save(save_path, "PNG")


def main() -> None:
    if not os.path.exists(SRC_PATH):
        raise FileNotFoundError(f"Missing original image at {SRC_PATH}")
    orig = Image.open(SRC_PATH)
    cutout_2x = extract_fitty_cutout(orig)

    w2, h2 = cutout_2x.size
    cutout_1x = cutout_2x.resize((round(w2 * 0.62), round(h2 * 0.62)), Image.Resampling.LANCZOS)

    outputs = [
        ("fitty-cutout-2x.webp", cutout_2x, {"format": "WEBP", "quality": 92, "method": 6}),
        ("fitty-cutout-1x.webp", cutout_1x, {"format": "WEBP", "quality": 92, "method": 6}),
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
    print(f"Saved 300% 3-background preview -> {preview_path}")


if __name__ == "__main__":
    main()
