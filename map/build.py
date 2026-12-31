"""Makes the office map: map.blend with everything in it, pictures of it, and the furniture as .glb files in props/.

  node layout.mjs      first, for the floor plan of the app
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python build.py

Blender has z up; the z of the app is -y here. Desks: whoever works there stands at y 0.95, looking along -y.
In the .glb files the material "Shell" gets the colour of the area.
"""
import json
import math
import os
import random
from math import cos, pi, sin

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
CREAM, NAVY, GOLD, INK = '#f6ecd6', '#22344f', '#e3a835', '#1c2230'
WOOD, DARK, WHITE, LEAF, POT = '#cf9c63', '#8a5a37', '#fbf6ea', '#6f9a4c', '#c8694a'
plan = json.load(open(f'{HERE}/layout.json'))
random.seed(4)
paints = {}


def linear(code):
    c = [int(code[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def mix(a, b, t):
    return '#' + ''.join(f'{round(int(a[i:i + 2], 16) * (1 - t) + int(b[i:i + 2], 16) * t):02x}' for i in (1, 3, 5))


def paint(code, rough=0.65, name=None, glow=0):
    key = (code, rough, name)
    if key not in paints:
        m = paints[key] = bpy.data.materials.new(name or code)
        m.use_nodes = True
        s = m.node_tree.nodes['Principled BSDF']
        s.inputs['Base Color'].default_value = m.diffuse_color = linear(code)
        s.inputs['Roughness'].default_value = rough
        if glow:
            s.inputs['Emission Color'].default_value = linear(code)
            s.inputs['Emission Strength'].default_value = glow
    return paints[key]


SHELL = paint('#5b9bd0', name='Shell')


class Prop:
    """One object from simple rounded shapes."""

    def __init__(self, name):
        self.name, self.bm, self.colors = name, bmesh.new(), []

    def add(self, make, color, matrix):
        m = SHELL if color == 'shell' else paint(color) if isinstance(color, str) else color
        if m not in self.colors:
            self.colors.append(m)
        part = bmesh.new()
        make(part)
        part.transform(matrix)
        bmesh.ops.recalc_face_normals(part, faces=part.faces)
        for f in part.faces:
            f.material_index, f.smooth = self.colors.index(m), True
        data = bpy.data.meshes.new('part')
        part.to_mesh(data)
        self.bm.from_mesh(data)
        bpy.data.meshes.remove(data)
        return self

    def box(self, size, at, color, round=0.04, turn=(0, 0, 0), steps=2):
        def make(bm):
            bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((*size, 1)))
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(round, min(size) * .48), segments=steps, profile=.5, affect='EDGES')
        return self.add(make, color, Matrix.Translation(at) @ Euler(turn).to_matrix().to_4x4())

    def turned(self, profile, at, color, sides=24, turn=(0, 0, 0)):
        """Turns (radius, height) points around."""
        def make(bm):
            rings = [[bm.verts.new((r * cos(2 * pi * i / sides), r * sin(2 * pi * i / sides), z)) for i in range(sides)] for r, z in profile]
            for a, b in zip(rings, rings[1:]):
                for i in range(sides):
                    bm.faces.new((a[i], a[(i + 1) % sides], b[(i + 1) % sides], b[i]))
            bm.faces.new(rings[0])
            bm.faces.new(rings[-1])
        return self.add(make, color, Matrix.Translation(at) @ Euler(turn).to_matrix().to_4x4())

    def disc(self, r, h, at, color, round=0.03, sides=24, turn=(0, 0, 0)):
        round = min(round, h * .45)
        return self.turned([(r - round, 0), (r, round), (r, h - round), (r - round * .3, h - round * .3), (r - round, h)], at, color, sides, turn)

    def ball(self, size, at, color, detail=2, turn=(0, 0, 0)):
        size = (size,) * 3 if isinstance(size, (int, float)) else size
        return self.add(lambda bm: bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1), color,
                        Matrix.Translation(at) @ Euler(turn).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1)))

    def leaf(self, length, width, at, color, turn):
        def make(bm):
            n = 6
            rows = []
            for i in range(n + 1):
                t = i / n
                w = width * sin(pi * min(1, t * .92 + .08)) ** .8 / 2
                y, z = length * t * cos(t * .9), length * t * .85 - length * t * t * .45
                rows.append([bm.verts.new((x, y, z + abs(x) * .35)) for x in (-w, 0, w)])
            for a, b in zip(rows, rows[1:]):
                bm.faces.new((a[0], a[1], b[1], b[0]))
                bm.faces.new((a[1], a[2], b[2], b[1]))
            extra = bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=.012)
        return self.add(make, color, Matrix.Translation(at) @ Euler(turn).to_matrix().to_4x4())

    def done(self):
        data = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(data)
        for m in self.colors:
            data.materials.append(m)
        o = bpy.data.objects.new(self.name, data)
        bpy.context.collection.objects.link(o)
        bpy.ops.object.select_all(action='DESELECT')
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        data.set_sharp_from_angle(angle=math.radians(50))
        o.modifiers.new('Even', 'WEIGHTED_NORMAL').keep_sharp = True
        bpy.ops.object.modifier_apply(modifier='Even')
        return o


