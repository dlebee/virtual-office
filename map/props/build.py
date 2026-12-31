"""Makes the furniture people sit and work at: desk, desk-standing, table-2/3/4 and bench. The other props come from ../build.py.

  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python build.py

It borrows the shapes and paints of ../build.py, and changes nothing there. Every seat is SEAT high once it stands in the app.
Who works at a desk is at y AWAY, looking along -y, sitting or standing. These numbers are also in ../../characters/rig.py.
"""
import os
import sys

PROPS = os.path.dirname(os.path.abspath(__file__))
source = open(f'{PROPS}/../build.py').read()
exec(compile(source[:source.index('def desk():')].replace('os.path.dirname(os.path.abspath(__file__))', repr(os.path.join(PROPS, '..'))), 'map', 'exec'))

SEAT, RUG = .45, .045  # the app puts the tables on a rug of this height, the people beside it on the floor
DESK, RAISED, AWAY, KEYS = .68, .75, .85, .36


def chair(p, x, y, turn):
    m = Euler((0, 0, turn)).to_matrix()
    at = lambda *v: Vector((x, y, 0)) + m @ Vector(v)
    p.disc(.24, .05, at(0, 0, .02), INK, sides=5)
    p.disc(.035, .32, at(0, 0, .06), INK, sides=10)
    p.box((.52, .44, .09), at(0, 0, SEAT - .045), 'shell', .04, (0, 0, turn))
    p.box((.06, .04, .30), at(0, .235, .54), INK, .012, (-.12, 0, turn))
    p.box((.44, .07, .26), at(0, .245, .73), 'shell', .034, (-.12, 0, turn))


def on_top(p, z):
    """What is on every desk; z is its surface. Lamps, plants and so on differ: see hangout.py."""
    p.box((.86, .46, .010), (0, .18, z + .005), 'shell', .004)
    p.box((.46, .15, .022), (0, KEYS, z + .017), WHITE, .009)  # the keyboard
    for i in range(3):
        p.box((.41, .030, .008), (0, KEYS - .042 + i * .042, z + .030), INK, .003)
    p.ball((.038, .055, .024), (.33, KEYS, z + .018), WHITE, 1)
    p.box((.46, .27, .022), (0, .08, z + .021), '#c9ccd2', .009)  # the laptop
    p.box((.46, .022, .30), (0, -.085, z + .165), '#c9ccd2', .009, (.22, 0, 0))
    p.box((.41, .009, .25), (0, -.069, z + .167), '#9fd2ea', .004, (.22, 0, 0))
    p.disc(.055, .11, (.66, .15, z), CREAM, .012, 16)
    p.disc(.045, .012, (.66, .15, z + .102), DARK, .004, 16)


def desk():
    p = Prop('desk')
    p.box((2, .9, .08), (0, 0, DESK - .04), WOOD, .035)
    for x in (-.86, .86):
        for y in (-.32, .32):
            p.turned([(.03, 0), (.045, .6)], (x, y, 0), DARK, 10)
    p.box((1.7, .05, .36), (0, -.36, .42), WHITE, .02)  # carries the name
    p.box((.44, .6, .5), (-.66, .06, .33), WHITE, .035)
    for z in (.22, .44):
        p.box((.36, .03, .16), (-.66, .37, z), 'shell', .012)
        p.box((.1, .03, .025), (-.66, .39, z), GOLD, .01)
    on_top(p, DESK)
    chair(p, 0, AWAY + .14, 0)
    return p.done()


def desk_standing():
    p = Prop('desk-standing')
    p.box((2, .9, .08), (0, 0, RAISED - .04), WOOD, .035)
    for x in (-.78, .78):
        p.box((.12, .84, .05), (x, 0, .03), INK, .02)
        p.box((.13, .15, .42), (x, 0, .25), WHITE, .02)
        p.box((.09, .10, .34), (x, 0, .53), '#c9ccd2', .012)
    p.box((1.6, .07, .05), (0, 0, .64), INK, .015)
    p.box((1.7, .05, .36), (0, -.36, .49), WHITE, .02)  # carries the name
    p.box((.12, .03, .035), (.42, .43, .655), INK, .01)  # up and down
    p.box((.04, .02, .016), (.42, .447, .655), GOLD, .005)
    on_top(p, RAISED)
    chair(p, .98, AWAY + .10, -.75)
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
    radius, top = max(1.05, size * 1.4 / (2 * pi)), SEAT - RUG
    for i in range(size):
        a = i / size * 2 * pi + (pi / 2 if size % 2 else 0)
        x, y = -cos(a) * radius, sin(a) * radius
        p.turned([(.19, 0), (.18, .03), (.05, .06), (.045, .2), (.09, top - .08)], (x, y, 0), DARK, 16)
        p.disc(.25, .09, (x, y, top - .09), 'shell', .035, 24)
        p.disc(.04, .07, (x * .3 + .05 * y, y * .3 - .05 * x, .6), [NAVY, GOLD, POT, CREAM][i % 4], .012, 12)
    return p.done()


def bench():
    p = Prop('bench')
    for y in (-.17, 0, .17):
        p.box((1.7, .14, .06), (0, y, SEAT - .03), WOOD, .025)
    for z in (.62, .79):
        p.box((1.7, .05, .13), (0, .27, z), WOOD, .022, (-.12, 0, 0))
    for x in (-.65, .65):
        p.box((.08, .48, .38), (x, 0, .2), 'shell', .03)
        p.box((.07, .06, .5), (x, .3, .63), 'shell', .025, (-.12, 0, 0))
    return p.done()


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()
for o in (desk(), desk_standing(), table(2), table(3), table(4), bench()):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f'{PROPS}/{o.name}.glb', use_selection=True, export_yup=True, export_animations=False, export_texcoords=False)
    o.data.calc_loop_triangles()
    print('PROP', o.name, len(o.data.loop_triangles))
sys.stdout.flush()
os._exit(0)
