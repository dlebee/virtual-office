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
    bsdf = m.node_tree.nodes['Principled BSDF']
    color = [linear(1), linear(3), linear(5), 1]
    bsdf.inputs['Base Color'].default_value = color
    # Some light of its own, so that the colors of a brand stay what they are on the side away from the sun.
    bsdf.inputs['Emission Color'].default_value = color
    bsdf.inputs['Emission Strength'].default_value = 0.45
    return m


def finish(o, code, soft=0.0):
    o.data.materials.append(paint(code))
    if soft:
        b = o.modifiers.new('soft', 'BEVEL')
        b.width, b.segments, b.limit_method = soft, 3, 'ANGLE'
    for p in o.data.polygons:
        p.use_smooth = True
    o.modifiers.new('flat', 'WEIGHTED_NORMAL')


def solid(outline, thick, code, soft, turn=0.0, out=0.0):
    """A flat outline (x, up), made thick. Then turned, and moved out to the side it looks at."""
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
    o.rotation_euler = (0, 0, turn)
    o.location = (out * math.sin(turn), -out * math.cos(turn), 0)
    finish(o, code, soft)


def rod(a, b, r, code):
    a, b = Vector(a), Vector(b)
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=(b - a).length, location=(a + b) / 2, vertices=20)
    o = bpy.context.object
    o.rotation_euler = (b - a).to_track_quat('Z', 'Y').to_euler()
    finish(o, code)


def save(name):
    bpy.ops.export_scene.gltf(filepath=f'{out}/{name}.glb', export_format='GLB', export_apply=True, export_yup=True)


# Creditcoin: the coin of its brand kit, https://docs.ctcchain.org/brand-kit. The disc is 90.9 where the symbol is 54.5.
# The ring is open from -30 to 30 degrees. The symbol is on both sides, so that nobody sees it mirrored.
bpy.ops.wm.read_factory_settings(use_empty=True)
THICK = 0.3
bpy.ops.mesh.primitive_cylinder_add(radius=90.9 / 54.5, depth=THICK, vertices=96, rotation=(math.pi / 2, 0, 0))
finish(bpy.context.object, '#282a2c', 0.04)
arc = [math.radians(30 + 300 * i / 72) for i in range(73)]
narrow = 43.6 / 54.5
ring = [(math.cos(a), math.sin(a)) for a in arc] + [(narrow * math.cos(a), narrow * math.sin(a)) for a in arc[::-1]]
half, r = 5.45 / 54.5, 10.9 / 54.5
edge = math.asin(half / r)
key = [(1.0, half), *[(r * math.cos(a), r * math.sin(a)) for a in (edge + (2 * math.pi - 2 * edge) * i / 40 for i in range(41))], (1.0, -half)]
for side in (0, math.pi):
    for outline in (ring, key):
        solid(outline, 0.1, '#ffffff', 0.012, side, THICK / 2)
save('creditcoin')

# Gluwa: two cubes and a ball with lines between them, measured in https://gluwa.com/resources/meta-image.png.
bpy.ops.wm.read_factory_settings(use_empty=True)
at = lambda x, y: ((x - 385.5) / 117.5, 0, (360.5 - y) / 117.5)
blue, ball, navy, line = at(301, 362.5), at(466, 280), at(466, 445), '#292751'
for place, code in ((blue, '#1473ff'), (navy, '#292751')):
    bpy.ops.mesh.primitive_cube_add(size=66 / 117.5, location=place)
    finish(bpy.context.object, code, 0.015)
bpy.ops.mesh.primitive_uv_sphere_add(radius=37 / 117.5, location=ball, segments=40, ring_count=24)
finish(bpy.context.object, '#67ceff')
corner = at(301, 445)
LINE = 0.018 # a little more than in the drawing, to see it from far away
for a, b in ((blue, ball), (ball, navy), (blue, corner), (corner, navy)):
    rod(a, b, LINE, line)
bpy.ops.mesh.primitive_uv_sphere_add(radius=LINE, location=corner, segments=16, ring_count=8)
finish(bpy.context.object, line)
save('gluwa')