# ---------------------------------------------------------------- furniture

def chair(p, x, y, turn):
    m = Euler((0, 0, turn)).to_matrix()
    at = lambda *v: Vector((x, y, 0)) + m @ Vector(v)
    p.disc(.26, .05, at(0, 0, .02), INK, sides=5)
    p.disc(.035, .32, at(0, 0, .06), INK, sides=10)
    p.box((.5, .48, .1), at(0, 0, .42), 'shell', .05, (0, 0, turn))
    p.box((.46, .09, .42), at(0, .26, .74), 'shell', .045, (-.12, 0, turn))


def desk():
    p = Prop('desk')
    p.box((2, .9, .08), (0, 0, .64), WOOD, .035)
    for x in (-.86, .86):
        for y in (-.32, .32):
            p.turned([(.03, 0), (.045, .6)], (x, y, 0), DARK, 10)
    p.box((1.7, .05, .36), (0, -.36, .42), WHITE, .02)  # carries the name
    p.box((.44, .6, .5), (-.66, .06, .33), WHITE, .035)
    for z in (.22, .44):
        p.box((.36, .03, .16), (-.66, .37, z), 'shell', .012)
        p.box((.1, .03, .025), (-.66, .39, z), GOLD, .01)
    p.box((.62, .4, .012), (.2, .1, .686), 'shell', .005)
    p.box((.5, .33, .025), (.2, .12, .705), '#c9ccd2', .01)
    p.box((.42, .15, .008), (.2, .09, .72), INK, .003)
    p.box((.5, .025, .33), (.2, -.085, .86), '#c9ccd2', .01, (.22, 0, 0))
    p.box((.45, .01, .28), (.2, -.066, .862), '#9fd2ea', .004, (.22, 0, 0))
    p.disc(.055, .11, (.68, .15, .68), CREAM, .012, 16)
    p.disc(.045, .012, (.68, .15, .782), DARK, .004, 16)
    p.disc(.11, .03, (-.72, -.18, .68), NAVY, .012, 18)
    p.turned([(.014, 0), (.014, .36)], (-.72, -.18, .7), GOLD, 8)
    p.turned([(.15, 0), (.13, .03), (.07, .17), (.03, .19)], (-.72, -.18, .99), GOLD, 18)
    p.ball(.05, (-.72, -.18, 1.0), paint('#fff1c4', name='Light', glow=1.5), 1)
    p.box((.24, .32, .05), (-.36, .1, .705), NAVY, .012, (0, 0, .15))
    p.box((.22, .3, .04), (-.35, .1, .75), CREAM, .012, (0, 0, -.1))
    p.disc(.07, .1, (.8, -.2, .68), POT, .015, 14)
    p.ball((.1, .1, .09), (.8, -.2, .83), LEAF, 1)
    chair(p, 0, 1.62, .12)
    return p.done()


