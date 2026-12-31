"""Writes icon.png (512x512) using only the standard library."""
import math, struct, zlib
N = 512
rows = bytearray()
for y in range(N):
    rows.append(0)
    for x in range(N):
        c = (207, 157, 136)
        if 72 <= x < 440 and 72 <= y < 440:
            lx, ly = 150, 150
            c = (43, 19, 34)
            # light from the lamp, blocked by the square block's far side
            if not (x > 230 and y > 230) or abs(x - y) > (min(x, y) - 230) * .9 + 60:
                g = min(1, math.hypot(x - lx, y - ly) / 380)
                c = (255, int(206 + 14 * g), int(110 + 70 * g))
            if 230 <= x < 350 and 230 <= y < 350: c = (207, 157, 136)
            if math.hypot(x - lx, y - ly) < 34: c = (196, 98, 47)
            if math.hypot(x - lx, y - ly) < 26: c = (255, 250, 240)
        rows += bytes(c)
def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
open('icon.png', 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', N, N, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(bytes(rows), 9)) + chunk(b'IEND', b''))
