"""Makes what the grounds are nice with: places to hang out, the landmark, the garden, and small things for on the desks.

  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python hangout.py [-- picture.png]

It borrows the shapes and paints of ../build.py. Front is -y, so +z in the app. Every seat is SEAT high.
Where people sit on these, and what they bump into, is in ../../client/src/scenery.ts.
"""
import os
import sys

PROPS = os.path.dirname(os.path.abspath(__file__))
source = open(f'{PROPS}/../build.py').read()
exec(compile(source[:source.index('def desk():')].replace('os.path.dirname(os.path.abspath(__file__))', repr(os.path.join(PROPS, '..'))), 'map', 'exec'))

SEAT = .45
SILVER, SCREEN, PINK, RED, TEAL, SKY = '#c9ccd2', '#9fd2ea', '#eda596', '#d9604c', '#4fa39a', '#7fb8dc'
BARK, STONE, GRASS = '#8a5a37', '#d8d2c4', '#7fa04c'
all_props = []


def prop(make):
    all_props.append(make)
    return make


def cushions(p, at, size, turn=0):
    p.box((*size, .2), (at[0], at[1], SEAT - .1), 'shell', .07, (0, 0, turn))


@prop
def sofa(p):
    p.box((2.1, .92, .2), (0, .04, .17), 'shell', .06)
    for x in (-.45, .45):
        cushions(p, (x, -.04), (.88, .78))
        p.box((.86, .22, .42), (x, .36, .66), 'shell', .1, (-.14, 0, 0))
    for x in (-1, 1):
        p.box((.22, .92, .52), (x, .04, .36), 'shell', .1)
    p.box((.36, .14, .34), (-.62, .17, .63), CREAM, .065, (-.3, .15, .1))
    p.box((.34, .14, .32), (.66, .17, .62), GOLD, .065, (-.3, -.2, -.1))
    for x in (-.85, .85):
        for y in (-.3, .4):
            p.disc(.045, .1, (x, y, 0), WOOD, .01, 8)


@prop
def sofa_corner(p):
    p.box((3, .92, .2), (0, 1.04, .17), 'shell', .06)
    p.box((.92, 2.1, .2), (-1.04, -.45, .17), 'shell', .06)
    for x in (-.95, 0, .95):
        cushions(p, (x, .96), (.93, .78))
        p.box((.9, .22, .42), (x, 1.36, .66), 'shell', .1, (-.14, 0, 0))
    for y in (.12, -.83):
        cushions(p, (-.96, y), (.78, .93))
        p.box((.9, .22, .42), (-1.36, y, .66), 'shell', .1, (-.14, 0, pi / 2))
    p.box((.22, .92, .52), (1.45, 1.04, .36), 'shell', .1)
    p.box((.92, .22, .52), (-1.04, -1.42, .36), 'shell', .1)
    p.box((.38, .14, .36), (-1.02, 1.1, .66), CREAM, .065, (-.3, 0, .8))
    p.box((.36, .14, .34), (1.12, 1.16, .63), GOLD, .065, (-.3, -.1, -.1))
    p.box((.36, .14, .34), (-1.17, -1.05, .63), NAVY, .065, (-.3, -.1, 1.6))


@prop
def armchair(p):
    p.box((1.05, .9, .2), (0, .02, .17), 'shell', .06)
    cushions(p, (0, -.05), (.66, .78))
    p.box((.9, .24, .56), (0, .36, .7), 'shell', .11, (-.16, 0, 0))
    for x in (-.45, .45):
        p.box((.22, .84, .42), (x, 0, .4), 'shell', .1)
        for y in (-.3, .35):
            p.disc(.04, .1, (x * .85, y, 0), WOOD, .01, 8)
    p.box((.34, .13, .3), (0, .17, .6), CREAM, .06, (-.3, 0, .1))


@prop
def pouf(p):
    p.turned([(.28, 0), (.36, .1), (.38, .22), (.34, SEAT - .05), (.2, SEAT)], (0, 0, 0), 'shell', 16)
    p.disc(.06, .02, (0, 0, SEAT - .005), CREAM, .006, 10)
    p.turned([(.365, .19), (.39, .2), (.39, .235), (.365, .245)], (0, 0, 0), CREAM, 16)


@prop
def low_table(p):
    p.disc(.62, .07, (0, 0, .3), WOOD, .03, 28)
    for a in range(3):
        p.turned([(.03, 0), (.05, .31)], (.38 * cos(a * 2.094 + .5), .38 * sin(a * 2.094 + .5), 0), DARK, 8)
    p.box((.3, .22, .02), (-.2, .1, .38), SKY, .006, (0, 0, .4), 1)
    p.box((.28, .2, .02), (-.22, .08, .4), PINK, .006, (0, 0, -.1), 1)
    for x, y, c in ((.26, .16, NAVY), (.1, -.3, GOLD)):
        p.disc(.055, .1, (x, y, .37), c, .012, 10)
        p.disc(.043, .01, (x, y, .463), DARK, .003, 10)
    p.disc(.1, .09, (.2, -.12, .37), POT, .02, 10)
    for a in range(5):
        p.ball((.05, .05, .06), (.2 + .05 * cos(a * 1.257), -.12 + .05 * sin(a * 1.257), .51), LEAF if a % 2 else '#94b353', 1)


@prop
def rug(p):
    for r, h, c in ((2.35, .02, 'shell'), (2.15, .026, CREAM), (1.9, .032, 'shell'), (1.0, .038, CREAM), (.8, .044, 'shell')):
        p.disc(r, h, (0, 0, 0), c, .004, 40)


