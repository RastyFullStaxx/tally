"""Objects to choose from for a category of your own or something you're saving for. Same rules as the ones in props.py:
primitives only, about 1 unit wide, on z = 0, facing -Y."""
import math

import bpy

from props import CORAL, LEAF, PLUM, SKY, TEAL, WOOD, glossy, matte
from studio import CREAM, GOLD, NAVY, NAVY_SOFT, PAPER, PEACH, ball, box, disc, gold, heart_outline, material, plate, put, ring, tube

PINK, STEEL = "#de7fab", "#dfe6f2"


def steel(rough=0.2):
    return material("steel", STEEL, rough=rough, metal=1.0)


def screen(color="#1d2f55"):
    return material("screen", color, rough=0.08, coat=1.0)


def hollow(dish, cut):
    """Cuts one shape out of another and hides the cutter."""
    trim = dish.modifiers.new("cut", "BOOLEAN")
    trim.operation, trim.object, trim.solver = "DIFFERENCE", cut, "EXACT"
    cut.hide_render = True
    return dish


def pets():
    """A paw print on a round tag, and a bone."""
    tag = [disc((0, 0, 0), 0.47, 0.13, glossy("#7fb7ea"), (90, 0, 0), 0.05), ring((0, 0, 0.53), 0.075, 0.026, gold(), (90, 0, 0))]
    pad = glossy(PAPER)
    tag += [ball((0, -0.07, -0.10), (0.19, 0.06, 0.155), pad)] + [ball((x, -0.07, z), (r, 0.05, r * 1.25), pad) for x, z, r in ((-0.25, 0.05, 0.070), (-0.095, 0.185, 0.078), (0.095, 0.185, 0.078), (0.25, 0.05, 0.070))]
    bone = [tube([(-0.24, 0, 0), (0, 0, 0), (0.24, 0, 0)], [0.06] * 3, matte(CREAM, 0.6))] + [ball((x, 0, z), 0.085, matte(CREAM, 0.6)) for x in (-0.27, 0.27) for z in (-0.06, 0.06)]
    return [put(tag, at=(-0.04, 0.08, 0.52), turn=(0, 0, 10), name="tag"), put(bone, at=(0.24, -0.26, 0.12), turn=(0, -16, -8), name="bone")]


def baby():
    """A feeding bottle."""
    glass = material("glass", "#e6f3ff", rough=0.05, glass=0.75, coat=0.5)
    milk = material("milk", "#fffaf0", rough=0.5, soft=0.3)
    parts = [disc((0, 0, 0.33), 0.27, 0.62, glass, bevel=0.09), disc((0, 0, 0.25), 0.235, 0.42, milk, bevel=0.07), disc((0, 0, 0.695), 0.24, 0.13, glossy(SKY), bevel=0.035)]
    parts += [ball((0, 0, 0.77), (0.17, 0.17, 0.09), matte(PEACH, 0.45, 0.3)), tube([(0, 0, 0.80), (0, 0, 0.90), (0, 0, 0.98)], [0.075, 0.062, 0.045], matte(PEACH, 0.45, 0.3)), ball((0, 0, 0.985), 0.050, matte(PEACH, 0.45, 0.3))]
    parts += [box((0.09, -0.262, 0.16 + 0.10 * k), (0.12 if k % 2 else 0.08, 0.02, 0.018), glossy(SKY), bevel=0.004) for k in range(4)]
    parts.append(put([plate(heart_outline(0.17), 0.03, glossy(CORAL), 0.01)], at=(-0.09, -0.272, 0.32), name="heart"))
    return [put(parts, turn=(0, 11, 0), name="bottle")]


