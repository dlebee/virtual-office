"""Renders the picture in the icon: an open room with somebody in it, on nothing. make.sh puts it on its background.

  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python icon.py -- OUT.png [size]
"""
import math
import sys

import bpy
from mathutils import Vector

out, size = sys.argv[sys.argv.index('--') + 1], int((sys.argv[sys.argv.index('--') + 2:] or [1024])[0])
CREAM, SAND, SKY, GOLD, INK = '#f8efdc', '#ecdcb9', '#5b9bd0', '#eeb033', '#1b2a41'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def paint(code, rough=0.55):
    def linear(i):
        x = int(code[i:i + 2], 16) / 255
        return x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4
    m = bpy.data.materials.new(code)
    m.use_nodes = True
    shader = m.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = [linear(1), linear(3), linear(5), 1]
    shader.inputs['Roughness'].default_value = rough
    return m


def soften(o, width, material):
    b = o.modifiers.new('soft', 'BEVEL')
    b.width, b.segments, b.limit_method = width, 6, 'ANGLE'
    for p in o.data.polygons:
        p.use_smooth = True
    o.data.materials.append(material)
    return o


def box(a, b, code, width=0.07):
    a, b = Vector(a), Vector(b)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(a + b) / 2)
    o = bpy.context.object
    o.scale = b - a
    bpy.ops.object.transform_apply(location=False, scale=True)
    return soften(o, width, paint(code))


def hole(wall, a, b):
    """A window through a wall."""
    a, b = Vector(a), Vector(b)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(a + b) / 2)
    cut = bpy.context.object
    cut.scale = b - a
    bpy.ops.object.transform_apply(location=False, scale=True)
    m = wall.modifiers.new('window', 'BOOLEAN')
    m.object, m.operation = cut, 'DIFFERENCE'
    wall.modifiers.move(len(wall.modifiers) - 1, 0)
    cut.hide_render = True


def turned(profile, at, code):
    """Something round, from its radius at each height."""
    n = 96
    verts = [(r * math.cos(i * math.tau / n), r * math.sin(i * math.tau / n), z) for r, z in profile for i in range(n)]
    faces = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(profile) - 1) for i in range(n)]
    faces += [tuple(range(n))[::-1], tuple((len(profile) - 1) * n + i for i in range(n))]
    data = bpy.data.meshes.new('round')
    data.from_pydata(verts, [], faces)
    o = bpy.data.objects.new('round', data)
    o.location = at
    scene.collection.objects.link(o)
    for p in data.polygons:
        p.use_smooth = True
    data.materials.append(paint(code, 0.4))


T, W, H = 0.2, 2.2, 1.9  # how thick the walls are, how wide the room is and how high
box((0, 0, 0), (W, W, T), SKY)
e = 0.002  # so that no two faces are in the same place
left = box((e, e, T - 0.08), (T, W - e, H), CREAM)
right = box((T - 0.09, W - T, T - 0.08 + e), (W - e, W - 2 * e, H - e), SAND)
hole(left, (-1, 0.62, 0.92), (1, 1.42, 1.5))

person = (1.2, 1.0, T)
curve = [(0.0, 0.0), (0.44, 0.0), (0.49, 0.03), (0.5, 0.08)]
curve += [(0.5 * math.cos(a) ** 0.75, 0.08 + 0.72 * math.sin(a)) for a in (i * math.pi / 2 / 24 for i in range(1, 24))] + [(0.001, 0.8)]
turned(curve, person, GOLD)
turned([(max(0.001, 0.36 * math.sin(a)), 1.1 - 0.36 * math.cos(a)) for a in (i * math.pi / 32 for i in range(33))], person, GOLD)

aim = Vector((W / 2, W / 2, H / 2 - 0.02))
bpy.ops.object.camera_add(location=aim + Vector((1, -1, math.sqrt(2) * math.tan(math.radians(33)))) * 8)
camera = bpy.context.object
camera.rotation_euler = (aim - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.type, camera.data.ortho_scale = 'ORTHO', 3.75
scene.camera = camera


def light(at, power, wide, color=(1, 1, 1)):
    bpy.ops.object.light_add(type='AREA', location=at)
    o = bpy.context.object
    o.data.energy, o.data.size, o.data.color = power, wide, color
    o.rotation_euler = (aim - o.location).to_track_quat('-Z', 'Y').to_euler()


light((4.5, -1.5, 6), 330, 2.5, (1, 0.96, 0.88))
light((0.5, -5, 3), 110, 5, (0.85, 0.92, 1))
scene.world = bpy.data.worlds.new('world')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.9, 0.93, 1, 1)
scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0.45
scene.render.engine = 'CYCLES'
scene.cycles.samples, scene.cycles.use_denoising = 64, True
scene.render.film_transparent = True
scene.view_settings.view_transform = 'Standard'
scene.render.resolution_x = scene.render.resolution_y = size
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