def table(size):
    p = Prop(f'table-{size}')
    p.disc(.44, .06, (0, 0, .54), WOOD, .025, 36)
    p.disc(.3, .012, (0, 0, .597), 'shell', .005, 30)
    p.turned([(.2, 0), (.19, .04), (.07, .09), (.055, .3), (.1, .54)], (0, 0, 0), DARK, 20)
    p.disc(.06, .09, (0, 0, .605), WHITE, .015, 16)
    for a in range(5):
        p.ball((.035, .035, .03), (.045 * cos(a * 1.257), .045 * sin(a * 1.257), .72), GOLD if a % 2 else CREAM, 1)
    p.ball((.05, .05, .05), (0, 0, .7), LEAF, 1)
    radius = max(1.05, size * 1.4 / (2 * pi))
    for i in range(size):  # flat cushions: people stand on them
        a = i / size * 2 * pi + (pi / 2 if size % 2 else 0)
        x, y = -cos(a) * radius, sin(a) * radius
        p.disc(.4, .035, (x, y, .05), 'shell', .015, 28)
        p.disc(.3, .012, (x, y, .08), CREAM, .005, 24)
        p.disc(.04, .07, (x * .3 + .05 * y, y * .3 - .05 * x, .6), [NAVY, GOLD, POT, CREAM][i % 4], .012, 12)
    return p.done()


def tree():
    p = Prop('tree')
    p.turned([(.2, 0), (.13, .15), (.1, .8), (.13, 1.2)], (0, 0, 0), DARK, 12)
    for at, r in (((0, 0, 1.75), .78), ((.5, .1, 1.45), .5), ((-.48, -.12, 1.5), .52), ((.05, -.45, 1.4), .48), ((-.1, .4, 1.5), .5), ((.12, .05, 2.3), .5)):
        p.ball((r, r, r * .9), at, 'shell')
    return p.done()


def cone_tree():
    p = Prop('cone tree')
    p.turned([(.14, 0), (.1, .5)], (0, 0, 0), DARK, 10)
    for z, r, h in ((.4, .75, .9), (.95, .6, .85), (1.5, .43, .8)):
        p.turned([(r * .8, 0), (r, .08), (r * .9, .2), (r * .1, h), (.02, h + .03)], (0, 0, z), 'shell', 20)
    return p.done()


def plant():
    p = Prop('plant')
    p.turned([(.17, 0), (.21, .04), (.27, .36), (.29, .38), (.28, .43), (.22, .43)], (0, 0, 0), 'shell', 20)
    p.disc(.23, .03, (0, 0, .385), DARK, .01, 18)
    for ring, (n, lean, size) in enumerate(((7, -.25, .62), (6, .2, .7), (3, .6, .72))):
        for i in range(n):
            p.leaf(size, .24, (0, 0, .4), LEAF if (i + ring) % 2 else '#8db565', (lean, 0, 2 * pi * i / n + ring * .5))
    return p.done()


def bench():
    p = Prop('bench')
    for y in (-.17, 0, .17):
        p.box((1.7, .14, .06), (0, y, .42), WOOD, .025)
    for z in (.62, .79):
        p.box((1.7, .05, .13), (0, .27, z), WOOD, .022, (-.12, 0, 0))
    for x in (-.65, .65):
        p.box((.08, .48, .38), (x, 0, .2), 'shell', .03)
        p.box((.07, .06, .5), (x, .3, .63), 'shell', .025, (-.12, 0, 0))
    return p.done()


def lamp():
    p = Prop('lamp')
    p.disc(.17, .08, (0, 0, 0), 'shell', .03, 18)
    p.turned([(.045, 0), (.035, 1.9)], (0, 0, .06), 'shell', 12)
    p.disc(.13, .04, (0, 0, 1.92), 'shell', .015, 18)
    p.ball(.19, (0, 0, 2.12), paint('#fff1c4', name='Light', glow=1.5))
    p.turned([(.16, 0), (.09, .07), (.02, .1)], (0, 0, 2.26), 'shell', 18)
    return p.done()