def school():
    """A graduation cap on two books."""
    parts = []
    for z, color, turn, wide in ((0.09, CORAL, 6, 0.86), (0.26, TEAL, -9, 0.78)):
        parts.append(put([box((0, 0, 0.065), (wide, 0.60, 0.018), glossy(color), bevel=0.008), box((0, 0, -0.065), (wide, 0.60, 0.018), glossy(color), bevel=0.008), box((-wide / 2 + 0.012, 0, 0), (0.026, 0.60, 0.148), glossy(color), bevel=0.012), box((0.012, 0, 0), (wide - 0.05, 0.56, 0.112), matte(PAPER, 0.8, 0), bevel=0.004)], at=(0, 0, z), turn=(0, 0, turn), name="book"))
    cap = [disc((0, 0, -0.10), 0.225, 0.20, matte(NAVY_SOFT, 0.5), bevel=0.03), box((0, 0, 0.015), (0.68, 0.68, 0.035), matte("#2f4676", 0.45), (0, 0, 45), 0.012), ball((0, 0, 0.045), 0.032, gold())]
    cap += [tube([(0, 0, 0.045), (0.20, -0.17, 0.05), (0.345, -0.30, 0.035), (0.355, -0.31, -0.12)], [0.011] * 4, gold()), tube([(0.355, -0.31, -0.11), (0.355, -0.31, -0.18), (0.355, -0.31, -0.25)], [0.018, 0.032, 0.040], gold(0.35))]
    return [*parts, put(cap, at=(0, 0.02, 0.60), turn=(9, -6, 0), name="cap")]


def home():
    """A small house with a lit window."""
    wall, roof = matte("#fff1d6", 0.6), glossy(CORAL)
    parts = [box((0, 0, 0.30), (0.74, 0.56, 0.58), wall, bevel=0.025)]
    parts.append(put([plate([(-0.37, 0), (0, 0.33), (0.37, 0)], 0.56, wall, 0.01)], at=(0, 0, 0.575), name="gable"))
    parts += [box((0.232 * s, 0, 0.755), (0.62, 0.72, 0.075), roof, (0, 41.5 * s, 0), 0.03) for s in (-1, 1)]
    parts += [box((0.23, 0.10, 0.90), (0.12, 0.13, 0.26), matte("#d06a57", 0.6), bevel=0.015)]
    parts += [box((-0.15, -0.285, 0.20), (0.20, 0.035, 0.38), glossy(TEAL), bevel=0.02), ball((-0.085, -0.31, 0.20), 0.018, gold())]
    glow = material("window-light", "#ffd884", rough=0.2, glow=0.55)
    parts += [box((0.16, -0.285, 0.33), (0.21, 0.03, 0.21), glow, bevel=0.015), box((0.16, -0.302, 0.33), (0.02, 0.012, 0.21), glossy(PAPER), bevel=0.003), box((0.16, -0.302, 0.33), (0.21, 0.012, 0.02), glossy(PAPER), bevel=0.003), box((0.16, -0.31, 0.215), (0.26, 0.06, 0.03), glossy(PAPER), bevel=0.008)]
    parts += [ball((x, -0.30, 0.055), r, matte(LEAF, 0.7)) for x, r in ((0.10, 0.075), (0.22, 0.09), (0.33, 0.07))]
    return [put(parts, turn=(0, 0, 24), name="house")]


def giving():
    """An envelope with a heart on its seal: money sent home, tithes, ampao."""
    skin, inside = glossy("#e98f7d"), matte("#c96a58", 0.6)
    parts = [box((0, 0, 0), (0.92, 0.10, 0.62), skin, bevel=0.035)]
    parts.append(put([plate([(-0.44, 0.29), (0.44, 0.29), (0.05, -0.05), (-0.05, -0.05)], 0.045, inside, 0.018)], at=(0, -0.052, 0), name="flap"))
    parts.append(put([plate([(-0.425, 0.285), (0.425, 0.285), (0.045, -0.02), (-0.045, -0.02)], 0.05, glossy("#f0a392"), 0.02)], at=(0, -0.062, 0.005), name="flap-top"))
    parts += [disc((0, -0.10, 0.0), 0.125, 0.05, gold(), (90, 0, 0), 0.018), put([plate(heart_outline(0.13), 0.04, glossy(PAPER), 0.012)], at=(0, -0.135, 0.0), name="heart")]
    note = [box((0, 0, 0), (0.74, 0.03, 0.40), matte("#8cc877", 0.6), bevel=0.01), disc((0, -0.018, 0.05), 0.08, 0.012, matte("#d9efcf", 0.6), (90, 0, 0), 0.003)]
    return [put([*parts, put(note, at=(0.03, 0.02, 0.27), turn=(0, 5, 0), name="note")], at=(0, 0, 0.40), turn=(-6, -8, 12), name="envelope")]


