"""Things the cat holds, and the small objects that stand for each category. All built from primitives, about 1 unit wide,
sitting on z = 0 and facing -Y, so any of them can be rendered alone or handed to the cat."""
import math

from studio import BLUSH, BOLT, CREAM, GOLD, GOLD_DEEP, LIME, NAVY, NAVY_SOFT, PAPER, PEACH, WHITE, ball, box, disc, gold, heart_outline, material, plate, put, ring, tube

CORAL, SKY, LEAF, PLUM, TEAL, WOOD = "#ee7f6a", "#6fa8e6", "#79b765", "#a48be0", "#35b3b6", "#c98a55"


def matte(color, rough=0.5, coat=0.15):
    return material("matte", color, rough=rough, coat=coat, soft=0.08)


def glossy(color):
    return material("glossy", color, rough=0.22, coat=0.8)


def coin(at=(0, 0, 0), radius=0.2, turn=(90, 0, 0)):
    """A thick coin with a raised rim and a peso-like double bar."""
    face = material("coin-face", "#eebc55", rough=0.32, metal=1.0)
    parts = [disc((0, 0, 0), radius, radius * 0.30, gold(), bevel=radius * 0.07), disc((0, 0, 0), radius * 0.80, radius * 0.335, face, bevel=radius * 0.02)]
    rim = gold(0.2)
    top = radius * 0.175
    parts += [box((-radius * 0.18, 0, top), (radius * 0.13, radius * 0.92, radius * 0.06), rim, bevel=radius * 0.02)]
    parts += [ring((radius * 0.04, radius * 0.20, top), radius * 0.235, radius * 0.055, rim)]
    parts += [box((-0.0 * radius, radius * k, top + radius * 0.02), (radius * 0.86, radius * 0.075, radius * 0.05), rim, bevel=radius * 0.015) for k in (0.28, 0.10)]
    return put(parts, at=(0, 0, 0), turn=turn, name="coin"), at


def place(pair):
    pivot, at = pair
    pivot.location = at
    return pivot


def notebook(at, turn=(0, 0, 0), scale=1.0, cover=LIME, opened=False):
    """The lime notebook: closed with a gold band, or open and half written."""
    skin, pages, line = matte(cover, 0.38, 0.4), matte(PAPER, 0.8, 0), matte("#a9b4cc", 0.8, 0)
    if opened:
        parts = []
        for side in (-1, 1):
            half = [box((0.245 * side, 0, 0), (0.49, 0.66, 0.025), skin, bevel=0.01), box((0.235 * side, 0, 0.032), (0.455, 0.61, 0.045), pages, bevel=0.012)]
            half += [box((0.235 * side, 0.20 - 0.095 * k, 0.057), (0.34 if k != 3 else 0.2, 0.012, 0.004), line, bevel=0) for k in range(5)]
            parts.append(put(half, turn=(0, -13 * side, 0), name="half"))
        return put(parts, at=at, turn=turn, scale=scale, name="notebook")
    parts = [box((0, 0, 0), (0.50, 0.10, 0.64), skin, bevel=0.03), box((0.012, 0, 0), (0.485, 0.074, 0.60), pages, bevel=0.01), box((-0.215, -0.002, 0), (0.05, 0.106, 0.642), matte("#a8bd3a", 0.4), bevel=0.012)]
    parts += [box((0.15, 0, 0), (0.035, 0.108, 0.645), gold(), bevel=0.008)]
    return put(parts, at=at, turn=turn, scale=scale, name="notebook")


def pencil(at, turn=(0, 0, 0), scale=1.0):
    parts = [disc((0, 0, 0), 0.035, 0.42, glossy(GOLD), bevel=0.004), disc((0, 0, 0.225), 0.037, 0.05, gold(), bevel=0.004), disc((0, 0, 0.27), 0.036, 0.06, matte(PEACH), bevel=0.012)]
    parts.append(tube([(0, 0, -0.205), (0, 0, -0.25), (0, 0, -0.30)], [0.034, 0.020, 0.004], matte("#f3d9ae", 0.7)))
    parts.append(tube([(0, 0, -0.275), (0, 0, -0.29), (0, 0, -0.305)], [0.012, 0.007, 0.002], matte(NAVY)))
    return put(parts, at=at, turn=turn, scale=scale, name="pencil")