@prop
def shelf(p):
    p.box((1.8, .42, .06), (0, 0, .83), WOOD, .02)
    p.box((1.8, .42, .06), (0, 0, .09), WOOD, .02)
    p.box((1.7, .4, .04), (0, 0, .46), WOOD, .01)
    for x in (-.87, 0, .87):
        p.box((.06, .42, .78), (x, 0, .45), WOOD, .02)
    p.box((1.76, .03, .74), (0, .19, .46), DARK, .008)
    colors = ['shell', NAVY, GOLD, CREAM, PINK, TEAL, 'shell', RED]
    random.seed(3)
    for z in (.12, .48):
        for side in (-.83, .04):
            x = side
            while x < side + .62:
                w = random.uniform(.05, .09)
                p.box((w, .24, random.uniform(.22, .3)), (x + w / 2, -.04, z + .14), random.choice(colors), .01, (0, 0, 0), 1)
                x += w + .006
    p.disc(.1, .13, (-.6, 0, .86), POT, .02, 12)
    p.ball((.16, .16, .15), (-.6, 0, 1.08), LEAF, 1)
    p.ball(.13, (.1, 0, 1.03), SKY, 2)
    p.disc(.07, .05, (.1, 0, .86), NAVY, .01, 10)
    p.box((.3, .22, .06), (.6, 0, .89), 'shell', .015, (0, 0, .2), 1)
    p.box((.26, .2, .05), (.6, 0, .945), CREAM, .015, (0, 0, -.1), 1)


@prop
def picnic(p):
    for y in (-.24, 0, .24):
        p.box((1.9, .22, .06), (0, y, .72), WOOD, .025)
    for s in (-1, 1):
        for y in (-.09, .09):
            p.box((1.9, .16, .06), (0, s * .82 + y, SEAT - .03), WOOD, .025)
        p.box((.09, 1.9, .07), (s * .65, 0, .36), DARK, .02)
        for t in (-1, 1):
            p.box((.09, .09, .84), (s * .65, t * .43, .36), DARK, .02, (t * .5, 0, 0))
    p.turned([(.035, 0), (.035, 2.55)], (0, 0, 0), WHITE, 10)
    for i in range(10):  # the parasol, one slice after the other
        a, b = i * pi / 5, (i + 1) * pi / 5
        def slice(bm, a=a, b=b):
            ring = [[bm.verts.new((r * cos(t), r * sin(t), z)) for t in (a, b)] for r, z in ((1.5, 2.02), (1.05, 2.33), (.5, 2.53))]
            top = bm.verts.new((0, 0, 2.6))
            for l, h in zip(ring, ring[1:]):
                bm.faces.new((l[0], l[1], h[1], h[0]))
            bm.faces.new((ring[2][0], ring[2][1], top))
            bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=.03)
        p.add(slice, 'shell' if i % 2 else WHITE, Matrix())
    p.ball(.07, (0, 0, 2.63), GOLD, 1)
    p.disc(.17, .03, (.5, .05, .75), WHITE, .01, 14)
    p.ball((.09, .09, .08), (.47, .08, .82), RED, 1)
    p.ball((.08, .08, .08), (.57, 0, .82), GOLD, 1)
    p.box((.3, .2, .16), (-.5, .05, .83), '#b98552', .03, (0, 0, .2))
    p.disc(.05, .1, (.2, -.2, .75), SKY, .01, 10)


@prop
def pingpong(p):
    p.box((2.7, 1.5, .07), (0, 0, .74), 'shell', .02)
    p.box((2.62, .035, .004), (0, 0, .777), WHITE, .001, steps=1)
    for y in (-.71, .71):
        p.box((2.66, .035, .004), (0, y, .777), WHITE, .001, steps=1)
    for x in (-1.31, 1.31):
        p.box((.035, 1.44, .004), (x, 0, .777), WHITE, .001, steps=1)
    p.box((.02, 1.66, .15), (0, 0, .86), WHITE, .006, steps=1)
    for y in (-.83, .83):
        p.box((.05, .05, .24), (0, y, .82), INK, .01)
    for x in (-.9, .9):
        for y in (-.5, .5):
            p.box((.07, .07, .7), (x, y, .35), INK, .02)
        p.box((.05, 1.0, .05), (x, 0, .3), INK, .015)
    for x, y, c, a in ((-.95, .35, RED, .6), (.9, -.3, NAVY, -2.4)):
        p.disc(.11, .025, (x, y, .78), c, .008, 14)
        p.box((.14, .04, .03), (x + .16 * cos(a), y + .16 * sin(a), .794), WOOD, .012, (0, 0, a))
    p.ball(.035, (-.55, .1, .81), WHITE, 1)


@prop
def hammock(p):
    for s in (-1, 1):
        p.turned([(.09, 0), (.07, 1.5)], (s * 1.6, 0, -.03), WOOD, 10, (0, s * .16, 0))
        p.disc(.2, .06, (s * 1.6, 0, 0), DARK, .02, 12)
    def cloth(bm):
        rows = []
        for i in range(13):
            t = i / 12 * 2 - 1
            w = .1 + .42 * (1 - t ** 4) ** .5 if abs(t) < 1 else .08
            rows.append([bm.verts.new((t * 1.45, w * v, SEAT - .03 + .82 * t * t + .22 * v * v * (1 - t * t))) for v in (-1, -.5, 0, .5, 1)])
        for i, (a, b) in enumerate(zip(rows, rows[1:])):
            for j in range(4):
                bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=.035)
    p.add(cloth, 'shell', Matrix())
    p.box((.3, .5, .13), (-.85, 0, .76), CREAM, .06, (0, .55, 0))
    for s in (-1, 1):
        p.box((.42, .03, .03), (s * 1.6, 0, 1.33), CREAM, .01, (0, s * .5, 0), 1)