def care():
    """A pump bottle and a comb."""
    body = glossy("#c79be0")
    parts = [disc((0, 0, 0.30), 0.23, 0.58, body, bevel=0.07), disc((0, 0, 0.62), 0.10, 0.10, gold(), bevel=0.02), tube([(0, 0, 0.66), (0, 0, 0.74), (0, 0, 0.82)], [0.032] * 3, glossy(PAPER)), box((-0.07, 0, 0.845), (0.30, 0.12, 0.065), glossy(PAPER), bevel=0.03)]
    parts += [box((0, -0.222, 0.29), (0.25, 0.03, 0.26), glossy(PAPER), bevel=0.02), put([plate(heart_outline(0.13), 0.02, glossy(PINK), 0.006)], at=(0, -0.245, 0.30), name="heart")]
    comb = [box((0, 0, 0.17), (0.62, 0.05, 0.11), glossy(GOLD), bevel=0.03)] + [box((-0.27 + 0.06 * k, 0, 0.03), (0.030, 0.038, 0.24), glossy(GOLD), bevel=0.010) for k in range(10)]
    return [put(parts, at=(-0.14, 0.06, 0), turn=(0, 0, 14), name="pump"), put(comb, at=(0.26, -0.26, 0.30), turn=(0, 62, -8), scale=0.95, name="comb")]


def coffee():
    """A takeaway cup."""
    paper = matte("#fff4e0", 0.6)
    parts = [tube([(0, 0, 0.02), (0, 0, 0.36), (0, 0, 0.74)], [0.205, 0.245, 0.285], paper), tube([(0, 0, 0.20), (0, 0, 0.36), (0, 0, 0.54)], [0.234, 0.254, 0.274], matte("#b57b46", 0.75, 0))]
    parts += [disc((0, 0, 0.775), 0.315, 0.075, glossy("#6b4226"), bevel=0.025), disc((0, 0, 0.835), 0.265, 0.07, glossy("#6b4226"), bevel=0.025), box((0, -0.15, 0.874), (0.10, 0.045, 0.012), matte("#3f2412", 0.6), bevel=0.005)]
    parts.append(put([ball((0, 0, 0), (0.075, 0.03, 0.105), glossy("#6b4226"), (0, 24, 0)), tube([(0.035, -0.028, 0.085), (-0.012, -0.034, 0), (-0.035, -0.028, -0.085)], [0.009] * 3, matte("#3f2412"))], at=(0, -0.262, 0.37), name="bean"))
    return [put(parts, turn=(0, 7, 0), name="cup")]


def travel():
    """A cabin case with stickers."""
    shell, trim = glossy("#4fb7b0"), matte("#2f8d88", 0.5)
    parts = [box((0, 0, 0.45), (0.64, 0.32, 0.74), shell, bevel=0.075)] + [box((x, -0.158, 0.45), (0.035, 0.02, 0.58), trim, bevel=0.008) for x in (-0.20, -0.07, 0.07, 0.20)]
    parts += [box((0, 0, 0.45), (0.65, 0.03, 0.75), trim, bevel=0.012)]
    parts += [tube([(x, 0.05, 0.80), (x, 0.05, 1.10)], [0.020, 0.020], steel()) for x in (-0.13, 0.13)] + [tube([(-0.16, 0.05, 1.11), (0, 0.05, 1.115), (0.16, 0.05, 1.11)], [0.036] * 3, matte(NAVY_SOFT, 0.45))]
    parts += [ball((x, y, 0.055), (0.05, 0.035, 0.055), matte(NAVY, 0.6)) for x in (-0.24, 0.24) for y in (-0.10, 0.10)]
    parts += [disc((0.13, -0.175, 0.60), 0.095, 0.015, glossy(GOLD), (90, 0, 0), 0.004), put([plate(heart_outline(0.17), 0.018, glossy(CORAL), 0.004)], at=(-0.14, -0.178, 0.32), turn=(0, 14, 0), name="heart")]
    return [put(parts, turn=(0, 0, 24), name="case")]