def coffee():
    p = Prop('coffee')
    p.box((2.7, .75, .84), (0, 0, .44), WHITE, .05)
    for i in range(7):
        p.box((.3, .04, .66), (-1.08 + i * .36, -.38, .42), 'shell' if i % 2 else CREAM, .015)
    p.box((2.9, .95, .08), (0, 0, .9), WOOD, .035)
    p.box((.62, .5, .5), (-.75, .1, 1.19), NAVY, .06)
    p.box((.5, .06, .16), (-.75, -.17, 1.32), '#c9ccd2', .02)
    p.box((.52, .22, .05), (-.75, -.24, .97), '#c9ccd2', .015)
    for x in (-.88, -.62):
        p.disc(.05, .09, (x, -.25, .99), CREAM, .012, 14)
        p.disc(.03, .1, (x, -.2, 1.14), INK, .01, 10)
    for i in range(3):
        p.disc(.065, .1, (-.95 + i * .19, .12, 1.44), [GOLD, CREAM, POT][i], .015, 14)
    p.turned([(.2, 0), (.22, .02), (.05, .04), (.04, .14), (.27, .17), (.28, .19), (.1, .19)], (.2, -.02, .94), CREAM, 22)
    for i in range(6):
        p.ball((.075, .075, .05), (.2 + .16 * cos(i * 1.05), -.02 + .16 * sin(i * 1.05), 1.16), [GOLD, DARK, POT][i % 3], 1)
    p.disc(.14, .3, (.75, .1, .94), '#bfe0ea', .03, 18)
    p.disc(.15, .04, (.75, .1, 1.24), GOLD, .015, 18)
    for i in range(3):
        p.disc(.07, .025, (1.12, -.1, .94 + i * .03), CREAM, .01, 14)
    for x in (-1.3, 1.3):
        p.turned([(.035, 0), (.035, 1.35)], (x, .3, .9), DARK, 10)
    for i in range(9):  # the awning
        p.box((.345, 1.25, .05), (-1.36 + i * .34, -.12, 2.22), 'shell' if i % 2 else CREAM, .02, (.28, 0, 0))
        p.ball((.17, .035, .11), (-1.36 + i * .34, -.72, 2.02), 'shell' if i % 2 else CREAM, 1)
    return p.done()


def stool():
    p = Prop('stool')
    p.disc(.2, .07, (0, 0, .5), 'shell', .03, 20)
    for a in range(3):
        p.turned([(.03, 0), (.025, .5)], (.12 * cos(a * 2.09), .12 * sin(a * 2.09), 0), DARK, 8)
    return p.done()


def bush():
    p = Prop('bush')
    for at, r in (((0, 0, .26), .4), ((.36, .08, .2), .29), ((-.34, .02, .2), .3)):
        p.ball((r, r, r * .9), at, 'shell')
    for i in range(7):
        a = i * 2.4
        p.ball(.05, (.42 * cos(a), .24 * sin(a), .46 + .06 * sin(i)), [CREAM, GOLD, '#e29a8a'][i % 3], 1)
    return p.done()


# ---------------------------------------------------------------- the place

def tinted(kind, at, color=None, turn=0, scale=1):
    """Another one of a prop, with its own Shell color."""
    o = kind.copy()
    bpy.context.collection.objects.link(o)
    o.location, o.rotation_euler, o.scale = at, (0, 0, turn), (scale,) * 3
    if color:
        for slot in o.material_slots:
            if slot.material == SHELL:
                slot.link = 'OBJECT'
                slot.material = paint(color, name=f'Shell {color}')
    return o


def slab(name, outline, top, height, color, round=.06):
    p = Prop(name)
    def make(bm):
        base = bm.faces.new([bm.verts.new((x, y, top - height)) for x, y in outline])
        up = bmesh.ops.extrude_face_region(bm, geom=[base])
        bmesh.ops.translate(bm, vec=(0, 0, height), verts=[v for v in up['geom'] if isinstance(v, bmesh.types.BMVert)])
        edges = [e for e in bm.edges if all(v.co.z > top - height / 2 for v in e.verts)]
        bmesh.ops.bevel(bm, geom=edges, offset=min(round, height * .45), segments=2, affect='EDGES')
    return p.add(make, color, Matrix()).done()


def rounded(x, y, w, d, r, steps=8):
    out = []
    for cx, cy, a in ((1, 1, 0), (-1, 1, 1), (-1, -1, 2), (1, -1, 3)):
        out += [(x + cx * (w / 2 - r) + r * cos((a + i / steps) * pi / 2), y + cy * (d / 2 - r) + r * sin((a + i / steps) * pi / 2)) for i in range(steps + 1)]
    return out


def blob(x, y, w, d, wild=.09, steps=64):
    a, b = random.uniform(0, 6), random.uniform(0, 6)
    return [(x + w / 2 * cos(t) * (1 + wild * sin(3 * t + a) + wild / 2 * sin(5 * t + b)), y + d / 2 * sin(t) * (1 + wild * sin(3 * t + a) + wild / 2 * sin(5 * t + b)))
            for t in (2 * pi * i / steps for i in range(steps))]