@prop
def cart(p):  # snacks: fruit, cake and lemonade
    p.box((2.1, 1.0, .62), (0, 0, .66), 'shell', .06)
    p.box((2.26, 1.16, .08), (0, 0, 1.0), WOOD, .03)
    p.box((1.6, .03, .34), (0, -.51, .66), WHITE, .02)
    for i in range(3):
        p.ball((.1, .03, .1), (-.45 + i * .45, -.53, .66), (PINK, GOLD, TEAL)[i], 1)
    for x in (-.65, .65):
        for y in (-.52, .52):
            p.disc(.3, .08, (x, y + .04, .3), DARK, .02, 18, (pi / 2, 0, 0))
            p.disc(.1, .1, (x, y + .05, .3), GOLD, .02, 10, (pi / 2, 0, 0))
    for x in (-1, 1):
        for y in (-.48, .48):
            p.turned([(.03, 1), (.03, 2.1)], (x, y, 0), WHITE, 8)
    for i in range(8):
        c = 'shell' if i % 2 else WHITE
        p.box((.305, 1.5, .06), (-1.05 + i * .3, 0, 2.14), c, .02, steps=1)
        p.disc(.15, .05, (-1.05 + i * .3, -.73, 2.12), c, .01, 12, (pi / 2, 0, 0))
    for i in range(3):
        p.ball(.085, (-.8 + .16 * i, .1, 1.12), RED if i % 2 else GOLD, 1)
        p.ball(.085, (-.72 + .16 * i, -.08, 1.12), '#94b353', 1)
    p.disc(.2, .03, (0, 0, 1.04), WHITE, .01, 16)
    p.disc(.16, .13, (0, 0, 1.07), PINK, .03, 16)
    p.ball(.04, (0, 0, 1.23), RED, 1)
    for x in (.5, .75):
        p.disc(.09, .28, (x, .1, 1.04), SKY if x < .6 else GOLD, .03, 12)
        p.disc(.05, .06, (x, .1, 1.32), WHITE, .01, 8)


@prop
def landmark(p):
    """A mug for giants with a tree in it: "meet me at the mug". Its saucer is a bench all around."""
    p.turned([(2.5, 0), (2.7, .1), (3.5, SEAT - .1), (3.55, SEAT - .03), (3.45, SEAT), (2.9, SEAT - .02), (2.2, .3)], (0, 0, 0), CREAM, 56)
    p.turned([(3.2, SEAT - .003), (3.24, SEAT + .008), (3.32, SEAT + .008), (3.36, SEAT - .003)], (0, 0, 0), GOLD, 56)
    p.turned([(1.35, .25), (1.7, .42), (2.02, .9), (2.12, 1.6), (2.14, 2.75), (2.2, 2.86), (2.12, 2.95), (1.96, 2.92), (1.92, 2.6)], (0, 0, 0), RED, 48)
    p.turned([(2.125, 1.72), (2.16, 1.75), (2.16, 1.98), (2.135, 2.01)], (0, 0, 0), CREAM, 48)
    p.turned([(2.125, 2.13), (2.155, 2.15), (2.155, 2.24), (2.135, 2.26)], (0, 0, 0), CREAM, 48)
    p.disc(1.97, .1, (0, 0, 2.55), '#6b4630', .03, 40)
    def handle(bm):
        n, m = 18, 10
        rings = []
        for i in range(n + 1):
            a = -pi / 2 + pi * i / n
            c = Vector((2.0 + 1.0 * cos(a), 0, 1.75 + .78 * sin(a)))
            out = Vector((cos(a), 0, sin(a)))
            rings.append([bm.verts.new(c + .23 * cos(2 * pi * j / m) * out + Vector((0, .27 * sin(2 * pi * j / m), 0))) for j in range(m)])
        for a, b in zip(rings, rings[1:]):
            for j in range(m):
                bm.faces.new((a[j], a[(j + 1) % m], b[(j + 1) % m], b[j]))
    p.add(handle, RED, Matrix.Rotation(-.6, 4, 'Z'))
    # a smile on its front
    for x in (-.55, .55):
        p.ball((.13, .07, .17), (x, -sqrt_(2.1, x), 1.35), INK, 2)
        p.ball((.17, .05, .1), (x * 1.75, -sqrt_(2.05, x * 1.75), 1.08), PINK, 1)
    for i in range(7):
        a = -.9 + i * .3
        x = .3 * sin(a)
        p.ball((.06, .05, .05), (x, -sqrt_(2.06, x), 1.2 - .16 * cos(a)), INK, 1)
    # the tree in it
    p.turned([(.42, 2.6), (.3, 2.8), (.26, 3.2), (.3, 3.6)], (0, 0, 0), BARK, 12)
    for x, y, z, r, c in ((0, 0, 4.35, 1.3, '#f0a99b'), (1.05, .3, 3.8, 1.0, '#eb9a8b'), (-1.0, .4, 3.9, 1.05, '#f5bdaf'), (.2, -1.0, 3.75, .9, '#f5bdaf'), (-.3, 1.0, 3.8, .95, '#eb9a8b'),
                          (-.7, -.6, 4.5, .65, '#f8cfc2')):
        p.ball((r, r, r * .85), (x, y, z), c, 3)
    for a in range(9):
        c, s = cos(a * .7 + .2), sin(a * .7 + .2)
        p.ball((.3, .3, .2), (1.55 * c, 1.55 * s, 2.7), LEAF if a % 2 else '#94b353', 1)
    # the spoon
    p.box((.2, .1, 2.9), (1.72, .8, 2.95), SILVER, .045, (.0, .32, 0))
    p.ball((.36, .12, .5), (2.28, .8, 4.62), SILVER, 2, (0, .32, 0))


def sqrt_(r, x):
    return (r * r - x * x) ** .5


@prop
def jetty(p):  # from the shore at y 0 over the water to y 4 ... in the app towards -z
    for i in range(13):
        p.box((1.5, .29, .07), (0, .1 + i * .32, .16), WOOD if i % 3 else '#c08d54', .02, steps=1)
    for x in (-.7, .7):
        p.box((.09, 4.1, .08), (x, 1.98, .1), DARK, .02, steps=1)
        for y in (.3, 2.1, 3.95):
            p.turned([(.09, -.1), (.09, .55), (.06, .6)], (x, y, 0), DARK, 8)
    p.disc(.22, .06, (.45, 3.3, .2), RED, .02, 14)
    p.disc(.13, .065, (.45, 3.3, .2), WHITE, .02, 14)


