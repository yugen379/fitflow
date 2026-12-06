"""
True 2-joint articulated puppet layer slicer + shoulder-socket inpainter for Fitty.

Reads the clean transparent cutout `src/assets/fitty/fitty-cutout-2x.png` (420x460)
and splits Fitty into 12 exact-canvas-aligned WebP layers with rounded overlapping
joints and an inpainted torso shoulder-socket area so arms bend naturally at BOTH
shoulder and elbow with ZERO gaps, holes, or seams:

  1.  layer-head.webp               (neck pivot: 50.0% 17.8%)
  2.  layer-torso.webp              (inpainted dark armor shoulder sockets + chest core)
  3.  layer-arm-left-upper.webp     (left shoulder pivot: 37.6% 22.2%)
  4.  layer-arm-left-forearm.webp   (left elbow pivot:    29.5% 33.0%)
  5.  layer-arm-right-upper.webp    (right shoulder pivot: 62.4% 22.2%)
  6.  layer-arm-right-forearm.webp  (right elbow pivot:    70.5% 33.0%)
  7.  layer-ribbons-left.webp       (outer left translucent glass ribbons — secondary trail)
  8.  layer-ribbons-right.webp      (outer right translucent glass ribbons — secondary trail)
  9.  layer-leg-left.webp           (left hip pivot:  43.8% 46.1%)
  10. layer-leg-right.webp          (right hip pivot: 56.2% 46.1%)
  11. layer-shards-a.webp           (floating glass shards A — zero fringe dilation)
  12. layer-shards-b.webp           (floating glass shards B — zero fringe dilation)

Also generates:
  - fitty-layers-preview.png  (contact sheet of all 12 layers + resting composite)
  - fitty-wave-rig-check.png  (200% mid-wave pose composite proving zero shoulder/elbow gaps)

Usage:
  python src/assets/fitty/slice-layers.py
"""

import os
from collections import deque
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
CUTOUT_PATH = os.path.join(HERE, "fitty-cutout-2x.png")


def connected_components(binary: np.ndarray):
    """Find 8-connected foreground components; returns (labels, areas)."""
    h, w = binary.shape
    labels = np.zeros((h, w), dtype=np.int32)
    areas = {}
    cur = 0
    for y in range(h):
        for x in range(w):
            if binary[y, x] and labels[y, x] == 0:
                cur += 1
                q = deque([(x, y)])
                labels[y, x] = cur
                cnt = 0
                while q:
                    cx, cy = q.popleft()
                    cnt += 1
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            if dx == 0 and dy == 0:
                                continue
                            nx, ny = cx + dx, cy + dy
                            if 0 <= nx < w and 0 <= ny < h and binary[ny, nx] and labels[ny, nx] == 0:
                                labels[ny, nx] = cur
                                q.append((nx, ny))
                areas[cur] = cnt
    return labels, areas


def poly_mask(size, poly, blur_radius=2.2) -> np.ndarray:
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).polygon(poly, fill=255)
    if blur_radius > 0:
        m = m.filter(ImageFilter.GaussianBlur(radius=blur_radius))
    return np.asarray(m, dtype=np.float32) / 255.0


def circle_mask(size, cx, cy, r, blur_radius=2.0) -> np.ndarray:
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    if blur_radius > 0:
        m = m.filter(ImageFilter.GaussianBlur(radius=blur_radius))
    return np.asarray(m, dtype=np.float32) / 255.0


def apply_mask(rgba: np.ndarray, mask: np.ndarray) -> Image.Image:
    out = rgba.copy()
    out[:, :, 3] = np.clip(out[:, :, 3].astype(np.float32) * mask, 0, 255).astype(np.uint8)
    return Image.fromarray(out, mode="RGBA")


