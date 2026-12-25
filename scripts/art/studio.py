"""The studio every Tally render shares: materials, soft-body modelling helpers, lights, camera and output.

Runs inside Blender (`npm run art`), never in the app. Everything is modelled here from primitives, so the art has
no outside licence and any pose can be rendered again. Units: the cat is about 2 tall and faces -Y.
"""
import math

import bmesh
import bpy
from mathutils import Vector

# Tally's own palette, as sRGB hex (src/styles/tokens.css).
CREAM, CREAM_DEEP = "#fbe9c8", "#f0d3a4"
GOLD, GOLD_DEEP = "#e2ad48", "#c98f2c"
NAVY, NAVY_SOFT = "#101b34", "#24365c"
PEACH, BLUSH = "#f2a583", "#f6a48c"
LIME, PAPER = "#cfe35a", "#fff8ea"
WHITE = "#ffffff"


def linear(hex_color):
    """sRGB hex to the linear RGBA Blender's shaders expect."""
    channels = [int(hex_color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels) + (1.0,)


def material(name, color, rough=0.5, metal=0.0, sheen=0.0, coat=0.0, soft=0.0, glass=0.0, glow=0.0):
    """A principled material. `soft` is subsurface scattering (skin, vinyl), `sheen` a felt-like edge."""
    key = f"{name}-{color}-{rough}-{metal}-{sheen}-{coat}-{soft}-{glass}-{glow}"
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    mat = bpy.data.materials.new(key)
    mat.use_nodes = True
    shader = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    values = {
        "Base Color": linear(color),
        "Roughness": rough,
        "Metallic": metal,
        "Sheen Weight": sheen,
        "Coat Weight": coat,
        "Coat Roughness": 0.12,
        "Subsurface Weight": soft,
        "Subsurface Scale": 0.06,
        "Transmission Weight": glass,
        "Emission Color": linear(color),
        "Emission Strength": glow,
    }
    for socket, value in values.items():
        if socket in shader.inputs:
            shader.inputs[socket].default_value = value
    if "Subsurface Radius" in shader.inputs:
        shader.inputs["Subsurface Radius"].default_value = (1.0, 0.55, 0.35)
    return mat


def fur():
    return material("fur", CREAM, rough=0.62, sheen=0.25, soft=0.35)


def gold(rough=0.26):
    return material("gold", GOLD, rough=rough, metal=1.0, coat=0.3)


def active():
    return bpy.context.view_layer.objects.active


def finish(obj, mat, smooth=True):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if smooth and hasattr(obj.data, "polygons"):
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
    return obj


def ball(at, size, mat, turn=(0, 0, 0), name="ball"):
    """An ellipsoid. `size` is a radius, or one per axis."""
    size = (size,) * 3 if isinstance(size, (int, float)) else size
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, location=at, rotation=[math.radians(a) for a in turn])
    obj = active()
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(obj, mat)


def box(at, size, mat, turn=(0, 0, 0), bevel=0.03, name="box"):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=[math.radians(a) for a in turn])
    obj = active()
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        edge = obj.modifiers.new("edge", "BEVEL")
        edge.width, edge.segments, edge.limit_method = bevel, 5, "ANGLE"
    return finish(obj, mat)


def disc(at, radius, depth, mat, turn=(0, 0, 0), bevel=0.02, name="disc"):
    bpy.ops.mesh.primitive_cylinder_add(vertices=72, radius=radius, depth=depth, location=at, rotation=[math.radians(a) for a in turn])
    obj = active()
    obj.name = name
    if bevel:
        edge = obj.modifiers.new("edge", "BEVEL")
        edge.width, edge.segments, edge.limit_method = bevel, 4, "ANGLE"
    return finish(obj, mat)


def ring(at, radius, thick, mat, turn=(0, 0, 0), squash=(1, 1, 1), name="ring"):
    bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=thick, major_segments=96, minor_segments=24, location=at, rotation=[math.radians(a) for a in turn])
    obj = active()
    obj.name = name
    obj.scale = squash
    return finish(obj, mat)


def tube(points, radii, mat, name="tube"):
    """A smooth tube through points, with a radius at each: limbs, tails, mouths and handles."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions, curve.resolution_u, curve.bevel_depth, curve.bevel_resolution, curve.use_fill_caps = "3D", 20, 1.0, 8, True
    spline = curve.splines.new("NURBS")
    spline.points.add(len(points) - 1)
    for point, at, radius in zip(spline.points, points, radii):
        point.co, point.radius = (*at, 1), radius
    spline.use_endpoint_u, spline.order_u = True, min(4, len(points))
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    return finish(active(), mat)


def melt(parts, mat, voxel=0.028, smooth=14, name="melted"):
    """Joins parts into one skin with soft creases, the way clay blends."""
    bpy.ops.object.select_all(action="DESELECT")
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = active()
    obj.name = name
    remesh = obj.modifiers.new("remesh", "REMESH")
    remesh.mode, remesh.voxel_size, remesh.use_smooth_shade = "VOXEL", voxel, True
    relax = obj.modifiers.new("relax", "SMOOTH")
    relax.factor, relax.iterations = 0.6, smooth
    bpy.ops.object.convert(target="MESH")
    return finish(active(), mat)


def sticker(target, outline, mat, lift=0.006, name="sticker"):
    """A thin patch of colour laid onto a surface from the front. `outline` is a list of (x, z) points."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x, -4, z) for x, z in outline], [], [list(range(len(outline)))])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.quads_convert_to_tris()
    for _ in range(5):
        bpy.ops.mesh.subdivide(number_cuts=1)
    bpy.ops.object.mode_set(mode="OBJECT")
    wrap = obj.modifiers.new("wrap", "SHRINKWRAP")
    wrap.target, wrap.wrap_method, wrap.use_project_y, wrap.use_positive_direction, wrap.use_negative_direction, wrap.offset = target, "PROJECT", True, True, False, lift
    bpy.ops.object.convert(target="MESH")
    obj = active()
    # Points that missed the surface never left the start line: drop them, so a patch can hang over an edge.
    grid = bmesh.new()
    grid.from_mesh(obj.data)
    bmesh.ops.delete(grid, geom=[v for v in grid.verts if v.co.y < -3], context="VERTS")
    grid.to_mesh(obj.data)
    grid.free()
    return finish(obj, mat)