@prop
def boat(p):
    def hull(bm):
        rows = []
        for i in range(9):
            t = i / 8 * 2 - 1
            w = .48 * (1 - abs(t) ** 2.4) + .03
            rows.append([bm.verts.new(v) for v in ((-w, t * 1.15, .38 + .12 * t * t), (-w * .7, t * 1.05, 0), (w * .7, t * 1.05, 0), (w, t * 1.15, .38 + .12 * t * t))])
        for a, b in zip(rows, rows[1:]):
            for j in range(3):
                bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=.06)
    p.add(hull, RED, Matrix())
    for y in (-.4, .4):
        p.box((.84, .22, .05), (0, y, .27), WOOD, .015, steps=1)
    p.box((.05, 1.7, .04), (.3, .1, .42), WOOD, .012, (0, 0, .5), 1)


@prop
def lilies(p):
    random.seed(8)
    for i in range(7):
        a, r = i * .9, .35 + .28 * (i % 3)
        x, y = r * cos(a) * 1.3, r * sin(a)
        p.disc(.2 + .05 * (i % 2), .02, (x, y, .0), '#6d9a4e' if i % 2 else '#86b05c', .005, 12)
        if i in (1, 4):
            p.ball((.09, .09, .07), (x, y, .06), PINK if i == 1 else WHITE, 1)


@prop
def reeds(p):
    random.seed(5)
    for i in range(9):
        x, y, h = random.uniform(-.4, .4), random.uniform(-.25, .25), random.uniform(.6, 1.1)
        p.turned([(.018, 0), (.012, h)], (x, y, 0), GRASS, 5, (random.uniform(-.12, .12), random.uniform(-.12, .12), 0))
        if i % 2:
            p.turned([(.02, h - .22), (.045, h - .18), (.045, h - .02), (.015, h + .02)], (x, y, 0), DARK, 7)
    for x, r in ((-.45, .16), (.4, .2), (.1, .13)):
        p.ball((r, r * .85, r * .6), (x, -.3, .04), STONE, 1)


@prop
def flowers(p):  # a bed with a stone edge
    for i in range(14):
        a = i / 14 * 2 * pi
        p.ball((.2, .15, .13), (1.3 * cos(a), .85 * sin(a), .05), STONE if i % 3 else '#c8c0ae', 1, (0, 0, a))
    p.disc(1, .12, (0, 0, 0), '#7a5339', .05, 24)
    p.add(lambda bm: bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1), '#7a5339', Matrix.Diagonal((1.25, .8, .16, 1)))
    random.seed(11)
    for i in range(26):
        a, r = random.uniform(0, 2 * pi), random.random() ** .5
        x, y, h = 1.05 * r * cos(a), .64 * r * sin(a), random.uniform(.28, .5)
        p.ball((.1, .1, .12), (x, y, h * .55), LEAF, 1)
        p.ball((.1, .1, .07), (x, y, h), ('shell', WHITE, GOLD, 'shell', PINK)[i % 5], 1)
        

@prop
def meadow(p):  # wild flowers and grass, nobody bumps into them
    random.seed(6)
    for i in range(14):
        a, r = random.uniform(0, 2 * pi), 1.3 * random.random() ** .6
        x, y = r * cos(a), r * sin(a)
        if i % 2:
            p.ball((.13, .13, .08), (x, y, .16), ('shell', WHITE, GOLD)[i % 3], 1)
        for j in range(2):
            p.turned([(.06, 0), (.008, random.uniform(.2, .36))], (x + j * .07, y + .04, 0), GRASS if j else '#8fae55', 4, (random.uniform(-.3, .3), random.uniform(-.3, .3), 0))


@prop
def pine(p):
    p.turned([(.17, 0), (.13, .7)], (0, 0, 0), BARK, 9)
    for z, r, h in ((.5, .95, 1.0), (1.1, .76, .95), (1.7, .54, .95)):
        p.turned([(r * .5, z + .04), (r, z), (r * .93, z + .12), (.06, z + h)], (0, 0, 0), 'shell', 12)


@prop
def birch(p):
    p.turned([(.13, 0), (.09, 1.4)], (0, 0, 0), '#f1ece0', 9)
    for z, a in ((.35, 0), (.7, 2), (1.05, 4)):
        p.box((.1, .03, .035), (.1 * cos(a), .1 * sin(a), z), INK, .008, (0, 0, a + pi / 2), 1)
    p.ball((.62, .62, .85), (0, 0, 1.95), 'shell', 2)
    p.ball((.42, .42, .5), (.3, -.15, 1.55), 'shell', 2)
    p.ball((.4, .4, .5), (-.3, .1, 1.65), 'shell', 2)


@prop
def bush(p):
    for x, y, r in ((0, 0, .45), (.4, .08, .34), (-.38, -.05, .36), (.05, -.3, .3)):
        p.ball((r, r, r * .85), (x, y, r * .6), 'shell', 2)
    for a in range(6):
        p.ball(.05, (.42 * cos(a * 1.05), .36 * sin(a * 1.05) - .05, .42 + .1 * (a % 2)), CREAM, 1)


@prop
def signpost(p):
    p.turned([(.07, 0), (.06, 2.2)], (0, 0, 0), DARK, 9)
    p.ball(.1, (0, 0, 2.24), GOLD, 1)
    for z, a, c in ((1.95, .3, RED), (1.62, 2.5, TEAL), (1.3, -.7, GOLD)):
        m = Euler((0, 0, a)).to_matrix()
        p.box((.85, .06, .23), m @ Vector((.36, 0, 0)) + Vector((0, 0, z)), c, .02, (0, 0, a))
        p.box((.165, .058, .165), m @ Vector((.785, 0, 0)) + Vector((0, 0, z)), c, .015, (0, pi / 4, a))
        p.box((.5, .07, .04), m @ Vector((.34, 0, 0)) + Vector((0, 0, z)), WHITE, .01, (0, 0, a), 1)
    p.disc(.24, .1, (0, 0, 0), STONE, .04, 12)


@prop
def telescope(p):
    for a in range(3):
        t = a * 2.094 + .5
        p.turned([(.03, 0), (.03, 1.15)], (.36 * cos(t), .36 * sin(t), 0), WOOD, 7, (.32 * sin(t), -.32 * cos(t), 0))
    p.ball(.09, (0, 0, 1.12), INK, 1)
    p.turned([(.08, -.5), (.09, -.1), (.12, 0), (.12, .55), (.15, .57), (.15, .68)], (0, 0, 1.25), 'shell', 14, (.95, 0, 0))
    p.turned([(.123, .2), (.13, .21), (.13, .27), (.123, .28)], (0, 0, 1.25), GOLD, 14, (.95, 0, 0))


