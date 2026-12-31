"""Makes the office characters: one .glb each, and characters.blend with all of them in a row.

  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python build.py
  ... --python build.py -- rigged     the same with a skeleton and animations, in rigged/ (see rig.py)

Blender has z up and they look along -y, which is +z in the .glb files: the same as the app expects.
In each file the node "Body" is what bobs, and the material "Shell" gets the colour of the team.
"""
import math
import os
import sys
from math import cos, sin, pi, radians as rad

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
RIGGED = 'rigged' in sys.argv
CREAM, NAVY, GOLD, INK = '#f6ecd6', '#22344f', '#e3a835', '#1c2230'
HEAD = Vector((0, 0, 1.17))  # the middle of the head
HX, HY, HZ = 0.45, 0.41, 0.40


def linear(code):
    c = [int(code[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def paint(name, code, rough=0.6):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = linear(code)
    shader.inputs['Roughness'].default_value = rough
    m.diffuse_color = linear(code)
    return m


def smooth(a, b, x):
    t = max(0, min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


class Character:
    def __init__(self, name, shell):
        self.name, self.parts, self.paints = name, [], {}
        self.bone = None  # what the next parts hang on; None finds out from where they are
        self.shell = paint('Shell', shell)

    def paint(self, code, rough=0.6):
        if code == 'shell':
            return self.shell
        if code not in self.paints:
            self.paints[code] = paint(f'{self.name} {code[1:]}', code, rough)
        return self.paints[code]

    def mesh(self, verts, faces, color, rough=0.6, matrix=None):
        data = bpy.data.meshes.new('part')
        data.from_pydata(verts, [], faces)
        if matrix:
            data.transform(matrix)
        data.materials.append(self.paint(color, rough))
        data.shade_smooth()
        o = bpy.data.objects.new('part', data)
        bpy.context.collection.objects.link(o)
        o['bone'] = self.bone or ''
        self.parts.append(o)
        return o

    def grid(self, at, rows, cols, color, rough=0.6, matrix=None, ends=True):
        """A closed surface from at(v, angle); v goes 0..1 from one end to the other."""
        verts = [tuple(at(r / rows, 2 * pi * c / cols)) for r in range(rows + 1) for c in range(cols)]
        faces = [(r * cols + c, (r + 1) * cols + c, (r + 1) * cols + (c + 1) % cols, r * cols + (c + 1) % cols)
                 for r in range(rows) for c in range(cols)]
        if ends:
            for r, turn in ((0, 1), (rows, -1)):
                middle = sum((Vector(verts[r * cols + c]) for c in range(cols)), Vector()) / cols
                verts.append(tuple(middle))
                n = len(verts) - 1
                faces += [(n, r * cols + c, r * cols + (c + 1) % cols)[::turn] for c in range(cols)]
        return self.mesh(verts, faces, color, rough, matrix)

    def ball(self, at, size, color, turn=None, cols=16, rough=0.6):
        size = Vector((size,) * 3 if isinstance(size, (int, float)) else size)
        m = Matrix.Translation(at) @ (turn.to_matrix().to_4x4() if turn else Matrix()) @ Matrix.Diagonal((*size, 1))
        return self.grid(lambda v, a: (sin(pi * (v * .98 + .01)) * cos(a), sin(pi * (v * .98 + .01)) * sin(a), cos(pi * (v * .98 + .01))),
                         max(6, cols // 2), cols, color, rough, m)

    def lathe(self, profile, color, cols=32, squash=0.88, at=(0, 0, 0)):
        """Turns (radius, height) points into a body, through a soft curve."""
        points = curve([Vector((r, 0, z)) for r, z in profile], 4)
        return self.grid(lambda v, a: (at[0] + cos(a) * points[round(v * (len(points) - 1))].x,
                                       at[1] + sin(a) * points[round(v * (len(points) - 1))].x * squash,
                                       at[2] + points[round(v * (len(points) - 1))].z), len(points) - 1, cols, color)

    def tube(self, points, radii, color, cols=10, steps=4, flat=1, rough=0.6):
        """A soft tube with round ends."""
        points = [Vector(p) for p in points]
        path = curve(points, steps) if len(points) > 2 else [points[0].lerp(points[1], i / 6) for i in range(7)]
        n = len(path) - 1
        frames, normal = [], None
        for i, p in enumerate(path):
            along = (path[min(i + 1, n)] - path[max(i - 1, 0)]).normalized()
            if normal is None:
                normal = along.orthogonal().normalized() if abs(along.y) > .9 else Vector((0, 1, 0))
            normal = (normal - along * normal.dot(along)).normalized()
            frames.append((p, along, normal, along.cross(normal)))
        size = lambda t: radii[0] + (radii[1] - radii[0]) * t if len(radii) == 2 else pick(radii, t)
        rings = [(0, -cos(k * pi / 8), sin(k * pi / 8)) for k in range(1, 4)]
        rings += [(i, 0, 1) for i in range(n + 1)]
        rings += [(n, sin(k * pi / 8), cos(k * pi / 8)) for k in range(1, 4)]
        verts = []
        for i, push, wide in rings:
            p, along, nor, side = frames[i]
            r = size(i / n)
            for c in range(cols):
                a = 2 * pi * c / cols
                verts.append(p + along * push * r + (nor * cos(a) * flat + side * sin(a)) * r * wide)
        return self.grid(lambda v, a: verts[round(v * (len(rings) - 1)) * cols + round(a / 2 / pi * cols) % cols], len(rings) - 1, cols, color, rough)

    def ring(self, at, radius, thick, color, turn=None, cols=28, squash=1, thin=10):
        verts, faces = [], []
        for i in range(cols):
            for k in range(thin):
                a, b = 2 * pi * i / cols, 2 * pi * k / thin
                verts.append(((radius + thick * cos(b)) * cos(a), (radius + thick * cos(b)) * sin(a) * squash, thick * sin(b)))
                n, m = (i + 1) % cols, (k + 1) % thin
                faces.append((i * thin + k, n * thin + k, n * thin + m, i * thin + m))
        return self.mesh(verts, faces, color, matrix=Matrix.Translation(at) @ (turn.to_matrix().to_4x4() if turn else Matrix()))

    # The parts everybody has

    def head(self, skin):
        self.skin, self.bone = skin, 'head'  # and so is what comes after it
        self.grid(lambda v, a: on_head(a, 90 - 180 * (.01 + v * .98)), 20, 32, skin)

    def hair(self, line, thick, color, cols=56, rows=12, waves=0, depth=0, flare=0, whorl=0):
        """Grows from the top of the head to line(angle), in degrees above the middle. The angle is 0 in front."""
        def at(v, a):
            v = .02 + .98 * v
            front = (a + pi / 2 + pi) % (2 * pi) - pi
            low = line(front)
            el = 90 - min(1, v * 1.02) * (90 - low)
            fat = thick(front, el) if callable(thick) else thick
            fat *= 1 + depth * v * cos(waves * front + whorl * v)
            fat *= math.sqrt(max(0, 1 - v ** 7)) if v < .999 else 0
            p = on_head(a, el, fat - .012 * smooth(.93, 1, v))
            if flare and el < 5:
                grow = 1 + flare * smooth(5, -70, el)
                p.x *= grow
                p.y *= grow
            return p
        return self.grid(at, rows, cols, color, 0.55)

    def face(self, eyes=INK, wide=22, high=-5, size=1, brows=None, smile=1, blush='#ee9a83', nose=True, tilt=0):
        for s in (-1, 1):
            p, turn = on_face(s * wide, high, .004)
            self.ball(p, (.044 * size, .062 * size, .022), eyes, turn, 18, .25)
            for x, y, r in ((-.014, .024, .0155), (.015, -.022, .008)):
                g = p + turn.to_matrix() @ Vector((x * size, y * size, .021))
                self.ball(g, r * size, '#ffffff', turn, 8, .2)
            if blush:
                p, turn = on_face(s * (wide + 15), high - 14, -.002)
                self.ball(p, (.058, .036, .010), blush, turn, 16)
            if brows:
                ends = [on_face(s * (wide + d), high + 15.5 + h * 1.1 - tilt * d, .008)[0] for d, h in ((-6, 1.5), (0, 2.2), (6, -.6))]
                self.tube(ends, (.0125, .010), brows, 8, 4)
        if smile:
            ends = [on_face(x * smile, high - 15 + abs(x) ** 2 * .055, .003)[0] for x in (-7, -3.5, 0, 3.5, 7)]
            self.tube(ends, (.0105, .0105), '#7a3b34', 8, 3)
        if nose:
            p, turn = on_face(0, high - 6, .010)
            self.ball(p, (.030, .024, .026), mix(self.skin, '#d9714f', .22), turn, 14)

    def ears(self, color):
        for s in (-1, 1):
            p = on_head(-pi / 2 + s * rad(88), -8, .012)
            self.ball(p, (.052, .066, .08), color, cols=16)

    def legs(self, trousers, shoes, sole=CREAM):
        for s in (-1, 1):
            self.bone = 'leg.L' if s > 0 else 'leg.R'
            self.tube([(s * .125, 0, .36), (s * .13, 0, .13)], (.112, .098), trousers, 16)
            self.ball((s * .137, -.04, .075), (.112, .165, .080), shoes, cols=20)
            self.ball((s * .137, -.04, .032), (.120, .174, .034), sole, cols=20)
        self.bone = None

    def torso(self, color, hem=None, wide=1, profile=None):
        w = wide
        self.shape = profile or [(.02, .27), (.20 * w, .272), (.283 * w, .30), (.300 * w, .38), (.285 * w, .52), (.245 * w, .67), (.19 * w, .78), (.13, .84), (.02, .85)]
        self.lathe(self.shape, color)
        if hem:
            self.ring((0, 0, .315), .268 * w, .036, hem, squash=.88)

    def patch(self, low, high, half, color, middle=0, out=.010, rows=10, cols=16):
        """Cloth on the front of the torso, its edges tucked in; half(height) is how far it goes to each side, in degrees."""
        line = curve([Vector((r, 0, z)) for r, z in self.shape], 8)
        verts, faces = [], []
        for i in range(rows + 1):
            z = low + (high - low) * i / rows
            k = next(k for k in range(8, len(line) - 1) if line[k + 1].z >= z)
            t = (z - line[k].z) / max(1e-6, line[k + 1].z - line[k].z)
            radius = line[k].x + (line[k + 1].x - line[k].x) * t
            for j in range(cols + 1):
                u = 2 * j / cols - 1
                edge = abs(2 * i / rows - 1) if half(z) >= 180 else max(abs(u), abs(2 * i / rows - 1))
                far = radius + (out if edge < .99 else -.006)
                a = rad(-90 + middle + u * half(z))
                verts.append((cos(a) * far, sin(a) * far * .88, z))
                if i < rows and j < cols:
                    n = i * (cols + 1) + j
                    faces.append((n, n + 1, n + cols + 2, n + cols + 1))
        return self.mesh(verts, faces, color)

    def arms(self, sleeve, hand, cuff=None, left=None, right=None):
        self.shoulders, self.hands = {}, {}
        for s, way in ((1, left), (-1, right)):
            self.bone = 'arm.L' if s > 0 else 'arm.R'
            path = way or [(.20, 0, .715), (.315, -.005, .60), (.365, -.05, .455)]
            path = [Vector((s * x, y, z)) for x, y, z in path]
            self.tube(path, (.088, .078), sleeve, 14)
            along = (path[-1] - path[-2]).normalized()
            turn = Vector((0, 0, 1)).rotation_difference(along).to_euler()
            if cuff:
                self.ring(path[-1] + along * .045, .064, .024, cuff, turn, 18, thin=8)
            self.ball(path[-1] + along * .115, (.074, .074, .082), hand, turn, 16)
            self.shoulders[self.bone], self.hands[self.bone] = path[0], path[-1] + along * .115
        self.bone = None

    def finish(self, x, y):
        if RIGGED:
            rig.weigh(self)
        bpy.ops.object.select_all(action='DESELECT')
        for o in self.parts:
            o.select_set(True)
        body = self.parts[0]
        bpy.context.view_layer.objects.active = body
        bpy.ops.object.join()
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode='OBJECT')
        count = lambda: sum(len(p.vertices) - 2 for p in body.data.polygons)
        if count() > 15000:
            fewer = body.modifiers.new('Fewer', 'DECIMATE')
            fewer.ratio = 14800 / count()
            bpy.ops.object.modifier_apply(modifier='Fewer')
        if RIGGED:
            body.name = 'Body'
            rig.finish(self, body, x, y)
            return
        root = bpy.data.objects.new(self.name, None)
        root.empty_display_size = .2
        bpy.context.collection.objects.link(root)
        body.parent, body.name = root, 'Body'
        root.select_set(True)
        bpy.ops.export_scene.gltf(filepath=f'{HERE}/{self.name.lower()}.glb', use_selection=True, export_yup=True, export_animations=False, export_texcoords=False)
        top = max(v.co.z for v in body.data.vertices)
        self.body = body
        print(f'MADE {self.name}: {count()} triangles, {top:.2f} high')
        body.name, self.shell.name = f'{self.name} body', f'{self.name} shell'
        root.location = (x, y, 0)
        self.top = top


def curve(points, steps):
    out = []
    for i in range(len(points) - 1):
        a, b, c, d = points[max(i - 1, 0)], points[i], points[i + 1], points[min(i + 2, len(points) - 1)]
        for k in range(steps):
            t = k / steps
            out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out + [points[-1]]


def pick(values, t):
    i = min(int(t * (len(values) - 1)), len(values) - 2)
    return values[i] + (values[i + 1] - values[i]) * (t * (len(values) - 1) - i)


def mix(a, b, t):
    return '#' + ''.join(f'{round(int(a[i:i + 2], 16) * (1 - t) + int(b[i:i + 2], 16) * t):02x}' for i in (1, 3, 5))


def on_head(a, el, out=0):
    """A point on the head: fuller at the cheeks than at the top."""
    e = rad(el)
    low = smooth(35, -35, el)
    n = Vector((cos(e) * cos(a), cos(e) * sin(a), sin(e)))
    return HEAD + Vector((n.x * HX * (.95 + .07 * low), n.y * HY * (.97 + .04 * low), n.z * HZ)) + n * out


def on_face(side, el, out=0):
    a = -pi / 2 + rad(side)
    p = on_head(a, el, out)
    n = (on_head(a + .02, el) - on_head(a - .02, el)).cross(on_head(a, el + 1) - on_head(a, el - 1)).normalized()
    x = Vector((0, 0, 1)).cross(n).normalized()
    return p, Matrix((x, n.cross(x), n)).transposed().to_euler()


def bump(x, middle, wide):
    return math.exp(-((x - middle) / wide) ** 2)


# The characters

def mika():
    """Auburn hair in a big bun, freckles, long cardigan."""
    c = Character('Mika', '#5b9bd0')
    hair = '#a24a2a'
    c.legs(NAVY, GOLD)
    c.torso('shell', 'shell')
    c.patch(.40, .815, lambda z: 2 + 40 * smooth(.38, .82, z), CREAM)  # the shirt in the opening of the cardigan
    for z, y in ((.345, -.266), (.44, -.262), (.535, -.250)):
        c.ball((.050 + (z - .345) * .16, y, z), (.021, .014, .021), GOLD, cols=10)
    c.arms('shell', '#f3c7a5', CREAM)
    c.head('#f3c7a5')
    c.ears('#f3c7a5')
    side = lambda f: 34 - 60 * smooth(.75, 1.35, abs(f)) - 14 * smooth(1.5, 2.6, abs(f)) - 15 * bump(f, .55, .33) - 10 * bump(f, -.75, .22)
    c.hair(side, .062, hair, waves=9, depth=.10, whorl=1.5)
    for s in (-1, 1):  # loose strands in front of the ears
        c.tube([on_head(-pi / 2 + s * 1.12, 14, .020), on_head(-pi / 2 + s * 1.20, -8, .030), on_head(-pi / 2 + s * 1.13, -30, .028)], (.050, .040, .010), hair, 10)
    c.ring((0, .10, 1.605), .115, .038, GOLD, Matrix.Rotation(rad(-14), 3, 'X').to_euler())
    c.ball((0, .135, 1.725), (.185, .18, .15), hair, cols=24)
    c.face(brows=hair, eyes='#3b2417')
    for x, y in ((-31, -13), (-36, -11), (-34, -16), (31, -13), (36, -11), (34, -16)):
        p, turn = on_face(x, y, .009)
        c.ball(p, (.0075, .0075, .004), '#b9683f', turn, 8)
    return c


def otis():
    """A cloud of dark curls, round golden glasses, knitted vest and bow tie."""
    c = Character('Otis', '#7f9648')
    skin, hair = '#9a6240', '#2b1c18'
    c.legs('#b9a47c', '#6b3d26')
    c.torso('shell', 'shell')
    c.ring((0, 0, .795), .13, .04, CREAM, squash=.88)
    for s in (-1, 1):
        c.ball((s * .062, -.182, .765), (.062, .032, .044), GOLD, Matrix.Rotation(s * rad(12), 3, 'Y').to_euler(), 16)
    c.ball((0, -.197, .765), (.026, .026, .028), mix(GOLD, '#8a5a10', .35), cols=12)
    c.arms(CREAM, skin, CREAM)
    c.head(skin)
    c.ears(skin)
    back = lambda f: 27 - 50 * smooth(.95, 1.5, abs(f))
    c.hair(back, .06, hair, cols=40, rows=10)
    golden = pi * (3 - math.sqrt(5))
    count = 62
    for i in range(count):  # curls, evenly over everything above the hairline
        el = math.degrees(math.asin(1 - 1.55 * (i + .5) / count))
        a = i * golden
        front = (a + pi / 2 + pi) % (2 * pi) - pi
        if el < back(front) - 1:
            continue
        r = .098 + .020 * sin(i * 2.4)
        c.ball(on_head(a, el, .075 + .02 * cos(i * 1.7)), (r, r, r * .94), hair if i % 3 else '#38251f', cols=14)
    c.face(brows=hair, blush='#c4603f', eyes='#17110f', smile=1.25)
    for s in (-1, 1):
        p, turn = on_face(s * 22, -5, .040)
        c.ring(p, .098, .0115, GOLD, turn, 28, thin=8)
        c.tube([on_face(s * 36, -4, .038)[0], on_face(s * 58, -3, .028)[0], on_face(s * 82, -3, .024)[0]], (.010, .010), GOLD, 8)
    c.tube([on_face(-9.5, -3, .044)[0], on_face(0, -1.5, .05)[0], on_face(9.5, -3, .044)[0]], (.0105, .0105), GOLD, 8)
    return c


def juno():
    """A sleek ink-blue bob with a fringe, and a golden beret."""
    c = Character('Juno', '#b5483a')
    skin, hair = '#f6d3b0', '#26324e'
    c.legs(CREAM, NAVY)
    c.torso('shell', profile=[(.02, .25), (.25, .25), (.325, .275), (.318, .35), (.275, .52), (.235, .68), (.185, .78), (.13, .84), (.02, .85)])
    c.ring((0, 0, .80), .125, .048, 'shell', squash=.9)  # a roll neck
    for low, high in ((.33, .385), (.44, .495)):  # stripes
        c.patch(low, high, lambda z: 180, CREAM, rows=4, cols=32)
    c.arms('shell', skin)
    c.head(skin)
    line = lambda f: 13 - 57 * smooth(.80, 1.02, abs(f)) + 3.0 * cos(f * 9) * (abs(f) < .8)
    c.hair(line, .058, hair, cols=72, rows=14, flare=.20, waves=14, depth=.05)
    tip = Matrix.Rotation(rad(-15), 3, 'Y') @ Matrix.Rotation(rad(-9), 3, 'X')
    c.ring((-.045, .055, 1.545), .315, .045, mix(GOLD, '#8a5a10', .25), tip.to_euler(), 36)
    c.ball((-.075, .065, 1.60), (.425, .41, .115), GOLD, tip.to_euler(), 36)
    c.tube([(-.095, .055, 1.70), (-.105, .05, 1.765)], (.022, .018), GOLD, 10)
    c.face(brows=None, eyes='#20283c', high=-8)
    return c


def gus():
    """A grand white moustache under a ribbed beanie with a pompom."""
    c = Character('Gus', '#8a6bb0')
    skin, hair = '#eab391', '#efe9dd'
    c.legs('#4d5a6b', '#7b4a2c')
    c.torso('shell', 'shell', wide=1.14)
    for s in (-1, 1):  # braces
        c.tube([(s * .14, -.155, .76), (s * .155, -.245, .60), (s * .15, -.298, .36)], (.024, .024), NAVY, 10, flat=.6)
        c.ball((s * .15, -.302, .385), (.030, .014, .030), GOLD, cols=12)
    c.arms('shell', skin, 'shell')
    c.head(skin)
    c.ears(skin)
    c.hair(lambda f: 45 - 72 * smooth(1.05, 1.45, abs(f)), .045, hair, waves=12, depth=.16)
    c.hair(lambda f: 27 - 7 * smooth(.6, 2.6, abs(f)), .078, NAVY, cols=72, rows=10, waves=18, depth=.10)
    c.grid(lambda v, a: on_head(a, 26 - 7 * smooth(.6, 2.6, abs((a + pi / 2 + pi) % (2 * pi) - pi)) + 7.5 * cos(2 * pi * v),
                                .078 + .034 * sin(2 * pi * v) + .006 * cos(a * 18)), 8, 72, GOLD, ends=False)
    c.ball((0, .01, 1.70), .118, CREAM, cols=20)
    for i in range(18):
        el, a = math.asin(1 - 1.5 * (i + .5) / 18), i * 2.4
        c.ball((.075 * cos(el) * cos(a), .01 + .075 * cos(el) * sin(a), 1.70 + .075 * sin(el)), .062, CREAM, cols=10)
    c.face(brows=hair, smile=0, high=-3, nose=False, tilt=.15)
    p, turn = on_face(0, -11, .03)
    c.ball(p, (.052, .043, .046), mix(skin, '#d9714f', .30), turn, 18)
    for s in (-1, 1):
        c.tube([on_face(s * 1.5, -19, .025)[0], on_face(s * 11, -22, .045)[0], on_face(s * 22, -22, .035)[0], on_face(s * 29, -15, .028)[0]], (.040, .056, .040, .010), hair, 12)
    return c


def pip():
    """A fox with a proud tail and a golden scarf."""
    c = Character('Pip', '#3f9a93')
    fur, dark = '#dd7a35', '#4a2a22'
    c.legs(fur, dark, dark)
    c.torso('shell', 'shell')
    c.arms('shell', dark, 'shell')
    c.head(fur)
    for s in (-1, 1):
        c.ball(on_face(s * 34, -34, -.085)[0], (.185, .145, .135), CREAM, cols=20)  # cheeks
        base = on_head(-pi / 2 + s * rad(72), 48)
        lean = Matrix.Rotation(s * rad(20), 4, 'Y')
        ear = lambda w, h, d, col, y: c.grid(
            lambda v, a: (w * cos(a) * (1 - v ** 1.5) ** .8, d * sin(a) * (1 - v ** 1.5) ** .8 + y * (1 - .6 * v), h * v - .10 * (1 - v)), 10, 20, col,
            matrix=Matrix.Translation(base + Vector((-s * .035, .02, -.05))) @ lean)
        ear(.155, .39, .085, fur, 0)
        ear(.105, .31, .060, CREAM, -.048)
        tip = base + Vector((-s * .035, .02, -.05)) + (lean @ Vector((0, 0, .335)))
        c.ball(tip, (.052, .037, .072), dark, lean.to_euler(), 14)
    p, turn = on_face(0, -17, .005)
    c.ball(p + Vector((0, .02, 0)), (.125, .15, .088), CREAM, cols=24)
    c.ball(p + Vector((0, -.125, .045)), (.042, .032, .031), INK, cols=16, rough=.25)
    m = p + Vector((0, -.122, -.022))
    for s in (-1, 1):
        c.tube([m, m + Vector((s * .022, .004, -.017)), m + Vector((s * .05, .02, -.008))], (.008, .007), '#6b332c', 8)
    c.face(smile=0, nose=False, high=5, wide=25, blush=mix(fur, '#e4573a', .45), brows=dark)
    c.bone = 'spine'
    c.ring((0, 0, .80), .165, .068, GOLD, squash=.92)
    c.tube([(.10, -.18, .77), (.13, -.265, .66), (.125, -.285, .53)], (.055, .062, .058), GOLD, 12, flat=.5)
    tail = [(0, .18, .38), (.16, .36, .34), (.42, .46, .44), (.56, .44, .68), (.50, .40, .92)]
    c.bone, c.tail = 'tail', [Vector(tail[0]), Vector(tail[2])]
    c.tube(tail, (.06, .13, .175, .155, .05), fur, 18)
    c.tube([(.560, .436, .72), (.545, .42, .83), (.475, .39, .99)], (.158, .128, .02), CREAM, 18)
    return c


def moss():
    """A little forest creature with two leaves on its head, in a big sweater."""
    c = Character('Moss', '#e0a93b')
    skin, leaf = '#a9c98a', '#5d8a3c'
    for s in (-1, 1):
        c.ball((s * .15, -.05, .085), (.135, .175, .088), mix(skin, leaf, .5), cols=20)
    c.lathe([(.02, .12), (.24, .12), (.345, .16), (.37, .28), (.345, .46), (.28, .64), (.20, .77), (.13, .83), (.02, .84)], 'shell')
    c.ring((0, 0, .185), .325, .045, 'shell', squash=.88)
    c.ring((0, 0, .79), .155, .058, 'shell', squash=.9)
    p = [(.24, 0, .69), (.375, -.02, .56), (.415, -.07, .42)]
    c.arms('shell', skin, 'shell', p, p if RIGGED else [(.24, 0, .69), (.41, -.03, .70), (.52, -.06, .86)])  # waves
    c.head(skin)
    c.face(eyes='#23301f', size=1.22, wide=27, high=-3, smile=1.25, blush='#e9a07c', nose=False)
    for x, el, r in ((-20, 38, .034), (6, 46, .024), (24, 36, .028), (150, 20, .05), (195, 38, .04), (215, 6, .034)):
        q, turn = on_face(x, el, 0)
        c.ball(q, (r, r, .010), mix(skin, leaf, .45), turn, 14)
    top = HEAD + Vector((0, .02, HZ - .02))
    c.tube([top, top + Vector((.0, 0, .08)), top + Vector((.012, 0, .15))], (.030, .024), leaf, 10)
    for turn, long, col, up in ((20, .50, leaf, 24), (190, .42, '#79a64c', 32)):
        m = Matrix.Translation(top + Vector((.012, 0, .14))) @ Matrix.Rotation(rad(turn), 4, 'Z') @ Matrix.Rotation(rad(-up), 4, 'Y')

        def blade(v, a, long=long):
            w = .185 * sin(pi * v ** .75) ** .8 + .004
            y = w * cos(a)
            return (long * v, y, .016 * sin(a) - .22 * v * v * long + 1.1 * y * y)
        c.grid(blade, 14, 16, col, matrix=m)
        c.tube([m @ Vector((long * v, 0, .017 - .22 * v * v * long)) for v in (.02, .3, .6, .88)], (.012, .005), mix(col, CREAM, .4), 8)
    return c


def nori():
    """A charcoal cat with a cream muzzle, listening to music on golden headphones."""
    c = Character('Nori', '#5b9bd0')
    fur, pink = '#4a4f63', '#e9a196'
    c.legs(fur, CREAM, CREAM)
    c.torso('shell', 'shell')
    c.arms('shell', CREAM, 'shell')
    c.head(fur)
    for s in (-1, 1):
        m = Matrix.Translation(on_head(-pi / 2 + s * rad(80), 46) + Vector((-s * .02, .0, -.06))) @ Matrix.Rotation(s * rad(24), 4, 'Y')
        for w, h, d, y, col in ((.165, .30, .085, 0, fur), (.105, .22, .055, -.048, pink)):
            c.grid(lambda v, a: (w * cos(a) * (1 - v ** 1.4) ** .75, d * sin(a) * (1 - v ** 1.4) ** .75 + y * (1 - .6 * v), h * v - .10 * (1 - v)), 10, 18, col, matrix=m)
    for s in (-1, 1):
        c.ball(on_face(s * 8, -21, -.018)[0], (.085, .062, .058), CREAM, cols=18)
        for tilt in (-3, 5):  # whiskers
            c.tube([on_face(s * 24, -20 + tilt, .010)[0], on_face(s * 40, -19 + tilt * 1.6, .055)[0], on_face(s * 50, -18 + tilt * 2.2, .11)[0]], (.0055, .004), CREAM, 6, 3)
    p, turn = on_face(0, -14, .035)
    c.ball(p, (.030, .021, .020), pink, turn, 14)
    c.face(eyes='#141823', high=1, wide=24, smile=0, nose=False, blush='#a8716f', size=1.12)
    for s in (-1, 1):  # a ring of gold around each eye, or they drown in the fur
        p, turn = on_face(s * 24, 1, -.006)
        c.ball(p, (.066, .086, .016), '#f0c258', turn, 20)
    for x in (-9, 0, 9):  # stripes
        c.tube([on_face(x, 34, .004)[0], on_face(x * 1.25, 52, .004)[0]], (.013, .010), mix(fur, INK, .6), 8)
    band = [on_head(0 if t < 0 else pi, 90 - abs(t), .055) for t in range(-90, 91, 15)]
    c.tube(band, (.030, .030), GOLD, 10, 2)
    for s in (-1, 1):
        c.ball(on_head(-pi / 2 + s * pi / 2, -4, .045), (.065, .135, .145), GOLD, cols=20)
        c.ball(on_head(-pi / 2 + s * pi / 2, -4, .090), (.045, .090, .098), CREAM, cols=16)
    c.bone, c.tail = 'tail', [Vector((0, .18, .36)), Vector((-.42, .42, .42))]
    c.tube([(0, .18, .36), (-.18, .36, .30), (-.42, .42, .42), (-.47, .38, .68), (-.36, .34, .84)], (.055, .062), fur, 12)
    c.ball((-.36, .34, .84), (.068, .068, .078), CREAM, cols=14)
    return c


def hood_part(c, low, high, out, color, rows=8):
    """Cloth around the lower head, from low to high(angle) degrees."""
    def at(v, a):
        f = (a + pi / 2 + pi) % (2 * pi) - pi
        el = low + (high(f) - low) * v
        return on_head(a, el, out * math.sqrt(max(0, 1 - v ** 6)) - .010 * smooth(.9, 1, v))
    c.grid(at, rows, 48, color)


def ninja():
    """Only the eyes show: dark wraps, and a headband and tunic in the team colour."""
    c = Character('Ninja', '#b5483a')
    skin, cloth = '#efc39c', '#2c3348'
    c.legs(cloth, cloth, '#1d2333')
    for s in (-1, 1):
        for z in (.17, .215):
            c.ring((s * .128, 0, z), .095, .018, CREAM, cols=18, thin=8)
    c.torso('shell', 'shell')
    c.patch(.42, .82, lambda z: 2 + 42 * smooth(.40, .84, z), cloth)
    c.ring((0, 0, .455), .272, .040, cloth, squash=.89)
    c.ball((.05, -.268, .455), (.062, .036, .052), cloth, cols=14)
    for x, z in ((.02, .33), (.115, .34)):
        c.tube([(.05, -.285, .44), (x + .01, -.305, .39), (x, -.312, z)], (.028, .034), cloth, 8, flat=.5)
    c.arms('shell', cloth, CREAM)
    c.head(skin)
    c.hair(lambda f: 13 - 26 * smooth(.75, 1.2, abs(f)), .052, cloth, rows=12, cols=60)
    hood_part(c, -89, lambda f: -20 + 12 * smooth(.75, 1.2, abs(f)), .050, cloth)
    band = [on_head(a / 40 * 2 * pi, 21, .052) for a in range(41)]
    c.grid(lambda v, a: on_head(a, 21 + 7.5 * cos(2 * pi * v), .050 + .020 * sin(2 * pi * v)), 10, 48, 'shell', ends=False)
    knot = on_head(pi / 2, 21, .085)
    c.ball(knot, (.062, .045, .055), 'shell', cols=14)
    for s, drop in ((-1, -.05), (1, -.13)):
        c.tube([knot, knot + Vector((s * .13, .13, .03)), knot + Vector((s * .27, .22, drop))], (.03, .052, .044), 'shell', 12, flat=.4)
    c.face(eyes='#1d1712', high=-3, smile=0, nose=False, blush=None, brows='#2b1d18', size=1.08)
    return c


def coder():
    """Messy hair, square glasses, a hoodie, and a laptop that never closes."""
    c = Character('Coder', '#7f9648')
    skin, hair = '#f2c8a2', '#7a4b2a'
    c.legs('#3d5273', CREAM, '#ffffff')
    c.torso('shell', 'shell')
    c.tube([(-.17, -.09, .80), (-.215, .06, .84), (-.12, .20, .86), (0, .235, .86), (.12, .20, .86), (.215, .06, .84), (.17, -.09, .80)],
           (.055, .085, .10, .105, .10, .085, .055), 'shell', 14)  # the hood, down
    for s in (-1, 1):
        c.tube([(s * .062, -.185, .775), (s * .07, -.235, .68), (s * .066, -.258, .60)], (.012, .012), CREAM, 8)
        c.ball((s * .066, -.262, .585), (.017, .015, .026), GOLD, cols=10)
    way = [(.20, 0, .715), (.33, -.06, .56), (.255, -.27, .475)]
    c.arms('shell', skin, 'shell', *(() if RIGGED else (way, way)))
    c.bone = 'hold'  # the laptop: open, or closed in one hand when the arms have to move like everybody's
    flat = Matrix.Translation((0, -.42, .455)) @ Matrix.Rotation(rad(6), 4, 'X')

    def slab(m, w, d, h, color):  # a box with soft corners
        def at(v, a):
            power = lambda t: math.copysign(abs(t) ** .35, t)
            k = sin(pi * (.02 + .96 * v)) ** .3
            return (w * power(cos(a)) * k, d * power(sin(a)) * k, h * cos(pi * (.02 + .96 * v)))
        c.grid(at, 8, 28, color, .4, m)
    if RIGGED:
        flat = Matrix.Translation(rig.HAND + Vector((.035, -.01, -.13))) @ Matrix.Rotation(rad(82), 4, 'Y') @ Matrix.Rotation(rad(90), 4, 'Z')
    slab(flat, .235, .155, .016, '#c9ced8')
    slab(flat @ Matrix.Translation((0, .035, .010)), .195, .080, .010, NAVY)
    lid = flat @ (Matrix.Translation((0, 0, .026)) if RIGGED else Matrix.Translation((0, -.150, .012)) @ Matrix.Rotation(rad(112), 4, 'X') @ Matrix.Translation((0, .150, 0)))
    slab(lid, .235, .155, .013, '#c9ced8')
    if not RIGGED:
        slab(lid @ Matrix.Translation((0, 0, -.009)), .210, .130, .008, '#9fd6f2')
    c.ball(lid @ Vector((0, 0, .012)), (.032, .010, .032), GOLD, cols=14)
    c.head(skin)
    c.ears(skin)
    line = lambda f: 30 - 48 * smooth(.95, 1.45, abs(f)) - 16 * smooth(1.6, 2.6, abs(f)) + 4 * cos(f * 8)
    c.hair(line, .062, hair, waves=11, depth=.12, whorl=2)
    for i, (f, el, lean, long) in enumerate(((-38, 44, -60, .17), (-8, 50, -40, .19), (24, 46, 40, .18), (60, 48, 70, .16), (-80, 50, -90, .16),
                                             (110, 52, 100, .16), (150, 55, 170, .17), (-140, 55, -150, .17), (0, 82, 30, .19), (180, 74, 190, .16))):
        base = on_head(rad(f - 90), el, .025)
        way = Vector((sin(rad(lean)), -cos(rad(lean)), 0))
        out = (base - HEAD).normalized()
        c.tube([base, base + out * long * .45 + way * long * .30, base + out * long * .62 + way * long * .95], (.088, .070, .012), hair if i % 2 else mix(hair, '#c98a4e', .25), 10)
    c.face(brows=hair, eyes='#2b1d14')
    for s in (-1, 1):
        p, turn = on_face(s * 22, -5, .042)
        m = Matrix.Translation(p) @ turn.to_matrix().to_4x4()
        def rim(v, a):
            power = lambda t: math.copysign(abs(t) ** .55, t)
            k = 1 + .14 * cos(2 * pi * v)
            return (.100 * power(cos(a)) * k, .082 * power(sin(a)) * k, .014 * sin(2 * pi * v))
        c.grid(rim, 8, 28, NAVY, .35, m, ends=False)
        c.tube([on_face(s * 37, -3, .040)[0], on_face(s * 58, -3, .030)[0], on_face(s * 82, -3, .024)[0]], (.013, .012), NAVY, 8)
    c.tube([on_face(-9, -3, .046)[0], on_face(0, -1.5, .052)[0], on_face(9, -3, .046)[0]], (.013, .013), NAVY, 8)
    return c


def soldier():
    """A round olive helmet with the strap done up, a plain uniform and big boots."""
    c = Character('Soldier', '#c9783a')
    skin, olive, strap = '#c98d62', '#66713f', '#4a3a28'
    c.legs(olive, strap, '#2d241b')
    for s in (-1, 1):
        c.ring((s * .13, 0, .175), .105, .030, olive, cols=20, thin=8)
    c.torso('shell', 'shell')
    c.ring((0, 0, .80), .135, .042, 'shell', squash=.9)
    c.ring((0, 0, .425), .283, .034, strap, squash=.89)
    c.ball((0, -.272, .425), (.050, .026, .042), GOLD, cols=14)
    for s in (-1, 1):  # pockets
        c.patch(.535, .655, lambda z: 15, olive, middle=s * 33, out=.012, rows=6, cols=8)
        c.patch(.628, .672, lambda z: 17, mix(olive, '#2f3520', .3), middle=s * 33, out=.020, rows=4, cols=8)
        c.ball((s * .20, -.225, .435), (.062, .045, .058), olive, Matrix.Rotation(s * rad(40), 3, 'Z').to_euler(), 14)
    c.arms('shell', skin, 'shell')
    c.head(skin)
    c.ears(skin)
    c.hair(lambda f: 34 - 44 * smooth(1.05, 1.45, abs(f)), .022, '#2e211b')
    rim = lambda f: 25 - 27 * smooth(.75, 1.75, abs(f))
    c.hair(rim, .105, olive, cols=64, rows=14)
    c.grid(lambda v, a: on_head(a, rim((a + pi / 2 + pi) % (2 * pi) - pi) + 4.2 * cos(2 * pi * v), .072 + .048 * sin(2 * pi * v)), 8, 64, mix(olive, '#2f3520', .35), ends=False)
    c.grid(lambda v, a: on_head(a, rim((a + pi / 2 + pi) % (2 * pi) - pi) + 13 + 3 * cos(2 * pi * v), .104 + .014 * sin(2 * pi * v)), 8, 64, strap, ends=False)
    chin = [on_head(-pi / 2 + cos(rad(t)) * 1.30, 10 + 62 * sin(rad(t)), .014) for t in range(180, 361, 15)]
    c.tube(chin, (.019, .019), strap, 8, 2)
    c.ball(on_head(-pi / 2 + .55, -44, .02), (.030, .024, .024), GOLD, cols=10)
    c.face(brows='#2e211b', eyes='#21160f', blush='#c4674a')
    return c


def astro():
    """An astronaut: big white helmet, buttons on the chest, and a pack on the back."""
    c = Character('Astro', '#8a6bb0')
    skin, white, grey = '#f4cba8', '#f7f3ea', '#b9bec9'
    c.legs('shell', white, grey)
    for s in (-1, 1):
        c.ring((s * .13, 0, .175), .102, .030, white, cols=20, thin=8)
    c.torso('shell', white, wide=1.06)
    c.ball((0, -.222, .56), (.135, .062, .105), white, cols=22)
    for x, z, col in ((-.06, .59, '#b5483a'), (0, .59, GOLD), (.06, .59, '#3f9a93')):
        c.ball((x, -.283, z), (.021, .014, .021), col, cols=10)
    c.tube([(-.065, -.287, .525), (0, -.292, .523), (.065, -.287, .525)], (.013, .013), NAVY, 8)
    c.ball((0, .255, .57), (.215, .125, .235), white, cols=24)
    for s in (-1, 1):
        c.ball((s * .13, .33, .54), (.062, .062, .19), grey, cols=16)
    c.arms('shell', white, white)
    c.ring((0, 0, .815), .205, .055, grey, squash=.94)
    c.head(skin)
    c.hair(lambda f: 30 - 20 * bump(f, .5, .4) - 40 * smooth(.9, 1.3, abs(f)), .035, '#5a3522', waves=7, depth=.1)
    F, mid, up = 1.02, -6, 42
    opening = lambda f: mid + up * math.sqrt(1 - (f / F) ** 2) if abs(f) < F * .995 else -88
    c.hair(opening, .135, white, cols=72, rows=16)
    hood_part(c, -89, lambda f: mid - up * math.sqrt(1 - (f / F) ** 2) if abs(f) < F * .995 else mid, .132, white)
    c.tube([on_head(-pi / 2 + F * cos(rad(t)), mid + up * sin(rad(t)), .115) for t in range(0, 361, 12)], (.034, .034), GOLD, 10, 2)
    for s in (-1, 1):
        c.ball(on_head(-pi / 2 + s * pi / 2, -2, .125), (.055, .115, .115), 'shell', cols=18)
    a = on_head(rad(20), 46, .10)
    c.tube([a, a + Vector((.05, .01, .13))], (.012, .012), grey, 8)
    c.ball(a + Vector((.052, .01, .15)), .038, '#b5483a', cols=12)
    c.face(brows='#5a3522', eyes='#2b1a12', high=-7)
    return c


def chef():
    """A towering white hat, a red neckerchief and an apron."""
    c = Character('Chef', '#3f9a93')
    skin, hair, white, red = '#7d4b31', '#241815', '#fbf6ea', '#b5483a'
    c.legs('#56606f', '#2b2f3a', CREAM)
    c.torso('shell', 'shell')
    c.patch(.335, .665, lambda z: 46 - 20 * smooth(.45, .64, z), white, out=.014, rows=20, cols=20)
    c.ring((0, 0, .50), .278, .017, white, squash=.89)
    c.patch(.375, .455, lambda z: 22, mix(white, GOLD, .28), out=.024, rows=6)
    c.arms('shell', skin, white)
    c.ring((0, 0, .80), .15, .050, red, squash=.92)
    for s in (-1, 1):
        c.tube([(0, -.19, .785), (s * .045, -.235, .735), (s * .075, -.255, .675)], (.026, .040, .014), red, 10, flat=.5)
    c.ball((0, -.198, .79), (.036, .030, .034), red, cols=12)
    c.head(skin)
    c.ears(skin)
    c.hair(lambda f: 33 - 54 * smooth(.9, 1.4, abs(f)), .045, hair, waves=16, depth=.10)
    c.ball((0, .44, 1.06), (.135, .125, .135), hair, cols=18)  # a low bun
    c.ring((0, .375, 1.08), .062, .028, GOLD, Matrix.Rotation(rad(80), 3, 'X').to_euler(), 18, thin=8)
    lean = Matrix.Translation((0, .02, 1.43)) @ Matrix.Rotation(rad(-5), 4, 'X')
    c.grid(lambda v, a: ((.325 + .012 * sin(pi * v)) * cos(a), (.30 + .012 * sin(pi * v)) * sin(a), .02 + .17 * v), 6, 40, white, matrix=lean)
    for i in range(7):
        a = 2 * pi * i / 7
        c.ball(lean @ Vector((.215 * cos(a), .20 * sin(a), .265)), (.165, .165, .135), white, cols=18)
    c.ball(lean @ Vector((0, 0, .325)), (.22, .21, .115), white, cols=20)
    c.face(brows=hair, blush='#b8583f', eyes='#150e0c', smile=1.3)
    return c


def turned(c, profile, color, m, squash=.92, cols=40):
    line = curve([Vector((r, 0, z)) for r, z in profile], 4)
    c.grid(lambda v, a: (line[round(v * (len(line) - 1))].x * cos(a), line[round(v * (len(line) - 1))].x * squash * sin(a), line[round(v * (len(line) - 1))].z),
           len(line) - 1, cols, color, matrix=m)


def brim(c, m, inner, outer, color, droop=None, thick=.018, cols=52):
    """A flat ring around a hat; outer(angle) is how far it sticks out, droop(angle) how far its edge hangs."""
    def at(v, a):
        f = (a + pi / 2 + pi) % (2 * pi) - pi
        u = (1 + cos(2 * pi * v)) / 2
        far = inner + (outer(f) - inner) * u
        return (far * cos(a), far * .92 * sin(a), thick * sin(2 * pi * v) - (droop(f) if droop else 0) * u * u)
    c.grid(at, 10, cols, color, matrix=m, ends=False)


def on_sleeves(c, t, color, radius=.074, thick=.022):
    for s in (-1, 1):
        c.bone = 'arm.L' if s > 0 else 'arm.R'
        a, b = Vector((s * .315, -.005, .60)), Vector((s * .365, -.05, .455))
        c.ring(a.lerp(b, t), radius, thick, color, Vector((0, 0, 1)).rotation_difference(b - a).to_euler(), 20, thin=8)
    c.bone = None


def hat_at(z, lean=0, side=0):
    return Matrix.Translation((0, .01, z)) @ Matrix.Rotation(rad(lean), 4, 'X') @ Matrix.Rotation(rad(side), 4, 'Y')


def firefighter():
    """A red helmet with a crest, a coat with bright stripes, and a long blonde plait."""
    c = Character('Firefighter', '#b5483a')
    skin, hair, red, bright, silver = '#f4cba6', '#d9a24a', '#c4382b', '#f2e04e', '#e9ecef'
    c.legs('#3a3f4c', '#22252e', '#f2e04e')
    c.torso('shell', profile=[(.02, .24), (.25, .24), (.318, .265), (.315, .35), (.282, .52), (.245, .67), (.19, .78), (.13, .84), (.02, .85)])
    everywhere = lambda z: 180
    for z in (.335, .565):
        c.patch(z - .043, z + .043, everywhere, bright, rows=4, cols=32)
        c.patch(z - .017, z + .017, everywhere, silver, out=.016, rows=4, cols=32)
    c.ring((0, 0, .805), .145, .050, 'shell', squash=.92)
    for z, y in ((.45, -.270), (.68, -.222)):
        c.ball((0, y, z), (.040, .016, .017), GOLD, cols=12)
    c.arms('shell', '#3a3f4c')
    on_sleeves(c, .82, bright, .076, .026)
    c.head(skin)
    c.ears(skin)
    c.hair(lambda f: 28 - 56 * smooth(1.0, 1.5, abs(f)), .045, hair, waves=10, depth=.12)
    for i in range(6):  # the plait, over one shoulder blade
        t = i / 5
        c.ball((.03 * (-1) ** i, .43 - .06 * t + .03 * sin(pi * t), 1.03 - .52 * t), (.082 - .022 * t, .070 - .015 * t, .070), hair, cols=14)
    c.ring((0, .385, .478), .034, .020, red, cols=14, thin=8)
    c.ball((0, .385, .43), (.042, .040, .060), hair, cols=12)
    m = hat_at(1.315, -7)
    c.hair(lambda f: 22 + 4 * cos(f), .085, red, cols=60, rows=12)
    brim(c, m, .40, lambda f: .535 + .115 * smooth(1.6, pi, abs(f)) + .03 * bump(f, 0, .5), red, lambda f: .035 + .05 * smooth(1.6, pi, abs(f)))
    crest = [on_head(-pi / 2 if t < 90 else pi / 2, t if t < 90 else 180 - t, .092) for t in range(34, 151, 12)]
    c.tube(crest, [.018, .034, .042, .045, .042, .034, .018], red, 12)
    for s in (-1, 1):
        c.tube([on_head(-pi / 2 + s * f, el, .086) for f, el in ((.75, 32), (.85, 55), (1.4, 74))], (.014, .014), mix(red, '#6d1510', .4), 8)
    p, turn = on_face(0, 40, .098)
    c.ball(p, (.088, .100, .020), GOLD, turn, 20)
    c.ball(p + turn.to_matrix() @ Vector((0, 0, .012)), (.062, .074, .018), CREAM, turn, 18)
    c.face(brows=mix(hair, '#7a4b1a', .35), eyes='#26425c', high=-7)
    return c


def police():
    """A peaked cap and a neat navy uniform; the tie and the band of the cap have the team colour."""
    c = Character('Police', '#5b9bd0')
    skin, navy, black = '#a96f49', '#28395c', '#171b26'
    c.legs(navy, black, '#0f121a')
    c.torso(navy, navy)
    c.patch(.60, .825, lambda z: 3 + 36 * smooth(.58, .83, z), '#dfe8f2')
    c.tube([(0, -.200, .775), (0, -.232, .70), (0, -.262, .60)], (.021, .036), 'shell', 10, flat=.5)
    c.ball((0, -.196, .785), (.032, .026, .026), 'shell', cols=12)
    c.ring((0, 0, .425), .282, .030, black, squash=.89)
    c.ball((0, -.272, .425), (.045, .024, .034), '#c9ced8', cols=14)
    for s in (-1, 1):
        c.patch(.545, .625, lambda z: 12, mix(navy, '#0f1626', .35), middle=s * 42, out=.013, rows=4, cols=8)
        c.ball((s * .20, -.005, .765), (.090, .060, .026), 'shell', Matrix.Rotation(s * rad(32), 3, 'Y').to_euler(), 14)
    c.ball((0, -.283, .52), .015, '#c9ced8', cols=8)
    c.arms(navy, skin, 'shell')
    c.head(skin)
    c.ears(skin)
    c.hair(lambda f: 30 - 42 * smooth(1.05, 1.45, abs(f)), .024, '#1e1613')
    m = hat_at(1.335, -8)
    turned(c, [(.05, -.01), (.40, -.01), (.432, .0), (.434, .035), (.434, .075), (.425, .085)], 'shell', m)
    turned(c, [(.40, .075), (.445, .080), (.500, .125), (.515, .165), (.470, .215), (.33, .268), (.17, .300), (.03, .308)], navy, m)
    c.ring(m @ Vector((0, 0, .168)), .512, .011, mix(navy, '#7f97c4', .5), Matrix.Rotation(rad(-8), 3, 'X').to_euler(), 40, squash=.92, thin=6)
    brim(c, m, .40, lambda f: .40 + .185 * smooth(1.15, .55, abs(f)) + .012, black, lambda f: .075 * smooth(1.2, .4, abs(f)), .014)
    c.ball(m @ Vector((0, -.402, .04)), (.028, .014, .028), GOLD, cols=12)  # just a button
    c.face(brows='#1e1613', eyes='#1c120d', blush='#c2623f', high=-7, smile=1.15)
    return c


def doctor():
    """A white coat over scrubs, a stethoscope, a ponytail, and glasses pushed up."""
    c = Character('Doctor', '#3f9a93')
    skin, hair, white = '#e8b78c', '#4a2c20', '#f8f6f0'
    c.legs('shell', white, '#c9ced8')
    c.torso(white, profile=[(.02, .20), (.26, .20), (.325, .225), (.318, .32), (.28, .50), (.24, .67), (.19, .78), (.13, .84), (.02, .85)])
    c.patch(.215, .825, lambda z: 7 + 27 * smooth(.40, .84, z), 'shell', rows=16)
    for s in (-1, 1):  # lapels and pockets
        c.tube([(s * .115, -.120, .815), (s * .125, -.200, .70), (s * .075, -.262, .54)], (.030, .034, .014), white, 10, flat=.5)
        c.patch(.32, .42, lambda z: 14, mix(white, '#8f9bb0', .22), middle=s * 45, out=.012, rows=6, cols=8)
    c.tube([(-.105, -.262, .58), (-.140, -.222, .73), (-.14, -.03, .855), (0, .135, .88), (.14, -.03, .855), (.140, -.222, .73), (.118, -.266, .58), (.10, -.294, .47)],
           (.018, .018), NAVY, 8)
    c.ball((.098, -.298, .445), (.040, .022, .040), '#c4cad4', cols=16)
    c.ball((.098, -.314, .445), (.025, .012, .025), NAVY, cols=12)
    c.ball((-.103, -.268, .565), (.024, .018, .030), '#c4cad4', cols=12)
    c.arms(white, skin, white)
    c.head(skin)
    c.ears(skin)
    parted = lambda f: 38 - 24 * bump(f, .62, .42) - 12 * bump(f, -.72, .26) - 58 * smooth(.95, 1.4, abs(f)) + 6 * smooth(1.9, 2.8, abs(f))
    c.hair(parted, .066, hair, waves=9, depth=.10, whorl=1.5)
    c.ring((0, .435, 1.27), .060, .030, 'shell', Matrix.Rotation(rad(65), 3, 'X').to_euler(), 20, thin=8)
    c.tube([(0, .42, 1.27), (0, .56, 1.28), (.02, .64, 1.12), (.05, .60, .90), (.07, .54, .76)], (.055, .105, .115, .080, .012), hair, 14)
    for s in (-1, 1):  # glasses, pushed up into the hair
        q, turn = on_face(s * 17, 46, .105)
        c.ring(q, .098, .0135, GOLD, turn, 28, thin=8)
        c.ball(q, (.092, .092, .010), '#cfe6ee', turn, 20, .15)
        c.tube([on_face(s * 32, 44, .100)[0], on_face(s * 62, 28, .085)[0], on_face(s * 84, 12, .060)[0]], (.011, .010), GOLD, 8)
    c.tube([on_face(-6, 46, .112)[0], on_face(0, 47, .118)[0], on_face(6, 46, .112)[0]], (.012, .012), GOLD, 8)
    c.face(brows=hair, eyes='#241710', high=-7, smile=1.2)
    return c


def builder():
    """A yellow hard hat, a bright vest and a proud brown beard."""
    c = Character('Builder', '#7f9648')
    skin, hair, yellow, vest, silver = '#f0bd98', '#7b4426', '#f2b91f', '#ee7d2b', '#eceff1'
    c.legs('#46608a', '#a8703c', '#4d3320')
    c.torso(vest, vest, wide=1.08)
    c.patch(.50, .83, lambda z: 2 + 38 * smooth(.48, .84, z), 'shell')
    for z in (.40,):
        c.patch(z - .034, z + .034, lambda z: 180, silver, rows=4, cols=32)
    for s in (-1, 1):
        c.tube([(s * .155, -.110, .80), (s * .180, -.205, .68), (s * .185, -.255, .55), (s * .188, -.272, .43)], (.030, .030), silver, 10, flat=.45)
        c.tube([(s * .155, .110, .80), (s * .180, .205, .68), (s * .185, .255, .55), (s * .188, .272, .43)], (.030, .030), silver, 10, flat=.45)
    c.arms('shell', '#d9b27a', 'shell')
    c.head(skin)
    c.ears(skin)
    c.hair(lambda f: 30 - 50 * smooth(1.0, 1.45, abs(f)), .035, hair, waves=9, depth=.1)
    hood_part(c, -89, lambda f: -27 + 26 * smooth(.42, 1.35, abs(f)) - 90 * smooth(1.5, 1.62, abs(f)), .070, hair, rows=10)  # the beard
    for s in (-1, 1):
        c.tube([on_face(s * 1, -17, .020)[0], on_face(s * 10, -19, .042)[0], on_face(s * 21, -20, .030)[0]], (.026, .036, .012), mix(hair, '#b0703f', .25), 10)
    m = hat_at(1.325, -6)
    c.hair(lambda f: 22 + 3 * cos(f), .100, yellow, cols=60, rows=12)
    brim(c, m, .40, lambda f: .520 + .115 * smooth(1.3, .2, abs(f)), yellow, lambda f: .012 + .04 * smooth(1.2, .2, abs(f)), .020)
    for x, w in ((0, .040), (-.15, .026), (.15, .026)):
        ridge = []
        for t in range(36, 145, 12):
            q = on_head(-pi / 2 if t <= 90 else pi / 2, t if t <= 90 else 180 - t, .100)
            ridge.append(q + Vector((x, 0, -x * x * 1.15)))
        c.tube(ridge, (w, w), yellow if x == 0 else mix(yellow, '#c98a10', .35), 10)
    c.face(brows=hair, eyes='#2b1a12', high=-5, smile=0)
    return c


def pilot():
    """A leather flying cap with big goggles, and a jacket with a woolly collar."""
    c = Character('Pilot', '#c9783a')
    skin, leather, wool = '#ecbd95', '#7a4a2b', '#f4ead4'
    c.legs('#c2ab80', leather, '#2e1d12')
    c.torso('shell')
    c.ring((0, 0, .325), .272, .044, mix(leather, '#2e1d12', .3), squash=.89)
    c.tube([(0, -.215, .74), (0, -.262, .60), (0, -.290, .45), (0, -.300, .36)], (.012, .012), GOLD, 8)
    for i in range(13):  # the collar
        a = -pi / 2 + rad(24 + i * 26)
        c.ball((.182 * cos(a), .170 * sin(a), .805 + .018 * sin(a)), (.074, .070, .066), wool, cols=12)
    for s in (-1, 1):
        c.patch(.42, .50, lambda z: 13, mix(leather, '#2e1d12', .3), middle=s * 42, out=.011, rows=4, cols=8)
    c.arms('shell', leather, wool)
    c.head(skin)
    line = lambda f: 27 - 100 * smooth(.88, 1.10, abs(f))
    c.hair(line, .050, leather, cols=72, rows=14)
    c.tube([on_head(-pi / 2, t, .054) if t <= 90 else on_head(pi / 2, 180 - t, .054) for t in range(30, 171, 14)], (.012, .012), mix(leather, '#e0a060', .35), 8, 3)
    for s in (-1, 1):
        q = on_head(-pi / 2 + s * pi / 2, -4, .050)
        c.ball(q, (.034, .105, .115), mix(leather, '#2e1d12', .35), cols=18)
        c.ball(q + Vector((s * .030, 0, 0)), (.014, .034, .034), GOLD, cols=12)
    around = [on_head(-pi / 2 + rad(a), 37 - 12 * smooth(40, 150, abs(a - 180 if a > 180 else a) if a <= 180 else 360 - a), .062) for a in range(34, 327, 16)]
    c.tube(around, (.022, .022), '#2b2320', 8, 2, flat=.6)
    for s in (-1, 1):
        p, turn = on_face(s * 19, 40, .088)
        c.ball(p, (.128, .112, .050), '#2b2320', turn, 22)
        c.ring(p + turn.to_matrix() @ Vector((0, 0, .030)), .102, .020, GOLD, turn, 26, squash=.87, thin=8)
        c.ball(p + turn.to_matrix() @ Vector((0, 0, .030)), (.094, .080, .030), '#9fd6f2', turn, 20, .15)
        c.ball(p + turn.to_matrix() @ Vector((-.032, .028, .054)), (.026, .016, .008), '#ffffff', turn, 10, .15)
    c.face(brows='#4a2d1c', eyes='#1f2f3a', high=-9, smile=1.25)
    return c


def detective():
    """A wide-brimmed hat, a trench coat, and a magnifying glass at the ready."""
    c = Character('Detective', '#e0a93b')
    skin, hair, felt, band = '#f1c9a8', '#3b2a22', '#6a5443', '#2e2a2c'
    c.legs('#4a4650', '#4b2e1e', '#20160f')
    c.torso('shell', profile=[(.02, .19), (.28, .19), (.345, .215), (.330, .32), (.272, .48), (.245, .66), (.19, .78), (.13, .84), (.02, .85)])
    c.patch(.66, .83, lambda z: 2 + 36 * smooth(.64, .84, z), CREAM)
    c.tube([(0, -.202, .775), (0, -.236, .71), (0, -.250, .665)], (.024, .034), '#b5483a', 10, flat=.5)
    c.ring((0, 0, .455), .272, .032, mix('#e0a93b', '#5a3b12', .55), squash=.89)
    c.ring((.03, -.262, .455), .034, .011, GOLD, Matrix.Rotation(rad(90), 3, 'X').to_euler(), 16, thin=8)
    for s in (-1, 1):
        for z, y in ((.57, -.256), (.345, -.298)):
            c.ball((s * .075, y + .012, z), (.021, .014, .021), band, cols=10)
        c.tube([(s * .10, -.150, .86), (s * .165, -.185, .75), (s * .105, -.245, .645)], (.050, .058, .014), 'shell', 10, flat=.45)
    c.tube([(-.155, -.075, .85), (-.17, .06, .875), (0, .165, .89), (.17, .06, .875), (.155, -.075, .85)], (.045, .062, .066, .062, .045), 'shell', 12)
    raised = [(.20, 0, .715), (.365, -.05, .60), (.45, -.24, .66)]
    c.arms('shell', skin, 'shell', left=None if RIGGED else raised)
    c.bone = 'hold'
    hand = Vector((.475, -.335, .695))
    up = Vector((.10, -.10, 1)).normalized()
    if RIGGED:
        hand, up = rig.HAND, Vector((.12, -1, .10)).normalized()
    c.tube([hand - up * .09, hand + up * .13], (.024, .020), '#5a3520', 10)
    lens = hand + up * .245
    turn = Matrix.Rotation(rad(-6 if RIGGED else 72), 3, 'X').to_euler()
    c.ring(lens, .112, .020, GOLD, turn, 28)
    c.ball(lens, (.104, .104, .012), '#bfe3f2', turn, 22, .1)
    c.ball(lens + (Vector((-.035, -.035, .010)) if RIGGED else Vector((-.035, -.018, .040))), (.030, .014, .006), '#ffffff', turn, 10, .1)
    c.head(skin)
    c.ears(skin)
    c.hair(lambda f: 30 - 50 * smooth(1.0, 1.45, abs(f)), .035, hair, waves=8, depth=.1)
    m = hat_at(1.355, -9, 5)

    def crown(v, a):
        if v < .72:
            u = v / .72
            far, z = .415 - .055 * u ** 2, .290 * u
        else:
            u = (v - .72) / .28
            far, z = .36 * (1 - u ** 1.6) + .002, .290 + .045 * sin(pi / 2 * min(1, u * 1.6))
        x, y = far * cos(a), far * .95 * sin(a)
        if v > .55:
            z -= smooth(.55, .8, v) * .062 * math.exp(-(x / .085) ** 2)
        if y < -.12:
            x *= 1 - .20 * smooth(.35, .8, v) * smooth(-.12, -.3, y)
        return (x, y, z)
    c.grid(crown, 18, 44, felt, matrix=m)
    turned(c, [(.395, .005), (.424, .012), (.424, .045), (.416, .082), (.39, .088)], band, m, .95)
    brim(c, m, .38, lambda f: .600, felt, lambda f: .055 * cos(f) - .040 * sin(f) ** 2, .017)
    c.face(brows=hair, eyes='#2a1a12', high=-8, smile=.9)
    for s in (-1, 1):
        c.tube([on_face(s * 2, -19, .016)[0], on_face(s * 9, -19.5, .022)[0], on_face(s * 17, -16, .014)[0]], (.013, .019, .005), hair, 8)
    return c


def stage(names):
    scene = bpy.context.scene
    world = bpy.data.worlds.new('World')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = linear('#fff3df')
    world.node_tree.nodes['Background'].inputs[1].default_value = .55
    scene.world = world
    bpy.ops.mesh.primitive_plane_add(size=160)
    bpy.context.object.name = 'Floor'
    bpy.context.object.data.materials.append(paint('Floor', '#eadfc9', .95))
    for name, x, y in names:
        text = bpy.data.curves.new(name, 'FONT')
        text.body, text.size, text.align_x, text.extrude = name, .24, 'CENTER', .004
        text.materials.append(bpy.data.materials.get('Label') or paint('Label', NAVY))
        o = bpy.data.objects.new(f'{name} label', text)
        o.location = (x, y - .66, .006)
        bpy.context.collection.objects.link(o)

    def light(name, at, power, size, code):
        data = bpy.data.lights.new(name, 'AREA')
        data.energy, data.size, data.color = power, size, linear(code)[:3]
        o = bpy.data.objects.new(name, data)
        o.location = at
        o.rotation_euler = (Vector((0, 0, .8)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.collection.objects.link(o)
    light('Key', (-4, -6, 7), 560, 6, '#fff1d8')
    light('Fill', (6, -5, 4), 260, 7, '#dfeaff')
    light('Rim', (1, 6, 5), 260, 6, '#ffe2b0')

    def camera(name, at, look, lens):
        data = bpy.data.cameras.new(name)
        data.lens = lens
        o = bpy.data.objects.new(name, data)
        o.location = at
        o.rotation_euler = (Vector(look) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.collection.objects.link(o)
        return o
    front = camera('Front', (-.8, -13.6, 11.2), (0, -.25, .4), 47)
    above = camera('Above', (0, -9.8, 14.6), (0, -.3, .3), 45)
    scene.camera = front
    scene.render.engine = 'BLENDER_EEVEE'
    scene.view_settings.view_transform = 'Standard'
    scene.render.resolution_x, scene.render.resolution_y = 2200, 1560
    scene.eevee.taa_render_samples = 48
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.shading.type = 'MATERIAL'
                space.shading.use_scene_lights = space.shading.use_scene_world = True
                space.overlay.show_overlays = False
                space.region_3d.view_perspective = 'CAMERA'
    return front, above


if RIGGED:
    import rig

bpy.ops.wm.read_factory_settings()
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
makers = [mika, otis, pip, juno, gus, nori, moss, ninja, coder, soldier, astro, chef,
          firefighter, police, doctor, builder, pilot, detective]
if RIGGED and os.environ.get('ONLY'):  # to try something quickly
    makers = [m for m in makers if m.__name__ in os.environ['ONLY'].split(',')]
names, made = [], []
for i, make in enumerate(makers):
    x, y = (i % 6 - 2.5) * 1.6, (1 - i // 6) * 3.3  # rows of six
    c = make()
    c.finish(x, y)
    names.append((c.name, x, y))
    made.append(c)
front, above = stage(names)
bpy.ops.object.select_all(action='DESELECT')
if RIGGED:
    rig.sheet(made, stage_floor=bpy.data.objects['Floor'])
    sys.stdout.flush()
    os._exit(0)
bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/characters.blend')
for camera, file in ((front, 'front.png'), (above, 'above.png')):
    bpy.context.scene.camera = camera
    bpy.context.scene.render.filepath = f'{HERE}/{file}'
    bpy.ops.render.render(write_still=True)


# Portraits, for the round avatars: everything else hidden, and the team colour neutral.
scene = bpy.context.scene
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = 256
data = bpy.data.cameras.new('Portrait')
data.type, data.ortho_scale = 'ORTHO', 1.52
portrait = bpy.data.objects.new('Portrait', data)
scene.collection.objects.link(portrait)
scene.camera = portrait
bpy.data.objects['Floor'].hide_render = True
for name, _, _ in names:
    bpy.data.objects[f'{name} label'].hide_render = True
for c in made:
    for other in made:
        other.body.hide_render = other is not c
    c.body.parent.location = (0, 0, 0)
    c.shell.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = linear('#cf4a3a' if c.name == 'Ninja' else '#b8ab98')  # red makes the small ninja unmistakable
    data.ortho_scale = max(1.52, c.top - .41 + (.16 if c.name == 'Moss' else .06))
    middle = .41 + data.ortho_scale / 2
    at, look = Vector((-.7, -4, middle + .58)), Vector((0, 0, middle))
    portrait.location, portrait.rotation_euler = at, (look - at).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = f'{HERE}/{c.name.lower()}.png'
    bpy.ops.render.render(write_still=True)