def oval(cx, cz, rx, rz, turn=0.0, n=40):
    """An ellipse outline for `sticker`, in (x, z)."""
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    points = [(rx * math.cos(t), rz * math.sin(t)) for t in (2 * math.pi * i / n for i in range(n))]
    return [(cx + x * c - z * s, cz + x * s + z * c) for x, z in points]


def plate(outline, depth, mat, bevel=0.03, name="plate"):
    """A flat shape cut from (x, z) points and given thickness, with soft edges: hearts, bolts, arrows, shields."""
    mesh = bpy.data.meshes.new(name)
    n = len(outline)
    mesh.from_pydata([(x, y, z) for y in (-depth / 2, depth / 2) for x, z in outline], [], [list(range(n)), list(range(2 * n - 1, n - 1, -1))] + [[i, i + n, (i + 1) % n + n, (i + 1) % n] for i in range(n)])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    if bevel:
        edge = obj.modifiers.new("edge", "BEVEL")
        edge.width, edge.segments, edge.limit_method, edge.angle_limit = bevel, 6, "ANGLE", math.radians(50)
    return finish(obj, mat)


def heart_outline(size=1.0, n=48):
    """The classic heart curve, about `size` wide."""
    points = [(16 * math.sin(t) ** 3, 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) for t in (2 * math.pi * i / n for i in range(n))]
    return [(x * size / 32, z * size / 32) for x, z in points]


BOLT = [(0.04, 0.5), (-0.30, -0.06), (-0.04, -0.06), (-0.10, -0.5), (0.30, 0.10), (0.04, 0.10), (0.18, 0.5)]


def group(objects, at=(0, 0, 0), turn=(0, 0, 0), scale=1.0, name="group"):
    """Joins objects that are already in place, so they turn together around the point `at`."""
    pivot = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(pivot)
    pivot.location = at
    bpy.context.view_layer.update()
    for obj in objects:
        if obj.parent is None:
            obj.parent = pivot
            obj.matrix_parent_inverse = pivot.matrix_world.inverted()
    pivot.rotation_euler = [math.radians(a) for a in turn]
    pivot.scale = (scale,) * 3
    return pivot


def put(objects, at=(0, 0, 0), turn=(0, 0, 0), scale=1.0, name="put"):
    """Objects built around the origin, moved, turned and scaled as one."""
    pivot = group(objects, name=name)
    pivot.location, pivot.rotation_euler, pivot.scale = at, [math.radians(a) for a in turn], (scale,) * 3
    return pivot


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def light(at, size, power, color=WHITE, aim=(0, 0, 0.9)):
    data = bpy.data.lights.new("area", "AREA")
    data.shape, data.size, data.energy, data.color = "DISK", size, power, linear(color)[:3]
    obj = bpy.data.objects.new("area", data)
    bpy.context.collection.objects.link(obj)
    obj.location = at
    obj.rotation_euler = (Vector(aim) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    return obj


def studio(aim=(0, 0, 1.0), span=2.7, tilt=6.0, turn=0.0, lens=85):
    """A warm key, a cool navy-friendly rim on both sides and a soft fill, over a transparent background."""
    scene = bpy.context.scene
    world = bpy.data.worlds.new("world")
    scene.world = world
    world.use_nodes = True
    background = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    background.inputs[0].default_value, background.inputs[1].default_value = linear("#dbe2f2"), 0.40
    light((-2.6, -3.6, 4.2), 2.6, 178, "#fff1dc", aim)
    light((3.4, -2.6, 1.8), 3.0, 55, "#dfe8ff", aim)
    light((2.4, 2.8, 3.2), 1.6, 230, "#ffd9a0", aim)
    light((-2.8, 2.6, 2.4), 1.6, 170, "#a9c4ff", aim)
    camera = bpy.data.cameras.new("camera")
    camera.lens = lens
    holder = bpy.data.objects.new("camera", camera)
    bpy.context.collection.objects.link(holder)
    distance = span * lens / 36
    a, b = math.radians(tilt), math.radians(turn)
    holder.location = Vector(aim) + Vector((math.sin(b) * math.cos(a), -math.cos(b) * math.cos(a), math.sin(a))) * distance
    holder.rotation_euler = (Vector(aim) - holder.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = holder
    return holder


def render(path, size=640, samples=96):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            if any(d.type == backend for d in prefs.devices):
                for d in prefs.devices:
                    d.use = d.type == backend
                scene.cycles.device = "GPU"
                break
        except TypeError:
            continue
    scene.cycles.samples, scene.cycles.use_denoising = samples, True
    scene.cycles.transparent_max_bounces, scene.cycles.max_bounces = 16, 10
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.film_transparent = True
    scene.render.image_settings.file_format, scene.render.image_settings.color_mode = "PNG", "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