@prop
def duck(p):  # as big as a chair
    p.ball((.42, .52, .32), (0, 0, .28), GOLD, 2)
    p.ball((.14, .22, .12), (0, .46, .42), GOLD, 1, (.6, 0, 0))
    p.ball(.28, (0, -.28, .72), GOLD, 2)
    p.ball((.13, .16, .05), (0, -.57, .68), '#e07a3a', 1)
    for s in (-1, 1):
        p.ball((.1, .28, .17), (.38 * s, .06, .34), '#eebb52', 1, (0, 0, .15 * s))
        p.ball(.042, (.12 * s, -.5, .8), INK, 1)


@prop
def cat(p):  # asleep
    p.ball((.3, .22, .15), (0, 0, .13), '#e8964f', 2)
    p.ball((.13, .12, .11), (-.22, -.1, .14), '#e8964f', 1)
    for s in (-1, 1):
        p.turned([(.045, 0), (.005, .09)], (-.23 + .065 * s, -.09, .22), '#e8964f', 5)
    for x in (-.04, .06, .16):
        p.box((.04, .3, .03), (x, .01, .265 - abs(x) * .18), '#c26f30', .012, (0, x, 0), 1)
    for i in range(6):
        a = .3 - i * .42
        p.ball((.055, .055, .05), (.33 * cos(a) - .02, .27 * sin(a), .06), '#c26f30' if i % 2 else '#e8964f', 1)
    p.ball((.05, .04, .03), (-.33, -.14, .12), CREAM, 1)


@prop
def ball(p):
    for i in range(6):
        def slice(bm, i=i):
            rows = [[bm.verts.new((.32 * sin(t) * cos(a), .32 * sin(t) * sin(a), .32 + .32 * cos(t))) for a in (i * pi / 3, (i + .5) * pi / 3, (i + 1) * pi / 3)] for t in (.05, .6, 1.1, 1.57, 2.1, 2.6, 3.09)]
            for a, b in zip(rows, rows[1:]):
                for j in range(2):
                    bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
        p.add(slice, (RED, WHITE, SKY, WHITE, GOLD, WHITE)[i], Euler((.5, .3, 0)).to_matrix().to_4x4())


@prop
def mower(p):  # a little robot that cuts the grass
    p.disc(.36, .16, (0, 0, .05), WHITE, .06, 20)
    p.disc(.24, .06, (0, .04, .2), 'shell', .025, 18)
    for x in (-.3, .3):
        p.disc(.13, .08, (x + .04, .1, .13), INK, .02, 12, (0, -pi / 2, 0))
    for x in (-.09, .09):
        p.ball(.04, (x, -.33, .15), INK, 1)
    p.turned([(.012, .2), (.012, .75)], (0, .2, 0), INK, 5)
    p.box((.2, .015, .13), (.1, .2, .68), RED, .005, steps=1)


# ---- couches of any length, from pieces of 1 wide. The cushion is in the middle, the back is at +y.
def couch_base(p, w=1.0):
    p.box((w, .92, .22), (0, .04, .17), 'shell', .03)


@prop
def couch_seat(p):
    couch_base(p)
    p.box((.98, .8, .2), (0, -.03, SEAT - .1), 'shell', .06)
    p.box((.97, .24, .44), (0, .37, .67), 'shell', .1, (-.14, 0, 0))
    for x in (-.35, .35):
        p.disc(.045, .1, (x, -.32, 0), WOOD, .01, 8)


@prop
def couch_corner(p):  # backs at +y and -x
    couch_base(p)
    p.box((.98, .92, .2), (0, 0, SEAT - .1), 'shell', .06)
    p.box((.97, .24, .44), (0, .37, .67), 'shell', .1, (-.14, 0, 0))
    p.box((.97, .24, .44), (-.37, 0, .67), 'shell', .1, (-.14, 0, pi / 2))
    p.box((.4, .15, .38), (-.08, .12, .66), CREAM, .07, (-.35, 0, .78))


@prop
def couch_arm(p):
    p.box((.24, .94, .52), (0, .04, .36), 'shell', .1)
    for y in (-.3, .4):
        p.disc(.045, .1, (0, y, 0), WOOD, .01, 8)


@prop
def couch_table(p):
    p.box((1.5, .8, .08), (0, 0, .34), WOOD, .035)
    p.box((1.3, .62, .04), (0, 0, .13), WOOD, .015)
    for x in (-.62, .62):
        for y in (-.28, .28):
            p.turned([(.035, 0), (.045, .32)], (x, y, 0), DARK, 8)
    p.box((.34, .25, .025), (-.42, .1, .395), 'shell', .008, (0, 0, .3), 1)
    p.box((.3, .22, .025), (-.44, .08, .42), CREAM, .008, (0, 0, -.1), 1)
    for x, y, c in ((.1, -.22, NAVY), (.5, -.2, GOLD), (-.08, .24, RED)):
        p.disc(.055, .1, (x, y, .38), c, .012, 10)
        p.disc(.043, .01, (x, y, .473), DARK, .003, 10)
    p.disc(.17, .05, (.36, .12, .38), WHITE, .015, 14)
    for a in range(5):
        p.ball(.055, (.36 + .08 * cos(a * 1.257), .12 + .08 * sin(a * 1.257), .45), (RED, GOLD, '#94b353')[a % 3], 1)


# ---- in the courtyard: plaster, patterned tiles and brass
PLASTER, TERRA, COBALT, AQUA, BRASS, TILE_GREEN = '#f3e3c8', '#c8694a', '#2f62a8', '#3fa7a0', '#d9a441', '#3f8a6b'