def text(words, x, y, size, color, z=.03):
    curve = bpy.data.curves.new(words, 'FONT')
    curve.body, curve.size, curve.extrude = words, size, .004
    curve.offset = size * .012  # a little bolder
    curve.materials.append(paint(color, .8))
    o = bpy.data.objects.new(words, curve)
    o.location = (x, y, z)
    bpy.context.collection.objects.link(o)
    return o


def person(name, x, z, facing, color):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f'{HERE}/../characters/{name}.glb')
    new = [o for o in bpy.data.objects if o not in before]
    shell = paint(color, name=f'Shell {color}')
    holder = bpy.data.objects.new(name.title(), None)
    holder.empty_display_size = .1
    bpy.context.collection.objects.link(holder)
    for o in new:
        for slot in o.material_slots:
            if slot.material and slot.material.name.split('.')[0] == 'Shell':
                slot.material = shell
        if o.parent is None:
            o.parent = holder
    holder.location, holder.rotation_euler = (x, -z, .03), (0, 0, facing)


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()
os.makedirs(f'{HERE}/props', exist_ok=True)
kinds = {'desk': desk(), 'table-2': table(2), 'table-3': table(3), 'table-4': table(4), 'tree': tree(), 'plant': plant(), 'bench': bench(), 'lamp': lamp(), 'coffee': coffee()}
for name, o in kinds.items():
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f'{HERE}/props/{name}.glb', use_selection=True, export_yup=True, export_animations=False, export_texcoords=False)
    o.data.calc_loop_triangles()
    print('PROP', name, len(o.data.loop_triangles))
kinds |= {'cone': cone_tree(), 'bush': bush(), 'stool': stool()}

hall, *offices = plan['areas']
GREENS = ['#7fa65a', '#94b56a', '#6a9150', '#a9bf6b']
left, right = hall['x'] - hall['w'] / 2, hall['x'] + hall['w'] / 2
north, south = hall['d'] / 2, -hall['d'] / 2

slab('Ground', rounded(hall['x'], 0, hall['w'], hall['d'], 3), 0, 1.1, '#e6d8ba', .2)
bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, -1.1))
bpy.context.object.name = 'Table top'
bpy.context.object.data.materials.append(paint('#e9e3d6', .9))

PATH = '#f7efdf'
slab('Main path', rounded(3.6, 0, 52, 6.6, 3.2), .012, .02, PATH, .005)
for name, x, z0, z1, w in (('p1', -8, -7, 0, 2.4), ('p2', 12.6, -7, 0, 2.4), ('p3', 4.8, 0, 7, 2.4), ('p4', 0, -19.5, 0, 2.2), ('p5', -13.5, 0, 14, 2.2), ('p6', 14.5, 0, 15, 2.2)):
    slab(f'Path {name}', rounded(x, -(z0 + z1) / 2, w, z1 - z0, 1), .011, .02, PATH, .005)

LAWNS = [(-19.4, 17.3, 11.4, 9.6), (0, 20.3, 13, 5), (26.5, 16, 12, 12.5), (-19.2, -14.8, 11.8, 13), (24, -15.5, 16, 13), (-13.2, -20, 13, 5), (12.5, -20.5, 9, 4)]
for i, (x, y, w, d) in enumerate(LAWNS):
    slab(f'Lawn {i + 1}', blob(x, y, w, d), .03 + i * .001, .05, mix('#a9c27a', CREAM, .12), .02)
slab('Pond edge', blob(-20, -14.5, 7.8, 6.2, .05), .07, .1, '#d9c9a4', .03)
random.seed(9)
slab('Pond', blob(-20, -14.5, 6.8, 5.3, .05), .085, .05, paint('#7fc4d8', .12), .01)
for x, y, r in ((-21.8, -13.6, .4), (-19.4, -15.6, .32), (-22.4, -14.9, .26)):
    p = Prop('Lily')
    p.disc(r, .02, (x, y, .085), '#7fa65a', .008, 20).ball((.1, .1, .08), (x + .1, y, .14), '#f0b9ae', 1).done()

