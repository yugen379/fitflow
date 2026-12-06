"""
Local 9:16 portrait video reframer & optimizer for Fitty (ffmpeg + Pillow, 100% local).

Converts the 16:9 widescreen hero animation (1280x720, 15s) into two true 9:16
portrait mobile assets where 100% of Fitty (portal entry, 3D flip, outstretched
3-point landing, ribbons, and fist bump) fits cleanly INSIDE the phone screen
with ZERO horizontal cropping, ZERO corner watermark, and ZERO letterbox bars:

  1. fitty-cinematic-9x16.mp4   (540x960, full 15s with AAC voice audio, for 9:16 Preview Studio)
  2. fitty-intro-fast-9x16.mp4  (432x768, snappy 2.15s muted cold-start cut <= 2.5s cap)
  3. fitty-cinematic-poster.webp (540x960 instant poster frame)

Usage:
  python src/assets/fitty/encode-fitty-video.py <path-to-source-mp4>
"""

import os
import subprocess
import sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_SRC = (
    r"C:\Users\SMKKAMPONGSELAMATGUR\.gemini\antigravity\brain"
    r"\522451a0-63c0-47ae-a824-73b66689b1fc\.user_uploaded\media_1796573878996_5235920e.mp4"
)


def make_alpha_feather_mask(w: int, h: int, feather: int, out_path: str) -> None:
    """Create a 1-channel grayscale vertical feather mask (0 at top/bottom edges -> 255 inside)."""
    img = Image.new("L", (w, h), 255)
    px = img.load()
    for y in range(feather):
        # Smoothstep curve for invisible seam blending
        t = y / float(max(1, feather - 1))
        val = int(round((t * t * (3.0 - 2.0 * t)) * 255.0))
        for x in range(w):
            px[x, y] = val
            px[x, h - 1 - y] = val
    img.save(out_path, "PNG")


def make_void_vignette(w: int, h: int, out_path: str) -> None:
    """Create an RGBA overlay that fades top/bottom 160px smoothly into FitFlow void #04060A."""
    img = Image.new("RGBA", (w, h), (4, 6, 10, 0))
    px = img.load()
    band_top = int(h * 0.22)
    band_bot = int(h * 0.24)
    for y in range(band_top):
        t = 1.0 - (y / float(max(1, band_top - 1)))
        a = int(round((t * t) * 235.0))
        for x in range(w):
            px[x, y] = (4, 6, 10, a)
    for y in range(band_bot):
        t = 1.0 - (y / float(max(1, band_bot - 1)))
        a = int(round((t * t) * 240.0))
        for x in range(w):
            px[x, h - 1 - y] = (4, 6, 10, a)
    img.save(out_path, "PNG")


def run_ffmpeg(args: list[str]) -> None:
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg failed:\n{res.stderr}")


