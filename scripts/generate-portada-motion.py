"""Renderiza el mosaico dental decorativo de la portada (sin datos de pacientes)."""

from __future__ import annotations

import math
import random
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "portada"
WIDTH, HEIGHT = 960, 540
FPS, DURATION = 24, 7
SEED = 173


def tooth(x: float, y: float) -> bool:
    """Silueta de corona con dos raíces, en coordenadas normalizadas."""
    crown_top = .025 + .06 * math.exp(-((x / .115) ** 2))
    half_width = .30 + min(y, .16) * .88 if y < .16 else .44 - max(0, y - .36) * .42
    crown = crown_top <= y < .55 and abs(x) < half_width
    root_center = .145 + max(0, y - .54) * .12
    root_width = .17 - max(0, y - .54) * .22
    roots = y >= .52 and abs(abs(x) - root_center) < root_width
    return crown or roots


def smoothstep(a: float, b: float, x: float) -> float:
    t = max(0, min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


random.seed(SEED)
cells = []
for row in range(43):
    for col in range(40):
        nx = (col + .5) / 40 - .5
        ny = (row + .5) / 43
        if tooth(nx, ny):
            phase = random.random() * math.tau
            cells.append((col, row, random.uniform(-260, 260), random.uniform(-190, 190), random.uniform(.3, 1), phase))

background = [(random.randrange(30, 840), random.randrange(25, 515), random.random()) for _ in range(250)]
BASE = Image.new("RGB", (WIDTH, HEIGHT), (8, 20, 22))
base_pixels = BASE.load()
for yy in range(HEIGHT):
    for xx in range(WIDTH):
        glow = max(0, 1 - math.hypot((xx - 342) / 710, (yy - 260) / 480))
        base_pixels[xx, yy] = (int(8 + glow * 11), int(20 + glow * 24), int(22 + glow * 23))


def frame(seconds: float) -> Image.Image:
    image = BASE.copy()

    draw = ImageDraw.Draw(image, "RGB")
    for bx, by, light in background:
        drift = math.sin(seconds * .7 + bx * .013) * 4
        value = int(28 + light * 38)
        draw.rectangle((bx, int(by + drift), bx + 2, int(by + drift) + 2), fill=(value // 2, value, value - 3))

    # La escena nace dispersa, se ordena y vuelve a descomponerse al cerrar el ciclo.
    formed = smoothstep(.25, 2.5, seconds) * (1 - smoothstep(4.5, 6.85, seconds))
    for col, row, spread_x, spread_y, tone, phase in cells:
        destination_x = 62 + col * 11.2
        destination_y = 24 + row * 11.2
        amount = formed
        x = destination_x + spread_x * (1 - amount) + math.sin(seconds * 1.1 + phase) * 1.2 * amount
        y = destination_y + spread_y * (1 - amount) + math.cos(seconds * 1.4 + phase) * 1.2 * amount
        size = 3.5 + amount * 5.2
        if not (-15 < x < 765 and -15 < y < HEIGHT + 15):
            continue
        brightness = .25 + .75 * amount
        shimmer = .91 + .09 * math.sin(seconds * 2.2 + phase)
        base = brightness * shimmer * (.73 + .27 * tone)
        front = (int(107 * base), int(223 * base), int(185 * base))
        edge = (int(58 * base), int(138 * base), int(129 * base))
        ix, iy = int(x), int(y)
        draw.rectangle((ix + 2, iy + 2, ix + size + 2, iy + size + 2), fill=(11, 42, 41))
        draw.rectangle((ix, iy, ix + size, iy + size), fill=front)
        draw.line((ix, iy + size, ix + size, iy + size), fill=edge, width=1)
        if amount > .68 and tone > .77:
            draw.line((ix, iy, ix + size - 1, iy), fill=(151, 244, 208), width=1)

    # Luz muy tenue para dar profundidad a la pantalla sin ocultar la trama.
    return image


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    poster = frame(3.35).filter(ImageFilter.GaussianBlur(.15))
    poster.save(OUT / "mosaico-dental.webp", "WEBP", quality=85, method=6)
    target = OUT / "mosaico-dental.mp4"
    command = [
        "ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pixel_format", "rgb24",
        "-video_size", f"{WIDTH}x{HEIGHT}", "-framerate", str(FPS), "-i", "-",
        "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "25", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", str(target),
    ]
    process = subprocess.Popen(command, stdin=subprocess.PIPE)
    assert process.stdin is not None
    for number in range(FPS * DURATION):
        process.stdin.write(frame(number / FPS).tobytes())
    process.stdin.close()
    if process.wait():
        raise RuntimeError("ffmpeg no pudo crear el video del mosaico")
    print(f"{len(cells)} piezas; {target.stat().st_size // 1024} KiB")


if __name__ == "__main__":
    main()