for area in offices:
    floor = slab(area['name'] + ' floor', rounded(area['x'], -area['z'], area['w'], area['d'], .9), .07, .12, mix(area['color'], CREAM, .45), .03)
    slab(area['name'] + ' inner', rounded(area['x'], -area['z'], area['w'] - .5, area['d'] - .5, .7), .08, .05, mix(area['color'], CREAM, .7), .01)
    front = area['z'] + area['d'] / 2 if area['z'] < 0 else area['z'] - area['d'] / 2
    text(area['name'], area['x'] - area['w'] / 2 + 1, -(front + 1.15) if area['z'] < 0 else -(front - .75), 1.15, NAVY)
    for sx, sz in ((-1, 1), (1, 1), (-1, -1), (1, -1)):
        tinted(kinds['plant'], (area['x'] + sx * (area['w'] / 2 - .55), -(area['z'] + sz * (area['d'] / 2 - .55)), .08), WHITE if sx * sz > 0 else area['color'], sx + sz, 1.15)
text(hall['name'], left + 3.4, 2.05, 1.0, '#8c7c5c')

color_of = {a['id']: a['color'] for a in plan['areas']}
color_of['hall'] = GOLD
for d in plan['desks']:
    tinted(kinds['desk'], (d['x'], -d['z'], .08), color_of[d['id'].split('/')[0]])
SPOTS = ['#d98f7f', '#6fa9a4', GOLD, '#8f7fb5', '#5b9bd0']
for s in plan['spots']:
    where, n = s['id'].split('/spot-')
    color = SPOTS[int(n) - 1] if where == 'hall' else color_of[where]
    base = .08 if where != 'hall' else .012
    slab(f"Rug {s['id']}", blob(s['x'], -s['z'], s['r'] * 2, s['r'] * 2, 0), base + .035, .04, mix(color, CREAM, .35), .012)
    slab(f"Rug {s['id']} inner", blob(s['x'], -s['z'], s['r'] * 2 - .35, s['r'] * 2 - .35, 0), base + .042, .03, mix(color, CREAM, .62), .008)
    tinted(kinds[f"table-{s['size']}"], (s['x'], -s['z'], base), color)
    label = text(s['name'] or ('1:1' if s['size'] == 2 else f"{s['size']} people"), s['x'], -s['z'] - s['r'] - .5, .42, '#6b5d42', .03 if where == 'hall' else .09)
    label.data.align_x = 'CENTER'

# Green things, only where nobody walks.
def is_clear(x, y, room=.5):
    z = -y
    return (left + 1 < x < right - 1 and abs(y) < north - 1 and abs(z) > 3.6
            and not any(abs(x - a['x']) < a['w'] / 2 + room and abs(z - a['z']) < a['d'] / 2 + room + (1.4 if (z - a['z']) * a['z'] < 0 else 0) for a in offices)
            and not (-1.6 < x < 1.6 and z < 0) and not (-15.1 < x < -11.9 and 0 < z < 14.5) and not (12.9 < x < 16.1 and 0 < z < 15.5)
            and math.hypot((x + 20.5) / 4.6, (y + 14.5) / 3.6) > 1)


placed = [(-23.5, 6.6), (-20.5, -9.6), (-16, -14.5), (22, 7.6), (24, -8.6), (20.5, -11)]
for x, y, w, d in LAWNS:
    tries = 0
    count = round(w * d / 13)
    while count and tries < 400:
        tries += 1
        t, r = random.uniform(0, 2 * pi), math.sqrt(random.random()) * .43
        px, py = x + w * r * cos(t), y + d * r * sin(t)
        if not is_clear(px, py, 1) or any(math.hypot(px - a, py - b) < 2.1 for a, b in placed):
            continue
        placed.append((px, py))
        kind = random.choices(['tree', 'cone', 'bush'], [5, 2, 3])[0]
        green = random.choice(GREENS) if kind != 'cone' else '#5d8a5a'
        if kind == 'tree' and random.random() < .22:
            green = random.choice(['#e3b04b', '#e29a8a'])
        tinted(kinds[kind], (px, py, .03), green, random.uniform(0, 6), random.uniform(.95, 1.35) if kind != 'bush' else random.uniform(.9, 1.3))
        count -= 1

for x, y, turn in ((-20.5, -9.9, pi), (-15.9, -14.5, pi / 2), (22, 8.3, 0), (24, -8.4, 0), (-2.4, 14, pi / 2), (2.4, 12, -pi / 2)):
    if is_clear(x, y, .2) or True:
        tinted(kinds['bench'], (x, y, .02), NAVY, turn, 1.1)
