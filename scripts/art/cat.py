"""Tally's cat, modelled as a soft vinyl toy: cream coat, gold stripes, gold collar, lime notebook charm.

`cat(pose)` builds it from scratch in the current scene. A pose is a dict; anything left out keeps its default.
"""
import math

from studio import BLUSH, GOLD, LIME, NAVY, PAPER, PEACH, WHITE, ball, box, fur, gold, group, material, melt, oval, ring, sticker, tube

DEFAULT = {
    "head": (0, 0, 0),  # pitch, roll, yaw in degrees
    "eyes": "open",  # open, happy, closed, wide
    "look": (0, 0),  # where the pupils' light sits, sideways and up
    "mouth": "smile",  # smile, open, small
    "left": "rest",  # the arm on the viewer's left: rest, up, wave, chin, hold, reach
    "right": "rest",
    "tail": "side",
    "sway": 0.0,  # how far the tail's tip leans, for the idle clip
    "sit": True,
}

# Shoulder to paw, for the arm on the viewer's right (+X). The other side mirrors it.
ARMS = {
    "rest": [(0.27, -0.20, 0.74), (0.33, -0.34, 0.52), (0.24, -0.42, 0.26), (0.21, -0.45, 0.13)],
    "up": [(0.30, -0.10, 0.74), (0.52, -0.16, 0.86), (0.70, -0.20, 1.08), (0.76, -0.22, 1.24)],
    "wave": [(0.30, -0.12, 0.74), (0.55, -0.22, 0.74), (0.74, -0.28, 0.94), (0.80, -0.30, 1.14)],
    "chin": [(0.29, -0.18, 0.72), (0.44, -0.44, 0.62), (0.34, -0.62, 0.76), (0.24, -0.66, 0.88)],
    "hold": [(0.29, -0.18, 0.72), (0.42, -0.42, 0.56), (0.32, -0.62, 0.50), (0.20, -0.70, 0.52)],
    "reach": [(0.29, -0.18, 0.72), (0.46, -0.42, 0.66), (0.50, -0.66, 0.70), (0.48, -0.80, 0.76)],
}


# The peach patch inside each ear, as (x, z): a leaf that follows the ear's own lean.
EAR_PATCH = [(0.385, 1.985), (0.47, 1.965), (0.565, 1.985), (0.612, 2.03), (0.622, 2.12), (0.612, 2.22), (0.592, 2.30), (0.565, 2.315), (0.520, 2.25), (0.455, 2.14), (0.395, 2.04)]


def ear(side, skin):
    """A rounded triangle with a peach inner side, set wide on the head."""
    x = 0.44 * side
    outer = tube([(x * 0.78, 0.02, 1.86), (x * 1.06, 0.0, 2.08), (x * 1.34, -0.01, 2.34), (x * 1.42, -0.01, 2.42)], [0.27, 0.215, 0.095, 0.05], skin, "ear")
    outer.scale = (1, 0.62, 1)
    return outer


def eye(side, kind, look, head):
    x, z = 0.262 * side, 1.545
    ink = material("ink", NAVY, rough=0.08, coat=1.0)
    if kind in ("happy", "closed"):
        lift = 0.055 if kind == "happy" else -0.045
        arc = [(x + 0.105 * t, -0.62 + 0.05 * abs(t), z + lift * (1 - t * t) - lift / 2) for t in (-1, -0.55, 0, 0.55, 1)]
        return [tube(arc, [0.018, 0.026, 0.028, 0.026, 0.018], ink, "eye")]
    grow = 1.12 if kind == "wide" else 1.0
    glint = material("glint", WHITE, rough=0.2, glow=1.6)
    return [
        ball((x, -0.565, z), (0.112 * grow, 0.075, 0.148 * grow), ink, (0, 0, 14 * side), "eye"),
        ball((x - 0.034 + look[0] * 0.03, -0.642, z + 0.058 + look[1] * 0.03), (0.036, 0.016, 0.044), glint, name="glint"),
        ball((x + 0.040 + look[0] * 0.03, -0.640, z - 0.052 + look[1] * 0.03), (0.017, 0.010, 0.020), glint, name="glint"),
    ]


