#!/usr/bin/env python3
"""Draws the app icons using only the standard library. Run: python3 tools/make_icons.py"""
import pathlib
import struct
import zlib

LOAM = (35, 24, 17)
CLAY = (90, 61, 41)
SAND = (169, 138, 102)
POLLEN = (242, 182, 50)

HEX_CENTRE = (0.5, 0.42)
HEX_RADIUS = 0.33
PROJECT_DIR = pathlib.Path(__file__).resolve().parent.parent
ICONS = {
    PROJECT_DIR / "public" / "icon-192.png": 192,
    PROJECT_DIR / "public" / "icon-512.png": 512,
    PROJECT_DIR / "ios" / "SoilPassport" / "Assets.xcassets" / "AppIcon.appiconset" / "icon-1024.png": 1024,
}


def in_hexagon(x, y):
    dx, dy = abs(x - HEX_CENTRE[0]), abs(y - HEX_CENTRE[1])
    return dx <= HEX_RADIUS * 0.866 and dy <= HEX_RADIUS - dx * 0.577


def in_circle(x, y, cx, cy, radius):
    return (x - cx) ** 2 + (y - cy) ** 2 < radius ** 2


def in_leaf(x, y, tip_x, tip_y, base_x, base_y):
    """A leaf is the overlap of two circles passing through its tip and base."""
    mid_x, mid_y = (tip_x + base_x) / 2, (tip_y + base_y) / 2
    offset_x, offset_y = (tip_y - base_y) * 0.5, (base_x - tip_x) * 0.5
    half = ((tip_x - base_x) ** 2 + (tip_y - base_y) ** 2) ** 0.5 / 2
    radius = (half ** 2 + offset_x ** 2 + offset_y ** 2) ** 0.5
    return in_circle(x, y, mid_x + offset_x, mid_y + offset_y, radius) and in_circle(
        x, y, mid_x - offset_x, mid_y - offset_y, radius
    )


def colour_at(x, y):
    if y > 0.88:
        return SAND
    if y > 0.8:
        return CLAY
    on_stem = abs(x - 0.5) < 0.016 and 0.3 < y < 0.6
    on_plant = on_stem or in_leaf(x, y, 0.68, 0.28, 0.5, 0.42) or in_leaf(x, y, 0.32, 0.36, 0.5, 0.5)
    if in_hexagon(x, y):
        return LOAM if on_plant else POLLEN
    return LOAM


def png_chunk(tag, payload):
    body = tag + payload
    return struct.pack(">I", len(payload)) + body + struct.pack(">I", zlib.crc32(body))


def write_png(path, size):
    pixels = bytearray()
    for row in range(size):
        pixels.append(0)
        for column in range(size):
            pixels.extend(colour_at((column + 0.5) / size, (row + 0.5) / size))
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
        + png_chunk(b"IDAT", zlib.compress(bytes(pixels), 9))
        + png_chunk(b"IEND", b"")
    )


if __name__ == "__main__":
    for icon_path, icon_size in ICONS.items():
        write_png(icon_path, icon_size)