def jar(at, fill=5, scale=1.0):
    """A glass savings jar with a gold lid ring and coins inside."""
    glass = material("glass", "#dcecff", rough=0.04, glass=1.0, coat=0.4)
    body = [disc((0, 0, 0.29), 0.30, 0.56, glass, bevel=0.09), ring((0, 0, 0.585), 0.245, 0.030, gold())]
    layout = [(-0.10, -0.06, 0.07, 12), (0.10, -0.04, 0.09, -14), (0.0, 0.08, 0.12, 8), (-0.09, -0.02, 0.19, -18), (0.09, -0.07, 0.21, 16), (0.02, 0.05, 0.27, -8), (-0.06, -0.05, 0.33, 20)]
    for x, y, z, lean in layout[:fill]:
        body.append(place(coin((x, y, z), 0.13, (lean, lean / 2, 0))))
    return put(body, at=at, scale=scale, name="jar")


def magnifier(at, turn=(0, 0, 0), scale=1.0):
    glass = material("lens", "#cfe4ff", rough=0.03, glass=1.0, coat=1.0)
    parts = [ring((0, 0, 0), 0.24, 0.036, gold(), (90, 0, 0)), disc((0, 0, 0), 0.23, 0.03, glass, (90, 0, 0), bevel=0.01), tube([(0.17, 0, -0.17), (0.28, 0, -0.28), (0.42, 0, -0.42)], [0.030, 0.044, 0.044], glossy(NAVY_SOFT))]
    return put(parts, at=at, turn=turn, scale=scale, name="magnifier")


def star(at, size=0.07, color=GOLD):
    """A soft four-point sparkle."""
    glow = material("sparkle", color, rough=0.3, glow=0.35)
    return put([ball((0, 0, 0), (size * 0.30, size * 0.22, size), glow), ball((0, 0, 0), (size, size * 0.22, size * 0.30), glow), ball((0, 0, 0), size * 0.36, glow)], at=at, name="sparkle")


def cards(at, turn=(0, 0, 0), scale=1.0):
    """One coin split into shares: a bill divided between people."""
    parts = [place(coin((-0.17, 0, 0.30), 0.21, (80, 0, 10))), place(coin((0.23, -0.05, 0.24), 0.17, (80, 0, -12)))]
    return put(parts, at=at, turn=turn, scale=scale, name="shares")


def calendar(at, turn=(0, 0, 0), scale=1.0):
    parts = [box((0, 0, 0.36), (0.72, 0.10, 0.70), matte(PAPER, 0.7, 0), bevel=0.03), box((0, -0.004, 0.62), (0.725, 0.108, 0.19), glossy(CORAL), bevel=0.03)]
    parts += [tube([(x, -0.03, 0.66), (x, -0.03, 0.79)], [0.022, 0.022], gold()) for x in (-0.19, 0.19)]
    parts += [box((-0.21 + 0.14 * c, -0.052, 0.42 - 0.125 * r), (0.085, 0.014, 0.075), glossy(GOLD) if (c, r) == (2, 1) else matte("#c9d2e4", 0.8, 0), bevel=0.01) for r in range(3) for c in range(4)]
    return put(parts, at=at, turn=turn, scale=scale, name="calendar")


def safe_box(at, scale=1.0):
    """A small keepsake chest with a gold lock: the backup."""
    body = matte(NAVY_SOFT, 0.4, 0.4)
    parts = [box((0, 0, 0.17), (0.62, 0.42, 0.34), body, bevel=0.05), box((0, 0, 0.395), (0.66, 0.46, 0.12), body, bevel=0.05), box((0, -0.005, 0.335), (0.665, 0.455, 0.03), gold(), bevel=0.01), box((0, -0.225, 0.31), (0.13, 0.05, 0.15), gold(), bevel=0.02), disc((0, -0.255, 0.32), 0.022, 0.012, matte(NAVY), (90, 0, 0), bevel=0)]
    parts += [box((0.22 * s, 0, 0.20), (0.05, 0.435, 0.38), gold(), bevel=0.012) for s in (-1, 1)]
    return put(parts, at=at, scale=scale, name="chest")