def fitness():
    """A dumbbell."""
    parts = [tube([(-0.30, 0, 0), (0, 0, 0), (0.30, 0, 0)], [0.05] * 3, steel(0.3))]
    for s in (-1, 1):
        parts += [disc((0.27 * s, 0, 0), 0.30, 0.13, glossy(CORAL), (0, 90, 0), 0.045), disc((0.40 * s, 0, 0), 0.225, 0.11, glossy("#d95f4b"), (0, 90, 0), 0.04), disc((0.475 * s, 0, 0), 0.07, 0.06, steel(), (0, 90, 0), 0.015)]
    return [put(parts, at=(0, 0, 0.40), turn=(0, -20, 28), scale=1.05, name="dumbbell")]


def phone():
    """A phone with a message on it."""
    parts = [box((0, 0, 0.50), (0.52, 0.085, 1.0), glossy(PLUM), bevel=0.04), box((0, -0.041, 0.50), (0.445, 0.012, 0.925), screen("#2a4a86"), bevel=0.005), disc((0, -0.049, 0.915), 0.020, 0.006, matte(NAVY), (90, 0, 0), 0)]
    parts += [box((-0.05, -0.050, 0.70), (0.27, 0.022, 0.13), glossy(PAPER), bevel=0.010), box((0.05, -0.050, 0.52), (0.27, 0.022, 0.13), glossy("#8fd3a6"), bevel=0.010), box((-0.09, -0.050, 0.37), (0.19, 0.022, 0.09), glossy(PAPER), bevel=0.010)]
    parts += [box((dx, -0.064, z), (w, 0.004, 0.018), matte("#9fb0cf", 0.8, 0), bevel=0) for dx, z, w in ((-0.07, 0.722, 0.18), (-0.10, 0.68, 0.12))]
    parts += [box((0, -0.046, 0.14), (0.15, 0.008, 0.014), matte(PAPER), bevel=0.003)]
    return [put(parts, turn=(-6, -9, 16), name="phone")]


def laptop():
    """An open laptop."""
    skin = material("aluminium", "#cfd8e8", rough=0.32, metal=0.85)
    base = [box((0, 0, 0.035), (1.0, 0.66, 0.05), skin, bevel=0.02), box((0, 0.07, 0.063), (0.86, 0.32, 0.008), matte("#2b3a5c", 0.6), bevel=0.003), box((0, -0.21, 0.063), (0.28, 0.17, 0.006), matte("#b4c0d6", 0.5), bevel=0.003)]
    base += [box((-0.385 + 0.0855 * c, 0.18 - 0.074 * r, 0.070), (0.070, 0.058, 0.012), matte("#4a5d8a", 0.6), bevel=0.004) for r in range(4) for c in range(10)]
    lid = [box((0, 0, 0.33), (1.0, 0.035, 0.66), skin, bevel=0.016), box((0, -0.019, 0.34), (0.93, 0.008, 0.58), screen("#223b70"), bevel=0.003)]
    lid += [box((-0.26 + 0.17 * k, -0.026, 0.13 + h / 2), (0.105, 0.012, h), material(f"bar{k}", c, rough=0.4, glow=0.25), bevel=0.012) for k, (h, c) in enumerate(((0.14, SKY), (0.24, TEAL), (0.19, GOLD), (0.34, CORAL)))]
    return [put([*base, put(lid, at=(0, 0.32, 0.05), turn=(-16, 0, 0), name="lid")], at=(0, 0, 0.10), turn=(0, 0, 20), name="laptop")]


def clothes():
    """A folded-flat tee on a hanger."""
    cloth = matte("#6fa8e6", 0.7, 0)
    outline = [(-0.16, 0.36), (-0.30, 0.33), (-0.56, 0.12), (-0.42, -0.07), (-0.29, 0.03), (-0.29, -0.46), (0.29, -0.46), (0.29, 0.03), (0.42, -0.07), (0.56, 0.12), (0.30, 0.33), (0.16, 0.36), (0.08, 0.285), (0, 0.262), (-0.08, 0.285)]
    parts = [plate(outline, 0.17, cloth, 0.045), ring((0, 0, 0.335), 0.118, 0.022, matte("#4d86c6", 0.6), (90, 0, 0), (1.15, 1, 0.75))]
    parts += [put([plate(heart_outline(0.19), 0.03, glossy(PAPER), 0.010)], at=(0.12, -0.092, 0.08), name="heart")]
    parts += [tube([(0, 0.01, 0.36), (0, 0.01, 0.50), (0.09, 0.01, 0.56), (0.07, 0.01, 0.66), (-0.05, 0.01, 0.64)], [0.017] * 5, gold())]
    return [put(parts, at=(0, 0, 0.50), turn=(-3, 0, 14), name="tee")]