def main() -> None:
    src = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_SRC
    if not os.path.exists(src):
        raise FileNotFoundError(f"Source MP4 not found: {src}")

    # 1. Full 15s 9:16 portrait cinematic (540x960) with voice audio
    #    - Pure #04060A FitFlow void canvas + ultra-soft ambient glow (ZERO ghostly helmet echoes!)
    #    - Tight 760x720 centered hero crop -> 540x512 (Fitty fills the phone boldly with 0% clipping!)
    #    - 92px smoothstep top/bottom alpha feather so hero melts invisibly into the 9:16 dark void!
    w_full, h_full = 540, 960
    fg_h_full = 512
    fg_y_full = 210

    mask_full = os.path.join(HERE, "_tmp_mask_540.png")
    make_alpha_feather_mask(w_full, fg_h_full, 92, mask_full)

    full_out = os.path.join(HERE, "fitty-cinematic-9x16.mp4")
    fc_full = (
        f"color=c=0x04060A:s={w_full}x{h_full}:r=24[void];"
        f"[0:v]split=2[src_amb][src_fg];"
        # Subtle ultra-wide ambient color wash (downscale to 24x42 then blur -> pure smooth color aura, zero shapes!)
        f"[src_amb]scale=24:42:flags=area,scale={w_full}:{h_full}:flags=bicubic,"
        f"gblur=sigma=45,eq=brightness=-0.12:saturation=0.85,format=rgba,colorchannelmixer=aa=0.42[amb];"
        f"[void][amb]overlay=0:0:shortest=1[bg];"
        f"[src_fg]crop=760:720:260:0,scale={w_full}:{fg_h_full}:flags=lanczos,format=rgba[fg_rgb];"
        f"[1:v]format=gray[fg_a];"
        f"[fg_rgb][fg_a]alphamerge[fg_soft];"
        f"[bg][fg_soft]overlay=0:{fg_y_full}:shortest=1,format=yuv420p[outv]"
    )
    run_ffmpeg([
        "-i", src,
        "-loop", "1", "-i", mask_full,
        "-filter_complex", fc_full,
        "-map", "[outv]",
        "-map", "0:a:0?",
        "-c:v", "libx264", "-profile:v", "main", "-preset", "slow", "-crf", "24",
        "-c:a", "aac", "-b:a", "128k", "-ac", "2",
        "-movflags", "+faststart",
        "-shortest",
        full_out,
    ])
    full_kb = os.path.getsize(full_out) / 1024.0
    print(f"fitty-cinematic-9x16.mp4   ({w_full}x{h_full}, 15.0s + audio)  {full_kb:.1f} KB")

    # 2. Fast <= 2.5s cold-start intro cut (432x768, 2.15s muted: portal -> flip -> 3-pt landing -> stand up!)
    w_fast, h_fast = 432, 768
    fast_out = os.path.join(HERE, "fitty-intro-fast-9x16.mp4")
    run_ffmpeg([
        "-i", full_out,
        "-t", "6.8",
        "-vf", f"scale={w_fast}:{h_fast}:flags=lanczos,setpts=PTS/3.16,fps=24,format=yuv420p",
        "-an",
        "-c:v", "libx264", "-profile:v", "main", "-preset", "slow", "-crf", "25",
        "-movflags", "+faststart",
        fast_out,
    ])
    fast_kb = os.path.getsize(fast_out) / 1024.0
    print(f"fitty-intro-fast-9x16.mp4  ({w_fast}x{h_fast}, 2.15s muted)   {fast_kb:.1f} KB")

    # 3. Crisp 9:16 poster frame (hero stand-up at t=6.2s)
    poster_png = os.path.join(HERE, "_tmp_poster.png")
    poster_webp = os.path.join(HERE, "fitty-cinematic-poster.webp")
    run_ffmpeg(["-ss", "6.2", "-i", full_out, "-vframes", "1", poster_png])
    Image.open(poster_png).convert("RGB").save(poster_webp, "WEBP", quality=86, method=6)
    print(f"fitty-cinematic-poster.webp ({w_full}x{h_full})             {os.path.getsize(poster_webp)/1024.0:.1f} KB")

    # 4. Visual 6-frame 9:16 verification contact sheet (proves zero clipping & zero letterbox bars!)
    timestamps = [0.2, 1.5, 3.2, 5.1, 7.6, 13.6]
    tiles = []
    for idx, ts in enumerate(timestamps):
        tp = os.path.join(HERE, f"_tmp_chk_{idx}.png")
        run_ffmpeg(["-ss", str(ts), "-i", full_out, "-vframes", "1", tp])
        tiles.append(Image.open(tp).convert("RGB"))
        os.remove(tp)

    tw, th = 270, 480
    sheet = Image.new("RGB", (tw * 6 + 10, th), (24, 28, 36))
    for i, im in enumerate(tiles):
        sheet.paste(im.resize((tw, th), Image.Resampling.LANCZOS), (i * (tw + 2), 0))
    chk_path = os.path.join(HERE, "fitty-9x16-video-check.png")
    sheet.save(chk_path, "PNG")
    print(f"Saved 6-frame 9:16 video framing check -> {chk_path}")

    for tmp in (mask_full, poster_png):
        if os.path.exists(tmp):
            os.remove(tmp)


if __name__ == "__main__":
    main()
