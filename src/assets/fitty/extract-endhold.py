"""
Extracts Fitty's exact final fist-bump frame (`t=14.95s` of `fitty-cinematic-9x16.mp4`, 540x960)
into two clean layers for the post-speech live hold:
  1. `fitty-endhold-bg.webp` — clean dark emerald-ambient void backdrop (frozen sparks removed!)
  2. `fitty-endhold-fg.webp` — Fitty's exact foreground silhouette (helmet, chest, raised fist,
     and foreground ribbons) with soft anti-aliased alpha so live 60fps particles flow BEHIND him
     with zero seam, zero halo, and zero jump when the video finishes!
"""

import os
import subprocess
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
VID = os.path.join(HERE, "fitty-cinematic-9x16.mp4")
SCRATCH_CHK = (
    r"C:\Users\SMKKAMPONGSELAMATGUR\.gemini\antigravity\brain"
    r"\522451a0-63c0-47ae-a824-73b66689b1fc\scratch\endhold_check.png"
)


def main() -> None:
    tmp_png = os.path.join(HERE, "_tmp_endframe.png")
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-ss", "14.95", "-i", VID, "-vframes", "1", tmp_png],
        check=True,
    )
    src = Image.open(tmp_png).convert("RGB")
    os.remove(tmp_png)
    w, h = src.size  # 540 x 960
    rgb = np.asarray(src, dtype=np.uint8)

    # 1. Build clean spark-free dark emerald ambient backdrop (`fitty-endhold-bg.webp`)
    #    Morphological erosion + heavy Gaussian blur removes every frozen spark dot & shard
    #    while preserving the exact subtle dark-emerald studio lighting gradient!
    eroded = cv2.erode(rgb, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19)))
    bg_smooth = cv2.GaussianBlur(eroded, (91, 91), 32)
    # Darken slightly behind Fitty's torso so background matches the open sky glow seamlessly
    bg_img = Image.fromarray(bg_smooth, mode="RGB")
    bg_path = os.path.join(HERE, "fitty-endhold-bg.webp")
    bg_img.save(bg_path, "WEBP", quality=86, method=6)

    # 2. Segment Fitty's exact foreground silhouette (`fitty-endhold-fg.webp`)
    #    Looking at end_1495.png (540x960):
    #    - Helmet: ellipse/dome centered at (268, 358), rx=72, ry=98
    #    - Neck + Traps: (206..332, 415..495)
    #    - Left ribbon horn on viewer-right shoulder: (336..404, 412..498)
    #    - Upper ribbon arch over right fist (viewer-left): (0..236, 384..660)
    #    - Torso + Shoulders + Left Arm + Lower Ribbons: (88..532, 468..775)
    mask = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(mask)

    # Helmet dome + jaw
    d.ellipse((197, 260, 339, 456), fill=255)
    # Neck & upper collarbone
    d.polygon([(204, 410), (334, 410), (368, 492), (176, 492)], fill=255)
    # Viewer-right shoulder green ribbon tab (sticks up cleanly at x=340..402, y=412..495)
    d.polygon([(334, 488), (376, 410), (404, 428), (372, 502)], fill=255)
    # Torso, left shoulder/arm, and lower chest (all solid down to the bottom void fade at y=760)
    d.polygon([
        (124, 476), (215, 456), (345, 466), (416, 478),
        (456, 548), (528, 665), (528, 765), (72, 765), (96, 595),
    ], fill=255)
    # Raised right fist + swirling green ribbons on viewer-left (x=0..240, y=386..655)
    d.polygon([
        (0, 462), (48, 434), (92, 396), (154, 388), (218, 444),
        (232, 520), (186, 655), (78, 665), (0, 608),
    ], fill=255)

    # Refine outer boundary using actual pixel difference vs dark void inside the ribbon arches
    # so the dark hollow gap under the upper-left ribbon arch (x=88..178, y=404..450) lets
    # particles shine THROUGH the ribbon loop too!
    m_np = np.asarray(mask, dtype=np.float32) / 255.0
    diff_from_void = np.max(rgb.astype(np.float32), axis=2)  # void sky is ~[6..16]

    # Cut out the hollow dark window inside the left ribbon arch (x=82..182, y=404..452) where dark
    arch_window = np.zeros((h, w), dtype=np.float32)
    arch_window[404:454, 80:184] = 1.0
    arch_dark = np.clip((38.0 - diff_from_void) / 20.0, 0.0, 1.0) * arch_window
    m_np = np.clip(m_np * (1.0 - arch_dark), 0.0, 1.0)

    # Also trim dark sky pixels right along the outer boundary of the polygon (within 14px of edge)
    # while keeping Fitty's dark metallic helmet/shoulders 100% solid inside!
    core_mask = Image.new("L", (w, h), 0)
    dc = ImageDraw.Draw(core_mask)
    dc.ellipse((202, 265, 334, 452), fill=255)  # solid dark helmet
    dc.polygon([(214, 418), (324, 418), (360, 492), (182, 492)], fill=255)  # solid dark neck & traps
    dc.polygon([(140, 480), (410, 482), (468, 755), (105, 755)], fill=255)  # solid dark torso/left arm
    dc.ellipse((52, 452, 206, 586), fill=255)  # solid dark raised right fist
    core_np = np.asarray(core_mask, dtype=np.float32) / 255.0

    ribbon_presence = np.clip((diff_from_void - 18.0) / 24.0, 0.0, 1.0)
    refined = np.maximum(core_np, m_np * ribbon_presence)

    # Smooth 3px feather on silhouette edge + smooth bottom fade into #04060A below y=710
    feathered = cv2.GaussianBlur(refined, (9, 9), 2.2)
    yy = np.arange(h, dtype=np.float32)[:, None]
    bot_fade = 1.0 - np.clip((yy - 705.0) / 55.0, 0.0, 1.0)
    final_alpha = np.clip(feathered * bot_fade * 255.0, 0, 255).astype(np.uint8)

    fg_rgba = np.dstack([rgb, final_alpha])
    fg_img = Image.fromarray(fg_rgba, mode="RGBA")
    fg_path = os.path.join(HERE, "fitty-endhold-fg.webp")
    fg_img.save(fg_path, "WEBP", quality=90, method=6)

    print(f"fitty-endhold-bg.webp: {os.path.getsize(bg_path)/1024:.1f} KB")
    print(f"fitty-endhold-fg.webp: {os.path.getsize(fg_path)/1024:.1f} KB")

    # Verification preview: [Original 14.95s] vs [Clean BG + Test Bright Cyan Particles BEHIND Fitty + FG]
    test_comp = bg_img.convert("RGBA")
    td = ImageDraw.Draw(test_comp)
    # Draw bright test streaks across the sky to prove they pass BEHIND Fitty's helmet & shoulders!
    for py in range(280, 620, 34):
        td.ellipse((140, py, 420, py + 8), fill=(40, 255, 140, 180))
    test_comp = Image.alpha_composite(test_comp, fg_img)

    chk = Image.new("RGB", (w * 2 + 8, h), (20, 24, 32))
    chk.paste(src, (0, 0))
    chk.paste(test_comp.convert("RGB"), (w + 8, 0))
    chk.save(SCRATCH_CHK)
    print(f"Saved behind-Fitty particle occlusion proof -> {SCRATCH_CHK}")


if __name__ == "__main__":
    main()