def tiles(p, x, y, z, w, h, turn=0, size=.2):
    """A band of tiles on a wall that looks along -y before it is turned: diamonds between two lines."""
    m = Euler((0, 0, turn)).to_matrix()
    at = lambda u, v, out: Vector((x, y, 0)) + m @ Vector((u, -out, 0)) + Vector((0, 0, z + v))
    p.box((w, .03, h), at(0, h / 2, 0), WHITE, .004, (0, 0, turn), 1)
    for v in (.03, h - .03):
        p.box((w, .045, .035), at(0, v, 0), COBALT, .004, (0, 0, turn), 1)
    n = max(1, round(w / size))
    for i in range(n):
        c = (AQUA, COBALT, TERRA, BRASS)[i % 4]
        side = min(h * .5, w / n * .92) * .7
        p.box((side, .045, side), at((i + .5) * w / n - w / 2, h / 2, 0), c, .003, Euler((0, pi / 4, turn)), 1)


def rim(p, inside, outside, low, high, color, sides=8):
    """A wall around something, open in the middle."""
    def make(bm):
        rings = [[bm.verts.new((r * cos(2 * pi * i / sides), r * sin(2 * pi * i / sides), z)) for i in range(sides)] for r, z in ((outside, low), (outside, high), (inside, high), (inside, low))]
        for a, b in zip(rings, rings[1:] + rings[:1]):
            for i in range(sides):
                bm.faces.new((a[i], a[(i + 1) % sides], b[(i + 1) % sides], b[i]))
    p.add(make, color, Euler((0, 0, pi / sides)).to_matrix().to_4x4())


@prop
def fountain(p):  # sit on the edge; the water is not deep
    p.turned([(3.05, 0), (3.05, .09), (2.95, .12)], (0, 0, 0), PLASTER, 8, (0, 0, pi / 8))
    rim(p, 2.2, 2.7, .1, .4, PLASTER)
    rim(p, 2.12, 2.8, .38, SEAT, WHITE)
    flat = 2.7 * cos(pi / 8)
    for i in range(8):
        a = i * pi / 4
        tiles(p, (flat + .01) * sin(a), -(flat + .01) * cos(a), .12, 1.95, .26, a, .245)
    p.turned([(2.16, .3), (2.16, .33)], (0, 0, 0), '#79c7cf', 8, (0, 0, pi / 8))
    for r, c in ((1.6, '#93d5da'), (1.05, '#79c7cf')):
        p.turned([(r, .33), (r, .338)], (0, 0, 0), c, 32)
    p.turned([(.62, .2), (.55, .5), (.24, .6), (.2, 1.05), (.3, 1.16)], (0, 0, 0), WHITE, 16)
    p.turned([(.25, 1.1), (.95, 1.28), (1.12, 1.42), (1.05, 1.44), (.6, 1.36)], (0, 0, 0), AQUA, 32)
    p.turned([(1.0, 1.37), (1.0, 1.4)], (0, 0, 0), '#93d5da', 32)
    p.turned([(.16, 1.35), (.11, 1.9), (.18, 2.0)], (0, 0, 0), WHITE, 14)
    p.turned([(.14, 1.94), (.46, 2.06), (.54, 2.16), (.48, 2.17)], (0, 0, 0), COBALT, 24)
    p.turned([(.47, 2.12), (.47, 2.145)], (0, 0, 0), '#93d5da', 24)
    p.ball((.13, .13, .2), (0, 0, 2.3), BRASS, 2)
    for i in range(8):  # the water that falls
        a = i * pi / 4 + pi / 8
        for t in range(6):
            r, z = 1.06 + .5 * t / 5, 1.42 - 1.05 * (t / 5) ** 1.8
            p.ball((.05, .05, .1), (r * cos(a), r * sin(a), z), '#c9edf0', 1)
        p.ball((.16, .16, .03), (1.6 * cos(a), 1.6 * sin(a), .345), '#e8f8f9', 1)
    for a, c in ((.4, PINK), (1.9, WHITE), (3.3, GOLD), (4.7, PINK), (5.5, WHITE)):  # petals on the water
        p.ball((.09, .07, .02), (1.85 * cos(a), 1.85 * sin(a), .345), c, 1)


def arch(p, x, y, w, low, thick, color, top):
    """Plaster above a round opening: from its springing at `low` to a flat top."""
    r = w / 2

    def make(bm):
        n = 14
        rows = []
        for front in (-thick / 2, thick / 2):
            curve = [bm.verts.new((x - r * cos(pi * i / n), y + front, low + r * sin(pi * i / n))) for i in range(n + 1)]
            line = [bm.verts.new((x - r + w * i / n, y + front, top)) for i in range(n + 1)]
            rows.append((curve, line))
        (c0, l0), (c1, l1) = rows
        for i in range(n):
            bm.faces.new((c0[i], c0[i + 1], l0[i + 1], l0[i]))
            bm.faces.new((c1[i], l1[i], l1[i + 1], c1[i + 1]))
            bm.faces.new((c0[i], c1[i], c1[i + 1], c0[i + 1]))
            bm.faces.new((l0[i], l0[i + 1], l1[i + 1], l1[i]))
        for i in (0, n):
            bm.faces.new((c0[i], l0[i], l1[i], c1[i]))
    p.add(make, color, Matrix.Identity(4))


def pillar(p, x, h):
    p.box((.5, .5, .16), (x, 0, .08), PLASTER, .03)
    p.disc(.17, h - .3, (x, 0, .14), WHITE, .02, 14)
    p.disc(.2, .3, (x, 0, .16), AQUA, .02, 14)
    p.disc(.205, .05, (x, 0, .46), BRASS, .01, 14)
    p.box((.42, .42, .16), (x, 0, h - .08), PLASTER, .03)


def roof(p, w, z, d=.62):
    p.box((w, d - .1, .1), (0, 0, z), PLASTER, .02)
    n = round(w / .22)
    for i in range(n):
        for s in (-1, 1):
            p.box((w / n * .86, d / 2 + .04, .07), ((i + .5) * w / n - w / 2, s * d / 4, z + .13), TILE_GREEN, .03, (s * .42, 0, 0), 1)
    p.box((w, .12, .08), (0, 0, z + .22), TILE_GREEN, .03)