for x in (-18, -10.4, -2.7, 3.2, 10.6, 18.9, 26.4):
    for y in (4, -4):
        if not any(abs(x - px) < 1.6 for px in ((-8, 12.6, 0, 5.5, 7, 8.5, 10, -15, -13.5, -12, -10.5) if y > 0 else (4.8, -13.5, 14.5))):
            tinted(kinds['lamp'], (x, y, 0), NAVY)

slab('Coffee floor', blob(-22, 7, 7.4, 5.6, .03), .035, .05, '#e6b98c', .02)
tinted(kinds['coffee'], (-22, 8.1, .035), POT)
for x in (-22.9, -22, -21.1):
    tinted(kinds['stool'], (x, 7, .035), GOLD)
text('Coffee', -23.6, 4.75, .62, DARK, .045)

# People.
COLORS = ['#5b9bd0', '#b5483a', '#7f9648', '#8a6bb0', '#e0a93b', '#3f9a93', '#d4879c', '#34507a', '#c9783a']
desks = {d['id']: d for d in plan['desks']}
for name, place, color in (('coder', 'engineering/desk-2', 5), ('ninja', 'engineering/desk-6', 1), ('mika', 'product/desk-3', 0), ('gus', 'shared-1/desk-4', 3), ('doctor', 'product/desk-2', 5)):
    person(name, desks[place]['x'], desks[place]['z'] - .95, 0, COLORS[color])
for spot, names in (('hall/spot-3', (('astro', 3), ('pip', 5), ('chef', 1))), ('hall/spot-1', (('juno', 1), ('nori', 4))), ('engineering/spot-1', (('builder', 2), ('pilot', 8)))):
    for (name, color), seat in zip(names, plan['seats'][spot]):
        person(name, seat['x'], seat['z'], seat['facing'], COLORS[color])
for name, x, z, facing, color in (('otis', -11.2, 1.6, 1.4, 6), ('moss', -4.2, 7.2 - 4.4, -.6, 4), ('firefighter', 20, -1.9, -.9, 1), ('detective', -21.1, -5.9, 3.4, 8), ('police', 14.5, 7.5, .3, 0), ('soldier', 0, -8, .2, 2)):
    person(name, x, z, facing, COLORS[color])

# The furniture we copied from stays out of sight.
for o in kinds.values():
    bpy.data.objects.remove(o)

# Light, camera, view.
scene = bpy.context.scene
world = scene.world or bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = linear('#fff1dc')
world.node_tree.nodes['Background'].inputs[1].default_value = .5
sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
sun.data.energy, sun.data.angle, sun.data.color = 2.15, .06, (1, .95, .86)
sun.rotation_euler = (.62, -.32, .25)
bpy.context.collection.objects.link(sun)


def camera(name, target, far, down, around, fov):
    cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
    cam.data.sensor_fit, cam.data.angle, cam.data.clip_end = 'VERTICAL', fov, 500
    way = Vector((sin(down) * sin(around), -sin(down) * cos(around), cos(down)))
    cam.location = Vector(target) + way * far
    cam.rotation_euler = way.to_track_quat('Z', 'Y').to_euler()
    bpy.context.collection.objects.link(cam)
    return cam


above = camera('Above', (3.6, -2.6, 0), 73, .72, 0, math.radians(36))
close = camera('Close', (2.5, 2.2, 0), 33, .95, -.42, math.radians(36))
scene.render.engine = 'BLENDER_EEVEE'
scene.view_settings.view_transform = 'Standard'
scene.render.resolution_x, scene.render.resolution_y = 2000, 1250
scene.eevee.taa_render_samples = 32
scene.eevee.use_raytracing = False
for screen in bpy.data.screens:
    for a in screen.areas:
        for space in a.spaces:
            if space.type == 'VIEW_3D':
                space.shading.type = 'MATERIAL'
                space.shading.use_scene_lights = space.shading.use_scene_world = True
                space.overlay.show_overlays = False
                space.region_3d.view_perspective = 'CAMERA'
                space.region_3d.view_camera_zoom = 20
bpy.ops.object.select_all(action='DESELECT')
for cam, file in ((close, 'close.png'), (above, 'above.png')):
    scene.camera = cam
    scene.render.filepath = f'{HERE}/{file}'
    bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/map.blend')