def music():
    """Headphones."""
    band = glossy("#8e79dd")
    parts = [tube([(-0.38, 0, 0.36), (-0.41, 0, 0.72), (-0.22, 0, 1.0), (0, 0, 1.04), (0.22, 0, 1.0), (0.41, 0, 0.72), (0.38, 0, 0.36)], [0.040, 0.044, 0.052, 0.055, 0.052, 0.044, 0.040], band), tube([(-0.25, 0, 0.93), (0, 0, 0.985), (0.25, 0, 0.93)], [0.05, 0.062, 0.05], matte("#4f3f9b", 0.7, 0))]
    for s in (-1, 1):
        parts += [disc((0.385 * s, 0, 0.33), 0.225, 0.15, band, (0, 90, 0), 0.05), disc((0.29 * s, 0, 0.33), 0.205, 0.12, matte("#4f3f9b", 0.75, 0), (0, 90, 0), 0.055), disc((0.462 * s, 0, 0.33), 0.12, 0.03, gold(), (0, 90, 0), 0.01)]
    return [put(parts, turn=(-6, 0, 30), name="headphones")]


def work():
    """A briefcase."""
    skin, dark = glossy("#b67a45"), matte("#8a5529", 0.55)
    parts = [box((0, 0, 0.34), (0.98, 0.32, 0.62), skin, bevel=0.06), box((0, 0, 0.44), (0.99, 0.335, 0.035), dark, bevel=0.01), box((0, -0.165, 0.43), (0.15, 0.04, 0.13), gold(), bevel=0.02)]
    parts += [box((0.33 * s, -0.004, 0.34), (0.075, 0.335, 0.632), dark, bevel=0.02) for s in (-1, 1)]
    parts += [tube([(-0.17, 0, 0.64), (-0.17, 0, 0.80), (0, 0, 0.83), (0.17, 0, 0.80), (0.17, 0, 0.64)], [0.034] * 5, dark)]
    return [put(parts, turn=(0, 0, 20), name="briefcase")]


def plant():
    """A leafy plant in a pot."""
    pot = matte("#df8758", 0.6)
    parts = [tube([(0, 0, 0.02), (0, 0, 0.18), (0, 0, 0.38)], [0.20, 0.25, 0.29], pot), disc((0, 0, 0.385), 0.325, 0.085, pot, bevel=0.025), disc((0, 0, 0.425), 0.27, 0.02, matte("#5b3a24", 0.9, 0), bevel=0)]
    for k, (lean, size, color) in enumerate(((0, 1.0, LEAF), (34, 0.86, "#8cc877"), (-34, 0.90, "#69a856"), (58, 0.62, "#69a856"), (-58, 0.64, "#8cc877"))):
        leaf = [ball((0, 0, 0.36), (0.125, 0.035, 0.30), matte(color, 0.5, 0.3)), tube([(0, 0, 0), (0, 0, 0.18), (0, 0, 0.60)], [0.018, 0.016, 0.006], matte("#4f8a40", 0.6))]
        parts.append(put(leaf, at=(0.012 * lean / 10, 0.03 * (k % 2) - 0.05 * (k > 2), 0.41), turn=(0, lean, 12 * (k - 2)), scale=size * 0.95, name="leaf"))
    return parts


def cake():
    """A slice of a party: a small cake with one candle."""
    cream, sponge = material("icing", "#fff3ea", rough=0.45, soft=0.3), glossy(PINK)
    parts = [disc((0, 0, 0.045), 0.50, 0.05, steel(0.3), bevel=0.02), disc((0, 0, 0.22), 0.40, 0.32, sponge, bevel=0.035), disc((0, 0, 0.385), 0.415, 0.10, cream, bevel=0.045)]
    parts += [ball((0.375 * math.cos(a), 0.375 * math.sin(a), 0.345 - 0.05 * (k % 3)), (0.062, 0.062, 0.085 + 0.02 * (k % 2)), cream) for k, a in ((k, k * math.pi / 9) for k in range(18))]
    parts += [ball((0.27 * math.cos(a), 0.27 * math.sin(a), 0.475), 0.052, glossy(CORAL)) for a in (k * math.pi / 4 + 0.3 for k in range(8))]
    parts += [tube([(0, 0, 0.42), (0, 0, 0.56), (0, 0, 0.72)], [0.034] * 3, glossy(SKY)), ball((0, 0, 0.80), (0.040, 0.040, 0.078), material("flame", "#ffc65a", rough=0.3, glow=2.2))]
    return parts