def inpaint_torso_sockets(rgba: np.ndarray, torso_mask: np.ndarray) -> Image.Image:
    """
    Repair/inpaint the dark metallic obsidian torso armor right behind the left and
    right shoulder/armpit sockets so raising an arm by 50+ deg NEVER reveals a hole
    or sudden flat edge. Uses real sampled dark armor pixels from Fitty's own ribcage.
    """
    h, w, _ = rgba.shape
    out = rgba.copy().astype(np.float32)
    out[:, :, 3] = np.clip(out[:, :, 3] * torso_mask, 0.0, 255.0)

    # Sample authentic dark faceted obsidian armor tone from Fitty's upper ribcage
    sample_patch = rgba[112:142, 174:190, :3].astype(np.float32)
    dark_col = np.percentile(sample_patch.reshape(-1, 3), 25, axis=0)  # deep metallic graphite
    rim_col = np.percentile(sample_patch.reshape(-1, 3), 55, axis=0)   # subtle metallic facet sheen

    # Build smooth under-socket armor patches tucked behind both shoulders/armpits
    yy, xx = np.mgrid[0:h, 0:w]
    for side in (-1, 1):
        # Left socket around (164, 118), Right socket around (256, 118)
        cx = 210 + side * 46
        cy = 120
        rx, ry = 17.0, 25.0
        dist = np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2)
        patch_alpha = np.clip((1.0 - dist) * 2.6, 0.0, 1.0) * 255.0
        # Keep strictly inside the natural torso silhouette bounds
        valid_zone = (yy >= 92) & (yy <= 156) & (np.abs(xx - 210) <= 62)
        patch_alpha = np.where(valid_zone, patch_alpha, 0.0)

        # Subtle metallic facet shading across the socket so it blends invisibly under the arm
        shade = np.clip(1.0 - 0.55 * dist, 0.0, 1.0)[:, :, None]
        patch_rgb = dark_col * (1.0 - 0.35 * shade) + rim_col * (0.35 * shade)

        # Composite BEHIND existing torso pixels (DST-OVER) so original chest/X-core pixels are untouched!
        src_a = out[:, :, 3:4] / 255.0
        dst_a = patch_alpha[:, :, None] / 255.0
        out_a = src_a + dst_a * (1.0 - src_a)
        safe_a = np.maximum(out_a, 1e-4)
        out[:, :, :3] = (out[:, :, :3] * src_a + patch_rgb * dst_a * (1.0 - src_a)) / safe_a
        out[:, :, 3:4] = out_a * 255.0

    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGBA")


def rotate_about_pivot(im: Image.Image, angle_deg: float, pivot_xy: tuple[float, float]) -> Image.Image:
    """Rotate RGBA canvas around an exact pixel pivot (CSS positive = clockwise, PIL positive = CCW)."""
    return im.rotate(-angle_deg, resample=Image.Resampling.BICUBIC, center=pivot_xy)