@prop
def arcade(p):  # three open arches, behind a place to meet
    for x in (-2.55, -.85, .85, 2.55):
        pillar(p, x, 1.35)
    for x in (-1.7, 0, 1.7):
        arch(p, x, 0, 1.36, 1.35, .3, PLASTER, 2.28)
        p.disc(.012, .16, (x, 0, 1.86), INK, .002, 6)
        p.turned([(.03, 1.88), (.12, 1.8), (.14, 1.68), (.09, 1.54), (.03, 1.5)], (x, 0, 0), ('#ffcf6b', '#ff9d7a', '#ffcf6b')[round(x / 1.7) + 1], 10)
        p.turned([(.05, 1.9), (.13, 1.81), (.13, 1.79)], (x, 0, 0), BRASS, 10)
    for x in (-2.55, -.85, .85, 2.55):
        p.box((.36, .3, .94), (x, 0, 1.81), PLASTER, .01)
    for s in (-1, 1):
        tiles(p, 0, s * .16, 2.04, 5.4, .22, 0 if s < 0 else pi, .2)
    roof(p, 5.7, 2.32)


@prop

def lantern(p):  # brass, on a tiled foot
    p.box((.5, .5, .5), (0, 0, .25), PLASTER, .04)
    for s in range(4):
        a = s * pi / 2
        tiles(p, .255 * sin(a), -.255 * cos(a), .08, .44, .34, a, .22)
    p.turned([(.2, .5), (.06, .58), (.05, 1.2), (.14, 1.28)], (0, 0, 0), BRASS, 12)
    p.turned([(.14, 1.26), (.24, 1.36), (.24, 1.66), (.14, 1.8)], (0, 0, 0), '#ffd98a', 6)
    for i in range(6):
        a = i * pi / 3
        p.box((.035, .035, .34), (.235 * cos(a), .235 * sin(a), 1.51), BRASS, .008, (0, 0, a), 1)
    p.turned([(.28, 1.66), (.2, 1.8), (.05, 1.98), (.03, 2.08)], (0, 0, 0), BRASS, 6)
    p.ball(.05, (0, 0, 2.1), BRASS, 1)


@prop
def orange_tree(p):  # in a tiled box
    p.box((.92, .92, .5), (0, 0, .25), PLASTER, .04)
    p.box((.8, .8, .04), (0, 0, .49), '#7a5339', .015)
    for s in range(4):
        a = s * pi / 2
        tiles(p, .465 * sin(a), -.465 * cos(a), .08, .84, .34, a, .21)
    p.turned([(.08, .48), (.055, 1.4)], (0, 0, 0), BARK, 8)
    p.ball((.68, .68, .64), (0, 0, 1.85), '#4f8a4a', 2)
    p.ball((.42, .42, .4), (.34, -.2, 1.6), '#629a50', 2)
    p.ball((.4, .4, .38), (-.34, .16, 1.62), '#629a50', 2)
    for i in range(16):
        a, z = i * 2.4, 1 - (i + .5) / 9
        r = max(0, 1 - z * z) ** .5
        p.ball(.1, (.7 * r * cos(a), .7 * r * sin(a), 1.84 + .64 * max(z, -.75)), '#f08a2e', 1)


@prop
def tea_table(p):  # a brass tray with mint tea
    for i in range(6):
        a = i * pi / 3
        p.turned([(.035, 0), (.05, .34)], (.3 * cos(a), .3 * sin(a), 0), DARK, 6)
    p.turned([(.3, .12), (.3, .16)], (0, 0, 0), DARK, 6)
    p.disc(.46, .045, (0, 0, .34), BRASS, .015, 28)
    p.disc(.36, .012, (0, 0, .383), 'shell', .004, 24)
    p.turned([(.07, .39), (.12, .45), (.12, .52), (.05, .6), (.02, .68)], (0, .02, 0), SILVER, 12)
    p.box((.14, .03, .03), (.14, .02, .53), SILVER, .01, (0, -.6, 0), 1)
    for i in range(5):
        a = i * 1.257 + .3
        p.disc(.04, .085, (.27 * cos(a), .27 * sin(a), .39), (TERRA, AQUA, COBALT, GOLD, '#94b353')[i], .008, 10)
    p.ball((.05, .05, .04), (-.12, .1, .43), LEAF, 1)


@prop
def round_table(p):  # in the middle of a big round of sofas
    p.disc(1.15, .07, (0, 0, .33), WOOD, .03, 40)
    p.disc(.8, .012, (0, 0, .397), 'shell', .004, 36)
    p.disc(.5, .3, (0, 0, .03), DARK, .04, 24)
    p.disc(.24, .16, (0, 0, .4), POT, .03, 18)
    for a in range(7):
        p.ball((.12, .12, .13), (.13 * cos(a * .9), .13 * sin(a * .9), .64), LEAF if a % 2 else '#94b353', 1)
    for a in range(5):
        p.ball(.06, (.17 * cos(a * 1.257), .17 * sin(a * 1.257), .75), (PINK, GOLD, WHITE)[a % 3], 1)
    for i in range(12):
        a = i * pi / 6 + .2
        p.disc(.055, .1, (.95 * cos(a), .95 * sin(a), .4), (NAVY, GOLD, RED, TEAL)[i % 4], .012, 10)
    for i in range(3):
        a = i * 2.094 + .9
        p.box((.34, .25, .025), (.62 * cos(a), .62 * sin(a), .42), (SKY, CREAM, PINK)[i], .008, (0, 0, a + .4), 1)


# For on the desks: the middle of its bottom is at 0, about 30 cm wide.
@prop
def on_lamp(p):
    p.disc(.11, .03, (0, 0, 0), NAVY, .012, 14)
    p.turned([(.014, 0), (.014, .36)], (0, 0, .02), GOLD, 6)
    p.turned([(.15, 0), (.13, .03), (.07, .17), (.03, .19)], (0, 0, .31), GOLD, 14)
    p.ball(.05, (0, 0, .32), '#fff1c4', 1)


@prop
def on_books(p):
    for i, (c, a) in enumerate(((NAVY, .15), (CREAM, -.1), ('shell', .3))):
        p.box((.24 - .02 * i, .3 - .02 * i, .045), (0, 0, .024 + .046 * i), c, .01, (0, 0, a), 1)