def receipt(at, turn=(0, 0, 0), scale=1.0, bolt=True):
    paper, line = matte(PAPER, 0.75, 0), matte("#9fb0cf", 0.8, 0)
    parts = [box((0, 0, 0.44), (0.56, 0.05, 0.78), paper, bevel=0.012)]
    parts += [tube([(-0.245 + 0.098 * k, 0, 0.055), (-0.196 + 0.098 * k, 0, 0.02), (-0.147 + 0.098 * k, 0, 0.055)], [0.03, 0.026, 0.03], paper) for k in range(5)]
    parts += [box((dx, -0.03, z), (w, 0.012, 0.034), line, bevel=0.005) for dx, z, w in ((-0.05, 0.40, 0.32), (-0.05, 0.31, 0.32), (-0.10, 0.22, 0.22))]
    parts.append(box((0.17, -0.03, 0.22), (0.09, 0.014, 0.045), gold(), bevel=0.006))
    if bolt:
        parts.append(put([plate([(x * 0.34, z * 0.34) for x, z in BOLT], 0.06, glossy(PLUM), 0.012)], at=(0, -0.055, 0.635), name="bolt"))
    return put(parts, at=at, turn=turn, scale=scale, name="receipt")


# ---- One object per category ----------------------------------------------------------------------------------------


def food():
    """A rice bowl with an egg, greens and steam-free chopsticks."""
    bowl = glossy("#e98a4b")
    parts = [ball((0, 0, 0.34), (0.50, 0.50, 0.36), bowl), box((0, 0, 0.62), (1.2, 1.2, 0.50), bowl, bevel=0)]
    cut = parts.pop()
    dish = parts[0]
    trim = dish.modifiers.new("cut", "BOOLEAN")
    trim.operation, trim.object, trim.solver = "DIFFERENCE", cut, "EXACT"
    cut.hide_render = True
    parts += [ring((0, 0, 0.37), 0.485, 0.028, glossy("#f3a467")), disc((0, 0, 0.035), 0.22, 0.07, glossy("#d0702f"), bevel=0.02)]
    rice = material("rice", "#fffaf0", rough=0.75, soft=0.3)
    parts.append(ball((0, 0, 0.34), (0.45, 0.45, 0.22), rice))
    parts += [ball((0.19 * math.cos(a) * r, 0.19 * math.sin(a) * r, 0.545 - 0.05 * r * r), (0.05, 0.03, 0.028), rice, (0, 0, math.degrees(a) * 2)) for r in (0.6, 1.3, 1.9) for a in [k * 1.05 + r for k in range(6)]]
    parts += [ball((-0.12, -0.20, 0.52), (0.19, 0.17, 0.045), material("egg", WHITE, rough=0.3, soft=0.2), (18, -8, 0)), ball((-0.12, -0.225, 0.565), (0.085, 0.080, 0.05), glossy("#ffc23d"))]
    parts += [ball((0.20, -0.13, 0.53), (0.12, 0.05, 0.05), matte(LEAF), (0, 20, k)) for k in (-30, 15, 60)]
    for dx in (0, 0.09):
        parts.append(tube([(0.18 + dx, 0.16, 0.42), (0.36 + dx, 0.22, 0.72), (0.54 + dx, 0.28, 1.02)], [0.018, 0.021, 0.025], matte(WOOD)))
    return parts


def bills():
    return [receipt((0, 0, 0.05), (0, -7, 0), 1.12)]