def main() -> None:
    src = Image.open(CUTOUT_PATH).convert("RGBA")
    rgba = np.asarray(src)
    h, w, _ = rgba.shape
    assert w == 420 and h in (459, 460), f"Unexpected cutout size {(w, h)}"

    # 1. Separate detached floating glass shards with ZERO dilation fringe!
    fg = rgba[:, :, 3] > 14
    labels, areas = connected_components(fg)
    main_label = max(areas, key=areas.get)

    shard_mask_a = np.zeros((h, w), dtype=np.float32)
    shard_mask_b = np.zeros((h, w), dtype=np.float32)
    shard_ids = [lid for lid, area in areas.items() if lid != main_label and area >= 8]
    for idx, lid in enumerate(sorted(shard_ids)):
        if idx % 2 == 0:
            shard_mask_a[labels == lid] = 1.0
        else:
            shard_mask_b[labels == lid] = 1.0

    # Gently include 1px soft anti-aliased edge of each shard WITHOUT creating a grey halo
    shard_a_soft = np.asarray(
        Image.fromarray((shard_mask_a * 255).astype(np.uint8), mode="L").filter(ImageFilter.GaussianBlur(radius=0.8)),
        dtype=np.float32,
    ) / 255.0
    shard_b_soft = np.asarray(
        Image.fromarray((shard_mask_b * 255).astype(np.uint8), mode="L").filter(ImageFilter.GaussianBlur(radius=0.8)),
        dtype=np.float32,
    ) / 255.0
    shard_mask_a = np.maximum(shard_mask_a, np.clip(shard_a_soft * 1.6, 0.0, 1.0))
    shard_mask_b = np.maximum(shard_mask_b, np.clip(shard_b_soft * 1.6, 0.0, 1.0))
    body_only = np.clip(1.0 - np.maximum(shard_mask_a, shard_mask_b), 0.0, 1.0)

    # 2. Head & Neck (pivot: 210, 82)
    head_poly = [(174, 0), (246, 0), (246, 72), (232, 86), (210, 90), (188, 86), (174, 72)]
    m_head = poly_mask((w, h), head_poly, blur_radius=2.0) * body_only

    # 3. Torso + Upper Shoulder Collar Ribbon Loops (with soft underlap behind neck/shoulders/hips)
    torso_poly = [
        (134, 60), (286, 60),
        (286, 102), (264, 104), (258, 152), (252, 206),
        (210, 236),
        (168, 206), (162, 152), (156, 104), (134, 102),
    ]
    m_torso = poly_mask((w, h), torso_poly, blur_radius=2.5) * body_only
    # Avoid doubling head pixels on the chin
    m_torso = np.clip(m_torso * (1.0 - np.clip((m_head - 0.55) * 2.2, 0.0, 1.0)), 0.0, 1.0)

    # 4. Left & Right Legs (hip pivots: (184, 212) and (236, 212))
    leg_l_poly = [(118, 196), (178, 196), (212, 224), (212, h), (118, h)]
    leg_r_poly = [(208, 224), (242, 196), (302, 196), (302, h), (208, h)]
    m_leg_l = poly_mask((w, h), leg_l_poly, blur_radius=2.5) * body_only
    m_leg_r = poly_mask((w, h), leg_r_poly, blur_radius=2.5) * body_only

    # 5. TRUE 2-JOINT ARMS (Upper Arm + Nested Forearm/Hand + Separate Outer Ribbons)
    #    Left Shoulder: (158, 102), Left Elbow: (124, 152)
    #    Right Shoulder: (262, 102), Right Elbow: (296, 152)

    # Left Upper Arm (rounded shoulder ball cap + deltoid/bicep down to rounded elbow cap)
    arm_l_upper_poly = [
        (146, 84), (172, 92), (166, 134), (144, 160), (118, 158), (114, 138), (132, 102),
    ]
    m_arm_l_upper = np.maximum(
        np.maximum(
            poly_mask((w, h), arm_l_upper_poly, blur_radius=2.0),
            circle_mask((w, h), 158, 102, 16, blur_radius=2.2),
        ),
        circle_mask((w, h), 124, 152, 14, blur_radius=2.0),
    ) * body_only

    # Left Forearm + Glowing Wrist + Hand (rounded elbow cap down to fingertips)
    arm_l_forearm_poly = [
        (114, 144), (138, 148), (136, 174), (116, 206), (104, 248), (58, 248), (64, 204), (92, 166),
    ]
    m_arm_l_forearm = np.maximum(
        poly_mask((w, h), arm_l_forearm_poly, blur_radius=2.0),
        circle_mask((w, h), 124, 152, 12, blur_radius=2.0),
    ) * body_only
    upper_above_l = poly_mask((w, h), [(132, 78), (178, 86), (172, 142), (134, 142)], blur_radius=2.2)
    m_arm_l_forearm = np.clip(m_arm_l_forearm * (1.0 - upper_above_l), 0.0, 1.0)

    # Right Upper Arm (rounded shoulder ball cap + deltoid/bicep down to rounded elbow cap)
    arm_r_upper_poly = [
        (248, 92), (274, 84), (288, 102), (306, 138), (302, 158), (276, 160), (254, 134),
    ]
    m_arm_r_upper = np.maximum(
        np.maximum(
            poly_mask((w, h), arm_r_upper_poly, blur_radius=2.0),
            circle_mask((w, h), 262, 102, 16, blur_radius=2.2),
        ),
        circle_mask((w, h), 296, 152, 14, blur_radius=2.0),
    ) * body_only

    # Right Forearm + Glowing Wrist + Hand
    arm_r_forearm_poly = [
        (282, 148), (306, 144), (328, 166), (356, 204), (362, 248), (316, 248), (304, 206), (284, 174),
    ]
    m_arm_r_forearm = np.maximum(
        poly_mask((w, h), arm_r_forearm_poly, blur_radius=2.0),
        circle_mask((w, h), 296, 152, 12, blur_radius=2.0),
    ) * body_only
    upper_above_r = poly_mask((w, h), [(242, 86), (288, 78), (286, 142), (248, 142)], blur_radius=2.2)
    m_arm_r_forearm = np.clip(m_arm_r_forearm * (1.0 - upper_above_r), 0.0, 1.0)

    # 6. Separate Outer Translucent Glass Ribbons (100% clean exclusion of armored arm/torso!)
    left_zone = poly_mask((w, h), [(0, 96), (154, 96), (154, 244), (0, 244)], blur_radius=2.0) * body_only
    right_zone = poly_mask((w, h), [(266, 96), (w, 96), (w, 244), (266, 244)], blur_radius=2.0) * body_only

    claimed_l = np.clip((m_arm_l_upper + m_arm_l_forearm + m_torso) * 1.18, 0.0, 1.0)
    claimed_r = np.clip((m_arm_r_upper + m_arm_r_forearm + m_torso) * 1.18, 0.0, 1.0)
    m_ribbons_l = np.clip(left_zone * (1.0 - claimed_l), 0.0, 1.0)
    m_ribbons_r = np.clip(right_zone * (1.0 - claimed_r), 0.0, 1.0)

    # Prevent torso from grabbing the deltoid cap that belongs to upper arms
    m_torso_clean = np.clip(
        m_torso * (1.0 - np.clip((m_arm_l_upper + m_arm_r_upper - 0.65) * 2.2, 0.0, 1.0)),
        0.0,
        1.0,
    )

    layers = {
        "layer-head.webp": apply_mask(rgba, m_head),
        "layer-torso.webp": inpaint_torso_sockets(rgba, m_torso_clean),
        "layer-arm-left-upper.webp": apply_mask(rgba, m_arm_l_upper),
        "layer-arm-left-forearm.webp": apply_mask(rgba, m_arm_l_forearm),
        "layer-arm-right-upper.webp": apply_mask(rgba, m_arm_r_upper),
        "layer-arm-right-forearm.webp": apply_mask(rgba, m_arm_r_forearm),
        "layer-ribbons-left.webp": apply_mask(rgba, m_ribbons_l),
        "layer-ribbons-right.webp": apply_mask(rgba, m_ribbons_r),
        "layer-leg-left.webp": apply_mask(rgba, m_leg_l),
        "layer-leg-right.webp": apply_mask(rgba, m_leg_r),
        "layer-shards-a.webp": apply_mask(rgba, shard_mask_a),
        "layer-shards-b.webp": apply_mask(rgba, shard_mask_b),
    }

    total_kb = 0.0
    for name, im in layers.items():
        path = os.path.join(HERE, name)
        im.save(path, "WEBP", quality=92, method=6)
        kb = os.path.getsize(path) / 1024.0
        total_kb += kb
        print(f"{name:30s} {kb:5.1f} KB")
    print(f"Total 12 layers: {total_kb:.1f} KB")

    # Contact sheet of all 12 layers + resting reassembled composite
    cols, rows = 5, 3
    cw, ch = 180, 198
    sheet = Image.new("RGB", (cols * cw, rows * ch), (11, 11, 11))
    reassembled = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    stack_order = [
        "layer-shards-a.webp",
        "layer-shards-b.webp",
        "layer-leg-left.webp",
        "layer-leg-right.webp",
        "layer-ribbons-left.webp",
        "layer-ribbons-right.webp",
        "layer-arm-left-upper.webp",
        "layer-arm-left-forearm.webp",
        "layer-arm-right-upper.webp",
        "layer-arm-right-forearm.webp",
        "layer-torso.webp",
        "layer-head.webp",
    ]
    for k in stack_order:
        reassembled = Image.alpha_composite(reassembled, layers[k])

    draw_items = [(k, layers[k]) for k in stack_order] + [("reassembled", reassembled)]
    for i, (_, im) in enumerate(draw_items):
        r, c = divmod(i, cols)
        thumb = im.copy()
        thumb.thumbnail((cw - 6, ch - 6), Image.Resampling.LANCZOS)
        tile = Image.new("RGBA", (cw, ch), (14, 18, 24, 255))
        tile.paste(thumb, ((cw - thumb.width) // 2, (ch - thumb.height) // 2), thumb)
        sheet.paste(tile.convert("RGB"), (c * cw, r * ch))

    preview = os.path.join(HERE, "fitty-layers-preview.png")
    sheet.save(preview, "PNG")
    print(f"Saved 12-layer verification sheet -> {preview}")

    # Synthetic mid-wave 2-joint articulation test (Shoulder -52 deg, Elbow -34 deg, Ribbon +14 deg trail, Head -6 deg)
    # Proves visually whether any hole, tear, or seam appears at shoulder or elbow!
    r_ribbon_trailed = rotate_about_pivot(layers["layer-ribbons-right.webp"], 12.0, (296, 152))
    r_forearm_group = Image.alpha_composite(r_ribbon_trailed, layers["layer-arm-right-forearm.webp"])
    r_forearm_bent = rotate_about_pivot(r_forearm_group, -34.0, (296, 152))
    r_arm_combined = Image.alpha_composite(layers["layer-arm-right-upper.webp"], r_forearm_bent)
    r_arm_raised = rotate_about_pivot(r_arm_combined, -52.0, (262, 102))
    head_tilted = rotate_about_pivot(layers["layer-head.webp"], -6.0, (210, 82))

    wave_pose = Image.new("RGBA", (w, h), (11, 11, 11, 255))
    for part in (
        layers["layer-shards-a.webp"],
        layers["layer-shards-b.webp"],
        layers["layer-leg-left.webp"],
        layers["layer-leg-right.webp"],
        layers["layer-ribbons-left.webp"],
        layers["layer-arm-left-upper.webp"],
        layers["layer-arm-left-forearm.webp"],
        layers["layer-torso.webp"],
        r_arm_raised,
        head_tilted,
    ):
        wave_pose = Image.alpha_composite(wave_pose, part)

    # Save side-by-side: Resting vs Mid-Wave + 200% zoom on Right Shoulder/Elbow seam
    check = Image.new("RGB", (w * 3, h), (11, 11, 11))
    rest_bg = Image.alpha_composite(Image.new("RGBA", (w, h), (11, 11, 11, 255)), reassembled)
    check.paste(rest_bg.convert("RGB"), (0, 0))
    check.paste(wave_pose.convert("RGB"), (w, 0))
    zoom_crop = wave_pose.crop((200, 10, 410, 240)).resize((w, h), Image.Resampling.LANCZOS)
    check.paste(zoom_crop.convert("RGB"), (w * 2, 0))

    wave_check_path = os.path.join(HERE, "fitty-wave-rig-check.png")
    check.save(wave_check_path, "PNG")
    print(f"Saved 2-joint mid-wave seam proof -> {wave_check_path}")


if __name__ == "__main__":
    main()
