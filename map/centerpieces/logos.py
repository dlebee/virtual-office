"""Makes the logos that float over the fountain of the Gluwa office, from the drawings of both.

  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python logos.py -- OUT_FOLDER
"""
import math
import sys

import bpy
from mathutils import Vector

out = sys.argv[sys.argv.index('--') + 1]


def paint(code):
    def linear(i):
        x = int(code[i:i + 2], 16) / 255
        return x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4
    m = bpy.data.materials.new(code)
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = [linear(1), linear(3), linear(5), 1]
    return m


def finish(o, code, soft=0.0):
    o.data.materials.append(paint(code))
    if soft:
        b = o.modifiers.new('soft', 'BEVEL')
        b.width, b.segments, b.limit_method = soft, 3, 'ANGLE'
    for p in o.data.polygons:
        p.use_smooth = True
    o.modifiers.new('flat', 'WEIGHTED_NORMAL')


def solid(outline, thick, code, soft):
    """A flat outline (x, up), made thick."""
    n = len(outline)
    verts = [(x, y, z) for y in (-thick / 2, thick / 2) for x, z in outline]
    faces = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    data = bpy.data.meshes.new('solid')
    data.from_pydata(verts, [], faces)
    o = bpy.data.objects.new('solid', data)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent()
    bpy.ops.object.mode_set(mode='OBJECT')
    o.select_set(False)
    finish(o, code, soft)


def rod(a, b, r, code):
    a, b = Vector(a), Vector(b)
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=(b - a).length, location=(a + b) / 2, vertices=20)
    o = bpy.context.object
    o.rotation_euler = (b - a).to_track_quat('Z', 'Y').to_euler()
    finish(o, code)


def save(name):
    bpy.ops.export_scene.gltf(filepath=f'{out}/{name}.glb', export_format='GLB', export_apply=True, export_yup=True)


# Creditcoin: 200 wide, with its middle at 100, 100. The ring is open from -30 to 30 degrees.
bpy.ops.wm.read_factory_settings(use_empty=True)
turn = [math.radians(30 + 300 * i / 72) for i in range(73)]
wide, narrow = 54.5 / 54.5, 43.6 / 54.5
solid([(wide * math.cos(a), wide * math.sin(a)) for a in turn] + [(narrow * math.cos(a), narrow * math.sin(a)) for a in turn[::-1]], 0.24, '#ffffff', 0.025)
half, r = 5.45 / 54.5, 10.9 / 54.5
edge = math.asin(half / r)
solid([(1.0, half), *[(r * math.cos(a), r * math.sin(a)) for a in (edge + (2 * math.pi - 2 * edge) * i / 40 for i in range(41))], (1.0, -half)], 0.24, '#ffffff', 0.025)
save('creditcoin')

# Gluwa: two cubes and a ball with lines between them. The middle of the drawing is at 60, 65.5.
bpy.ops.wm.read_factory_settings(use_empty=True)
at = lambda x, y: ((x - 60) / 48, 0, (65.5 - y) / 48)
blue, ball, navy, line = at(30, 41), at(91, 18), at(90, 97), '#292751'
for place, code in ((blue, '#1473ff'), (navy, '#292751')):
    bpy.ops.mesh.primitive_cube_add(size=32 / 48, location=place)
    finish(bpy.context.object, code, 0.03)
bpy.ops.mesh.primitive_uv_sphere_add(radius=17 / 48, location=ball, segments=40, ring_count=24)
finish(bpy.context.object, '#67ceff')
corner = at(30, 97)
for a, b in ((blue, ball), (ball, navy), (blue, corner), (corner, navy)):
    rod(a, b, 0.03, line)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.03, location=corner, segments=16, ring_count=8)
finish(bpy.context.object, line)
save('gluwa')
