#!/usr/bin/env python3
"""Writes js/light.js: the light each clip on the page gives off, moment by moment.

js/room.js looks the light up here, so it never has to read pixels back from a playing video.
Run it again after changing one of these clips: python3 bake-light.py (needs ffmpeg).
"""
import base64
import subprocess
from pathlib import Path

HERE = Path(__file__).parent
IMAGES = HERE.parent / "images"
RATE = 8  # samples a second
SIDE = 32
# How the 8 light points sit on each clip: columns, rows.
CLIPS = {
    "reel.mp4": (2, 4),
    "ourora/film-loop.mp4": (2, 4),
    "parallax-connect/chat-loop.mp4": (2, 4),
    "blackbox/unroll.mp4": (4, 2),
    "pcbuildsage/builds.mp4": (2, 4),
    "necro-pet/ghost.mp4": (2, 4),
}
LINEAR = [(v / 255) ** 2.2 for v in range(256)]


def bake(clip, cols, rows):
    size = SIDE * SIDE * 3
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", IMAGES / clip, "-vf", f"fps={RATE},scale={SIDE}:{SIDE}:flags=area",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
    wide, tall = SIDE // cols, SIDE // rows
    out = bytearray()
    for start in range(0, len(raw), size):
        frame = raw[start:start + size]
        for row in range(rows):
            for col in range(cols):
                for channel in range(3):
                    light = sum(LINEAR[frame[((row * tall + y) * SIDE + col * wide + x) * 3 + channel]]
                                for y in range(tall) for x in range(wide)) / (wide * tall)
                    out.append(round(light ** (1 / 2.2) * 255))
    return base64.b64encode(out).decode()


tracks = ",\n".join(f"    '{clip}': {{ cols: {grid[0]}, data: '{bake(clip, *grid)}' }}" for clip, grid in CLIPS.items())
(HERE / "js/light.js").write_text(f"""/* Made by ../bake-light.py: 8 points of sRGB for every 1/{RATE} s of each clip. */
window.LIT_LIGHT = {{
  rate: {RATE},
  clips: {{
{tracks}
  }}
}};
""")
