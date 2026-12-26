import base64
import struct
import zlib

SKY, FACADE, GLASS = (214, 226, 236), (236, 231, 222), (96, 125, 148)


def _chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def _pixel(across: float, down: float) -> tuple[int, int, int]:
    if not (0.15 < across < 0.85 and 0.2 < down < 0.95):
        return SKY
    window = (across * 10) % 1.4 < 0.7 and (down * 8) % 2 < 0.9
    return GLASS if window else FACADE


def facade_png(width: int, height: int) -> bytes:
    rows = {}
    for row in range(height):
        bucket = row * 200 // height
        if bucket not in rows:
            rows[bucket] = b"\0" + b"".join(bytes(_pixel(x / width, bucket / 200)) for x in range(width))
    lines = b"".join(rows[row * 200 // height] for row in range(height))
    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    body = _chunk(b"IHDR", header) + _chunk(b"IDAT", zlib.compress(lines, 6)) + _chunk(b"IEND", b"")
    return b"\x89PNG\r\n\x1a\n" + body


def facade_base64(width: int, height: int) -> str:
    return base64.b64encode(facade_png(width, height)).decode()
