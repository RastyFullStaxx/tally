"""Renders every picture Tally uses to PNG masters: `npm run art` runs this in Blender, then packs them for the app.

    blender -b --factory-startup -P scripts/art/render.py -- <folder> [name ...]

Names are the keys of SCENES below (`cat-hello`, `food`, `face`, `strip-wave-03` ...); none means all of them.
"""
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import props  # noqa: E402
import studio  # noqa: E402
from cat import blend, cat  # noqa: E402
from keepsakes import KEEPSAKES  # noqa: E402

LIME, NAVY_SOFT = studio.LIME, studio.NAVY_SOFT


def portrait(pose, extras=(), aim=(0.05, 0, 1.1), span=3.35, tilt=6, turn=0):
    """The cat in a pose, with whatever it holds."""

    def build():
        cat(pose)
        for prop, *args in extras:
            prop(*args)
        studio.studio(aim=aim, span=span, tilt=tilt, turn=turn)

    return build


def thing(build):
    def scene():
        build()
        studio.studio(aim=(0, 0, 0.5), span=2.0, tilt=16)

    return scene


def coin_at(at, radius, turn):
    props.place(props.coin(at, radius, turn))


CATS = {
    "hello": portrait({"right": "wave", "head": (0, -5, 0)}),
    "ready": portrait({"left": "reach", "right": "hold", "head": (9, 4, 0), "look": (0, -1), "mouth": "smile"}, [(props.notebook, (0.02, -0.86, 0.30), (26, 0, 0), 1.0, LIME, True), (props.pencil, (-0.42, -0.86, 0.72), (18, -24, 0), 0.95)]),
    "thinking": portrait({"left": "chin", "right": "hold", "head": (2, 8, 6), "look": (1, 1), "mouth": "small"}, [(props.notebook, (0.16, -0.80, 0.50), (-12, 0, -10), 0.72)]),
    "saving": portrait({"left": "reach", "right": "hold", "head": (6, 6, -4), "look": (-1, -1)}, [(props.jar, (-0.44, -0.86, 0.0), 4, 0.86), (coin_at, (-0.45, -0.84, 0.72), 0.13, (78, 20, 0))]),
    "celebration": portrait({"left": "up", "right": "up", "eyes": "happy", "mouth": "open", "tail": "up", "sit": False}, [(props.star, (-0.92, -0.2, 1.72), 0.12), (props.star, (0.98, -0.2, 1.80), 0.10, LIME), (props.star, (-1.0, -0.2, 0.84), 0.07, LIME), (props.star, (0.86, -0.2, 0.62), 0.07)]),
    "reassurance": portrait({"left": "hold", "right": "hold", "head": (5, -7, 0), "mouth": "smile", "tail": "wrap"}, [(props.notebook, (0, -0.86, 0.52), (-10, 0, 0), 0.72)]),
    "peeking": portrait({"left": "hold", "right": "hold", "head": (3, 6, 0), "eyes": "wide", "mouth": "small"}, [(props.magnifier, (0.06, -0.96, 0.74), (0, 0, 0), 1.1)]),
    "backup": portrait({"left": "reach", "right": "reach", "head": (6, 5, 0), "eyes": "happy"}, [(props.safe_box, (0, -0.92, 0.0), 1.12)]),
    "resting": portrait({"eyes": "closed", "head": (10, -9, 0), "mouth": "small", "tail": "wrap"}),
    "planning": portrait({"left": "hold", "right": "wave", "head": (0, 6, -6), "look": (-1, 0)}, [(props.calendar, (-0.40, -0.86, 0.02), (-6, 0, 8), 0.94)]),
    "sharing": portrait({"left": "reach", "right": "reach", "head": (2, 5, 0), "eyes": "happy", "mouth": "open"}, [(coin_at, (-0.46, -0.96, 0.88), 0.17, (82, 0, 8)), (coin_at, (0.46, -0.96, 0.88), 0.17, (82, 0, -8))]),
}

SIT = {"look": (0, 0)}


def idle(frame):
    """A slow blink and a lean of the tail, back where it started by the last frame."""
    turn = math.sin(math.pi * frame / FRAMES)
    return portrait({**SIT, "eyes": "closed" if frame in (5, 6, 7) else "open", "sway": 0.16 * turn, "head": (1.5 * turn, 3 * turn, 0)})


def wave(frame):
    """Up, two sways of the paw, and down again."""
    rise = min(1, frame / 4, (FRAMES - frame) / 4)
    arm = blend("rest", "wave", math.sin(rise * math.pi / 2))
    swing = 0.13 * math.sin((frame - 4) * math.pi / 2) if 4 <= frame <= 12 else 0
    x, y, z = arm[-1]
    arm[-1] = (x + swing, y, z)
    return portrait({**SIT, "right": arm, "head": (0, -6 * rise, 0), "eyes": "happy" if 5 <= frame <= 11 else "open"})


FRAMES = 16

SCENES = {f"cat-{name}": scene for name, scene in CATS.items()}
SCENES |= {name: thing(build) for name, build in {**props.CATEGORIES, **KEEPSAKES}.items()}
SCENES |= {f"strip-idle-{n:02}": idle(n) for n in range(FRAMES)} | {f"strip-wave-{n:02}": wave(n) for n in range(FRAMES)}
# The face alone: the app icon, and the button that opens Settings.
SCENES["face"] = portrait({"head": (0, -4, 0)}, aim=(0, 0, 1.66), span=1.95, tilt=3)


def main():
    folder, *names = sys.argv[sys.argv.index("--") + 1 :]
    for name in names or SCENES:
        studio.clear()
        SCENES[name]()
        size, samples = (1024, 128) if name == "face" else (400, 48) if name.startswith("strip") else (900, 112)
        studio.render(os.path.join(folder, f"{name}.png"), size, samples)
        print(f"rendered {name}")


main()