def groceries():
    """A paper bag with bread, greens and a carrot peeking out."""
    bag = matte("#d9a566", 0.75, 0)
    parts = [box((0, 0, 0.33), (0.66, 0.44, 0.66), bag, bevel=0.025), box((0, 0, 0.655), (0.69, 0.47, 0.06), matte("#c8925a", 0.75, 0), bevel=0.02)]
    parts += [ball((-0.03, -0.228, 0.33), (0.15, 0.02, 0.15), matte(LEAF, 0.6)), tube([(-0.03, -0.25, 0.24), (-0.03, -0.25, 0.42)], [0.010, 0.010], matte(CREAM, 0.6))]
    parts += [ball((0.19, 0.04, 0.80), (0.095, 0.10, 0.32), matte("#e3a65a", 0.6), (0, 14, 0))]
    parts += [ball((-0.16 + dx, dy, 0.80 + dz), r, matte(c, 0.6)) for dx, dy, dz, r, c in ((0, 0, 0, 0.15, LEAF), (-0.09, -0.05, 0.07, 0.11, "#8cc877"), (0.09, -0.04, 0.09, 0.12, "#69a856"), (0, 0.06, 0.13, 0.12, "#8cc877"))]
    parts += [tube([(0.03, -0.12, 0.62), (0.03, -0.14, 0.78), (0.05, -0.15, 0.94)], [0.03, 0.055, 0.062], matte("#f08a3c", 0.5))]
    parts += [ball((0.05 + d, -0.15, 1.02), (0.022, 0.022, 0.085), matte(LEAF), (0, 25 * s, 0)) for d, s in ((-0.04, -1), (0, 0), (0.04, 1))]
    return parts


def transport():
    """A jeepney, seen from the front corner."""
    body, chrome, glass, tyre = glossy(SKY), material("chrome", "#e8edf5", rough=0.16, metal=1.0), material("window", "#1d2f55", rough=0.08, coat=1.0), matte("#1b2233", 0.7, 0)
    parts = [box((0.10, 0, 0.42), (1.02, 0.46, 0.26), body, bevel=0.05), box((-0.52, 0, 0.36), (0.34, 0.40, 0.20), body, bevel=0.05), box((0.12, 0, 0.785), (1.02, 0.50, 0.06), glossy("#f4c451"), bevel=0.028)]
    parts += [box((0.12, 0, 0.74), (0.96, 0.46, 0.03), glossy(CORAL), bevel=0.01), box((0.10, 0, 0.62), (0.98, 0.40, 0.18), glass, bevel=0.02)]
    parts += [box((x, y, 0.64), (0.035, 0.03, 0.26), body, bevel=0.01) for x in (-0.38, -0.12, 0.14, 0.40, 0.60) for y in (-0.215, 0.215)]
    parts += [box((0.10, -0.236, 0.44), (0.98, 0.012, 0.05), glossy(CORAL), bevel=0.004), box((0.10, -0.236, 0.36), (0.98, 0.012, 0.035), glossy("#f4c451"), bevel=0.004)]
    parts += [box((-0.695, 0, 0.36), (0.03, 0.30, 0.15), chrome, bevel=0.01), box((-0.72, 0, 0.245), (0.05, 0.46, 0.05), chrome, bevel=0.02)]
    parts += [box((-0.712, y, 0.36), (0.012, 0.012, 0.13), body, bevel=0) for y in (-0.10, -0.05, 0, 0.05, 0.10)]
    parts += [ball((-0.70, y, 0.40), (0.03, 0.05, 0.05), material("lamp", "#fff3c4", rough=0.1, glow=0.6)) for y in (-0.19, 0.19)]
    parts += [box((-0.40, 0, 0.88), (0.05, 0.36, 0.11), glossy(PAPER), bevel=0.02), box((-0.43, 0, 0.88), (0.01, 0.24, 0.03), matte(CORAL), bevel=0)]
    for x in (-0.44, 0.40):
        for y in (-0.22, 0.22):
            parts += [disc((x, y, 0.17), 0.165, 0.10, tyre, (90, 0, 0), 0.03), disc((x, y * 1.14, 0.17), 0.085, 0.07, chrome, (90, 0, 0), 0.015)]
    return [put(parts, turn=(0, 0, 38), name="jeepney")]


def shopping():
    bag, trim = glossy("#de7fab"), gold()
    parts = [box((0, 0, 0.36), (0.72, 0.34, 0.72), bag, bevel=0.03), box((0, -0.004, 0.70), (0.725, 0.345, 0.035), glossy("#c9628f"), bevel=0.01)]
    for y in (-0.185, 0.185):
        parts.append(tube([(-0.17, y, 0.62), (-0.18, y, 0.92), (0, y, 1.08), (0.18, y, 0.92), (0.17, y, 0.62)], [0.020] * 5, trim))
    parts += [ball((x, -0.18, 0.62), 0.028, trim) for x in (-0.17, 0.17)]
    parts.append(put([plate(heart_outline(0.26), 0.05, glossy(PAPER), 0.016)], at=(0, -0.175, 0.36), name="heart"))
    return [put(parts, turn=(0, 0, 14), name="bag")]