@prop
def on_plant(p):
    p.disc(.08, .11, (0, 0, 0), POT, .015, 12)
    for a in range(6):
        p.leaf(.26, .09, (0, 0, .1), LEAF if a % 2 else '#94b353', (0, 0, a * 1.05))


@prop
def on_cactus(p):
    p.disc(.08, .1, (0, 0, 0), 'shell', .015, 12)
    p.ball((.065, .065, .15), (0, 0, .2), '#5f8a45', 2)
    p.ball((.035, .035, .07), (.08, 0, .23), '#5f8a45', 1)
    p.ball((.03, .03, .055), (-.075, 0, .19), '#5f8a45', 1)
    p.ball(.035, (0, 0, .35), PINK, 1)


@prop
def on_duck(p):
    p.ball((.09, .11, .07), (0, 0, .065), GOLD, 1)
    p.ball(.065, (0, -.06, .16), GOLD, 1)
    p.ball((.03, .035, .014), (0, -.125, .15), '#e07a3a', 1)
    for s in (-1, 1):
        p.ball(.011, (.03 * s, -.11, .18), INK, 1)


@prop
def on_globe(p):
    p.disc(.09, .025, (0, 0, 0), WOOD, .01, 12)
    p.turned([(.012, 0), (.012, .1)], (0, 0, .02), GOLD, 6)
    p.ball(.13, (0, 0, .22), SKY, 2)
    for x, y, z, s in ((.05, -.1, .26, .06), (-.08, -.07, .2, .05), (.02, .05, .325, .06), (.1, .05, .17, .05)):
        p.ball((s, s, s * .8), (x * .88, y * .88, z), '#94b353', 1)


@prop
def on_picture(p):
    p.box((.24, .03, .19), (0, 0, .1), WOOD, .01, (.2, 0, 0), 1)
    for s in (-1,):
        p.box((.19, .01, .14), (0, .02 * s, .105), SKY, .003, (.2, 0, 0), 1)
        p.ball((.05, .008, .035), (-.03, .032 * s, .08), LEAF, 1)
        p.ball((.02, .008, .02), (.05, .024 * s, .145), GOLD, 1)
    p.box((.24, .03, .19), (0, .001, .1), WOOD, .01, (.2, 0, 0), 1)


@prop
def on_headphones(p):
    p.turned([(.07, 0), (.02, .02), (.016, .28)], (0, 0, 0), WOOD, 8)
    for i in range(9):
        a = pi * i / 8
        p.ball((.025, .022, .025), (.11 * cos(a), 0, .2 + .11 * sin(a)), INK, 1)
    for s in (-1, 1):
        p.ball((.03, .06, .07), (.115 * s, 0, .17), 'shell', 1)


@prop
def on_rocket(p):
    p.turned([(.04, .05), (.07, .1), (.075, .2), (.05, .31), (.008, .39)], (0, 0, 0), WHITE, 12)
    p.turned([(.053, .3), (.055, .305), (.008, .4)], (0, 0, 0), RED, 12)
    p.ball((.03, .015, .03), (0, -.07, .22), SKY, 1)
    for a in range(3):
        t = a * 2.094 - pi / 2
        p.box((.09, .02, .12), (.08 * cos(t), .08 * sin(t), .07), RED, .008, (0, .3, t), 1)


@prop
def on_blocks(p):
    p.box((.1, .1, .1), (-.06, 0, .05), RED, .012, (0, 0, .2), 1)
    p.box((.1, .1, .1), (.07, .02, .05), SKY, .012, (0, 0, -.3), 1)
    p.box((.1, .1, .1), (0, 0, .15), GOLD, .012, (0, 0, .5), 1)
    p.turned([(.06, .2), (.005, .3)], (0, 0, 0), 'shell', 4, (0, 0, 0))


def main():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    made = []
    for make in all_props:
        name = make.__name__.replace('_', '-')
        p = Prop(name)
        make(p)
        o = p.done()
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.ops.export_scene.gltf(filepath=f'{PROPS}/{name}.glb', use_selection=True, export_yup=True, export_animations=False, export_texcoords=False)
        o.data.calc_loop_triangles()
        print('PROP', name, len(o.data.loop_triangles))
        made.append(o)
    if '--' in sys.argv:
        picture(made, sys.argv[-1])


def picture(made, file):
    """All of them side by side."""
    x = y = tall = 0
    for o in sorted(made, key=lambda o: -max(o.dimensions)):
        k = 3 if o.name.startswith('on-') else 1
        o.scale = (k, k, k)
        w, d = o.dimensions.x * k / (k if o.scale.x != 1 and False else 1), o.dimensions.y
        w = max(v[0] for v in o.bound_box) * k - min(v[0] for v in o.bound_box) * k
        d = max(v[1] for v in o.bound_box) * k - min(v[1] for v in o.bound_box) * k
        if x + w > 26:
            x, y, tall = 0, y - tall - 1.1, 0
        o.location = (x - min(v[0] for v in o.bound_box) * k, y - max(v[1] for v in o.bound_box) * k, 0)
        x += w + .8
        tall = max(tall, d)
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -.12))
    bpy.context.object.data.materials.append(paint('#a9c26f'))
    scene = bpy.context.scene
    bpy.ops.object.light_add(type='SUN', rotation=(.6, -.4, 0))
    bpy.context.object.data.energy = 2.6
    scene.world = bpy.data.worlds.new('w')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
    scene.world.node_tree.nodes['Background'].inputs[1].default_value = .6
    middle = Vector((13, (y - tall) / 2, 0))
    bpy.ops.object.camera_add(location=middle + Vector((0, -30, 40)), rotation=(math.atan2(30, 40), 0, 0))
    cam = scene.camera = bpy.context.object
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 29
    scene.view_settings.view_transform = 'Standard'
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x, scene.render.resolution_y = 1800, 1300
    scene.render.filepath = file
    bpy.ops.render.render(write_still=True)


main()
sys.stdout.flush()
os._exit(0)