def umbrella():
    """An open umbrella: money for a rainy day."""
    parts = []
    colors = (CORAL, PAPER)
    for k in range(8):
        a, b = math.radians(45 * k), math.radians(45 * (k + 1))
        rows = 7
        verts, faces = [], []
        for r in range(rows + 1):
            t = r / rows * math.radians(82)
            for s in range(7):
                phi = a + (b - a) * s / 6
                dip = 1 - 0.07 * math.sin(math.pi * s / 6) * (r / rows) ** 2
                verts.append((0.56 * math.sin(t) * math.cos(phi) * dip, 0.56 * math.sin(t) * math.sin(phi) * dip, 0.44 * math.cos(t)))
        for r in range(rows):
            for s in range(6):
                i = r * 7 + s
                faces.append((i, i + 1, i + 8, i + 7))
        mesh = bpy.data.meshes.new("panel")
        mesh.from_pydata(verts, [], faces)
        obj = bpy.data.objects.new("panel", mesh)
        bpy.context.collection.objects.link(obj)
        thick = obj.modifiers.new("thick", "SOLIDIFY")
        thick.thickness = 0.018
        obj.data.materials.append(glossy(colors[k % 2]))
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
        parts.append(obj)
    parts += [ball((0, 0, 0.46), 0.032, gold()), tube([(0, 0, 0.44), (0, 0, 0), (0, 0, -0.42)], [0.020] * 3, steel()), tube([(0, 0, -0.40), (0, 0, -0.52), (0.07, 0, -0.59), (0.15, 0, -0.52)], [0.032] * 4, matte(WOOD, 0.45, 0.4))]
    return [put(parts, at=(-0.03, 0, 0.62), turn=(-14, 17, 10), name="umbrella")]


def car():
    """A small hatchback."""
    paint, glass, tyre = glossy("#ef8b5b"), material("window", "#1d2f55", rough=0.08, coat=1.0), matte("#1b2233", 0.7, 0)
    parts = [box((0, 0, 0.32), (1.08, 0.50, 0.26), paint, bevel=0.10)]
    parts.append(put([plate([(-0.36, 0), (-0.22, 0.25), (0.22, 0.25), (0.42, 0)], 0.42, paint, 0.05)], at=(0.05, 0, 0.42), name="cabin"))
    parts.append(put([plate([(-0.29, 0.015), (-0.18, 0.20), (-0.01, 0.20), (-0.01, 0.015)], 0.435, glass, 0.012), plate([(0.03, 0.015), (0.03, 0.20), (0.19, 0.20), (0.33, 0.015)], 0.435, glass, 0.012)], at=(0.05, 0, 0.42), name="windows"))
    parts.append(put([box((0, 0, 0), (0.012, 0.34, 0.24), glass, bevel=0.005)], at=(-0.262, 0, 0.545), turn=(0, 30, 0), name="windscreen"))
    parts += [ball((-0.52, y, 0.36), (0.035, 0.065, 0.055), material("lamp", "#fff3c4", rough=0.1, glow=0.6)) for y in (-0.16, 0.16)] + [box((-0.535, 0, 0.24), (0.03, 0.40, 0.05), steel(), bevel=0.015)]
    for x in (-0.32, 0.33):
        for y in (-0.235, 0.235):
            parts += [disc((x, y, 0.16), 0.155, 0.10, tyre, (90, 0, 0), 0.03), disc((x, y * 1.16, 0.16), 0.080, 0.06, steel(), (90, 0, 0), 0.015)]
    return [put(parts, turn=(0, 0, 36), name="car")]


KEEPSAKES = {f.__name__: f for f in (pets, baby, school, home, giving, care, coffee, travel, fitness, phone, laptop, clothes, music, work, plant, cake, umbrella, car)}