def leisure():
    """A game pad."""
    shell, dark = glossy("#e0bd3c"), matte(NAVY, 0.4)
    parts = [box((0, 0, 0.50), (0.74, 0.22, 0.42), shell, bevel=0.10)]
    parts += [ball((0.40 * s, -0.01, 0.40), (0.21, 0.14, 0.30), shell, (0, -20 * s, 0)) for s in (-1, 1)]
    parts += [box((-0.24, -0.125, 0.55), size, dark, bevel=0.012) for size in ((0.18, 0.05, 0.062), (0.062, 0.05, 0.18))]
    parts += [ball((0.25 + dx, -0.125, 0.55 + dz), (0.038, 0.03, 0.038), glossy(c)) for dx, dz, c in ((0, 0.07, CORAL), (0.07, 0, SKY), (-0.07, 0, LEAF), (0, -0.07, "#de7fab"))]
    for x in (-0.12, 0.12):
        parts += [disc((x, -0.12, 0.38), 0.068, 0.06, dark, (90, 0, 0), 0.012), ball((x, -0.17, 0.38), (0.052, 0.03, 0.052), matte(NAVY_SOFT, 0.45))]
    return [put(parts, turn=(-8, 0, 10), name="pad")]


def health():
    """A heart with a capsule in front."""
    parts = [tube([(0, 0, -0.24), (0, 0, -0.12), (0, 0, 0)], [0.165, 0.165, 0.165], glossy(TEAL)), ball((0, 0, -0.24), 0.165, glossy(TEAL)), tube([(0, 0, 0), (0, 0, 0.12), (0, 0, 0.24)], [0.163] * 3, glossy(PAPER)), ball((0, 0, 0.24), 0.163, glossy(PAPER)), ring((0, 0, 0), 0.160, 0.010, glossy("#1f8f92"))]
    pill = put(parts, at=(0.24, -0.20, 0.36), turn=(0, 38, 0), scale=0.82, name="pill")
    heart = put([plate(heart_outline(0.92), 0.26, glossy(CORAL), 0.11)], at=(-0.10, 0.08, 0.52), turn=(0, -8, 12), name="heart")
    return [pill, heart]


def other():
    """A parcel with a gold ribbon."""
    card = matte("#c79a68", 0.7, 0)
    parts = [box((0, 0, 0.32), (0.76, 0.62, 0.58), card, bevel=0.03), box((0, 0, 0.32), (0.13, 0.632, 0.592), gold(), bevel=0.01), box((0, 0, 0.32), (0.772, 0.13, 0.592), gold(), bevel=0.01)]
    parts += [ring((0.13 * s, 0, 0.68), 0.10, 0.028, gold(), (90, 0, 0), (1.25, 0.8, 1)) for s in (-1, 1)] + [ball((0, 0, 0.64), 0.055, gold())]
    return [put(parts, turn=(0, 0, 32), name="parcel")]


def income():
    """Stacked coins with one standing in front."""
    parts = [place(coin((x, y, 0.045 + 0.082 * k), 0.27, (0, 0, 37 * k))) for x, y, n in ((-0.22, 0.10, 4), (0.30, 0.14, 7)) for k in range(n)]
    parts.append(place(coin((0.02, -0.26, 0.29), 0.29, (82, 0, -8))))
    return parts


def savings():
    return [jar((0, 0, 0.02), 7, 1.55)]


CATEGORIES = {"food": food, "bills": bills, "groceries": groceries, "transport": transport, "shopping": shopping, "leisure": leisure, "health": health, "other": other, "income": income, "savings": savings}

__all__ = ["BLUSH", "CATEGORIES", "GOLD_DEEP", "coin", "jar", "magnifier", "notebook", "pencil", "place", "receipt", "safe_box", "star"]