def cat(pose=None):
    p = {**DEFAULT, **(pose or {})}
    skin = fur()
    stripe = material("stripe", GOLD, rough=0.62, sheen=0.2, soft=0.2)
    inner = material("inner-ear", PEACH, rough=0.7, soft=0.3)
    ink = material("ink-line", NAVY, rough=0.35)

    # Head: a wide egg with full cheeks, melted together with the ears.
    skull = [
        ball((0, 0, 1.56), (0.68, 0.58, 0.56), skin),
        ball((-0.33, -0.12, 1.40), (0.34, 0.38, 0.28), skin),
        ball((0.33, -0.12, 1.40), (0.34, 0.38, 0.28), skin),
        ball((0, -0.40, 1.38), (0.23, 0.20, 0.15), skin),
        ear(-1, skin),
        ear(1, skin),
    ]
    head = melt(skull, skin, voxel=0.024, smooth=16, name="head")
    face = [head]
    for side in (-1, 1):
        face.append(sticker(head, [(x * side, z) for x, z in EAR_PATCH], inner, 0.010, "inner-ear"))
        face.append(sticker(head, oval(0.445 * side, 1.345, 0.095, 0.058), material("blush", BLUSH, rough=0.75), 0.004, "blush"))
        face += eye(side, p["eyes"], p["look"], head)
        # Two short whisker marks on each cheek.
        for k, (dz, reach) in enumerate(((0.02, 0.13), (-0.055, 0.11))):
            face.append(sticker(head, oval(0.60 * side, 1.40 + dz * 1.2, reach / 2, 0.008, -8 * side * (1 - k * 2)), ink, 0.004, "whisker"))
    for x, top, bottom, width in ((0, 2.075, 1.83, 0.044), (-0.150, 2.045, 1.85, 0.036), (0.150, 2.045, 1.85, 0.036)):
        middle = (top + bottom) / 2
        face.append(sticker(head, oval(x, middle, width, (top - bottom) / 2, turn=-14 * (x > 0) + 14 * (x < 0)), stripe, 0.006, "stripe"))

    # Nose and mouth.
    face.append(ball((0, -0.604, 1.452), (0.036, 0.022, 0.024), material("nose", "#3a2a3c", rough=0.25, coat=0.6), name="nose"))
    if p["mouth"] == "open":
        # A wide open smile: flat along the top, round below, with the tongue in it.
        smile = [(-0.105, 0.0), (-0.05, -0.012), (0, -0.004), (0.05, -0.012), (0.105, 0.0)] + [(0.105 * math.cos(a), -0.125 * math.sin(a)) for a in (math.pi * k / 14 for k in range(1, 14))]
        face.append(sticker(head, [(x, 1.412 + z) for x, z in smile], material("mouth", "#8c2f3a", rough=0.5), 0.006, "mouth"))
        face.append(sticker(head, oval(0, 1.325, 0.056, 0.030), material("tongue", "#f58c8a", rough=0.4, coat=0.4), 0.009, "tongue"))
    else:
        w = 0.055 if p["mouth"] == "small" else 0.082
        for side in (-1, 1):
            face.append(tube([(0, -0.604, 1.422), (0.25 * w * side, -0.606, 1.388), (0.7 * w * side, -0.602, 1.380), (w * side, -0.592, 1.402)], [0.0085] * 4, ink, "mouth"))
    pitch, roll, yaw = p["head"]
    head_group = group(face, at=(0, 0, 1.12), turn=(pitch, roll, yaw), name="head-pivot")

    # Body, legs and arms in one skin.
    body = [ball((0, 0.02, 0.60), (0.40, 0.36, 0.46), skin), ball((0, 0.02, 0.36), (0.46, 0.42, 0.34), skin), ball((0, 0.0, 0.94), (0.27, 0.25, 0.20), skin)]
    for side in (-1, 1):
        if p["sit"]:
            body += [ball((0.33 * side, -0.06, 0.27), (0.24, 0.31, 0.25), skin), ball((0.35 * side, -0.38, 0.105), (0.145, 0.20, 0.105), skin)]
        else:
            body += [tube([(0.20 * side, 0, 0.42), (0.22 * side, 0, 0.22), (0.23 * side, -0.03, 0.07)], [0.18, 0.16, 0.15], skin), ball((0.23 * side, -0.11, 0.09), (0.155, 0.20, 0.09), skin)]
    paws = []
    for side, name in ((-1, "left"), (1, "right")):
        shape = ARMS[p[name]] if isinstance(p[name], str) else p[name]
        points = [(x * side, y, z) for x, y, z in shape]
        body.append(tube(points, [0.125, 0.112, 0.108, 0.105], skin, "arm"))
        body.append(ball(points[-1], (0.122, 0.118, 0.112), skin))
        if p[name] in ("up", "wave"):
            pad = material("pad", PEACH, rough=0.6, soft=0.2)
            x, y, z = points[-1]
            paws.append(ball((x, y - 0.108, z - 0.012), (0.044, 0.020, 0.036), pad))
            paws += [ball((x + dx, y - 0.100, z + dz), 0.019, pad) for dx, dz in ((-0.058, 0.038), (0, 0.062), (0.058, 0.038))]
    tails = {
        "side": [(0.18, 0.28, 0.22), (0.62, 0.34, 0.16), (0.86, 0.22, 0.42), (0.78, 0.18, 0.72), (0.90, 0.16, 0.90)],
        "up": [(0.10, 0.30, 0.24), (0.46, 0.44, 0.26), (0.74, 0.34, 0.58), (0.66, 0.28, 0.98), (0.80, 0.24, 1.18)],
        "wrap": [(0.18, 0.28, 0.16), (0.66, 0.20, 0.12), (0.72, -0.24, 0.12), (0.46, -0.52, 0.11), (0.16, -0.60, 0.11)],
    }
    # The base stays put and the tip leans the most.
    tail = [(x + p["sway"] * lean, y, z) for (x, y, z), lean in zip(tails[p["tail"]], (0, 0.05, 0.25, 0.7, 1.2))]
    body.append(tube(tail, [0.10, 0.108, 0.108, 0.106, 0.09], skin, "tail"))
    body.append(ball(tail[-1], 0.092, skin))
    torso = melt(body, skin, voxel=0.024, smooth=12, name="body")

    # Collar and the lime notebook charm.
    collar = ring((0, -0.015, 1.045), 0.285, 0.038, gold(), (6, 0, 0), (1.04, 0.98, 1), "collar")
    charm = [
        ring((0, -0.335, 0.975), 0.030, 0.009, gold(), (90, 0, 0)),
        box((0, -0.352, 0.880), (0.135, 0.040, 0.165), material("charm", LIME, rough=0.38, coat=0.5), bevel=0.014),
        box((0.004, -0.352, 0.880), (0.128, 0.026, 0.150), material("pages", PAPER, rough=0.8), bevel=0.004),
        box((-0.050, -0.354, 0.880), (0.016, 0.042, 0.167), material("spine", "#a8bd3a", rough=0.4), bevel=0.004),
    ]
    charm_group = group(charm, at=(0, -0.33, 0.98), turn=(-9, 7, 0), name="charm")
    return group([torso, collar, head_group, charm_group, *paws], at=(0, 0, 0), name="cat")


def blend(a, b, t):
    """An arm part of the way from one shape to another."""
    return [tuple(p + (q - p) * t for p, q in zip(u, v)) for u, v in zip(ARMS[a], ARMS[b])]
