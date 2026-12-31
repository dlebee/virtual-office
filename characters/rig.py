"""One simple skeleton for all characters, and their animations. Used by build.py -- rigged.

Every bone has the axes of the character: x to their left, y backwards, z up. So a rotation about x swings
an arm or a leg, the same for everybody. The bones are the same for all, in name and place, so a clip of one plays
on any other: costumes differ, bones do not. "hold" carries what is in the left hand, "skirt" is the hem of the clothes.
"""
import math
import os
from math import cos, sin, pi, radians as rad

import bpy
from mathutils import Euler, Quaternion, Vector

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'rigged')
FPS = 30
HIP, WAIST, NECK = Vector((0, 0, .36)), Vector((0, 0, .42)), Vector((0, 0, .86))
SHOULDER, HAND = Vector((.20, 0, .715)), Vector((.4009, -.0823, .3509))  # the left ones, arms down
SKIRT, TAIL, TIP = Vector((0, 0, .27)), Vector((0, .18, .37)), Vector((0, .44, .43))
SEAT = .45  # how high every seat is
UP = SEAT - .27 - .005  # how far the hips go up to sit on it
DESK, RAISED = .68, .75  # the desk tops
AWAY = .85  # from the middle of the desk to who works there
KEYS = .36  # from the middle of the desk to the middle of the keyboard
HAND_LONG = (HAND - SHOULDER).length
# How long, in frames. The reactions start and end standing still, like Idle does.
CLIPS = {'Idle': 60, 'Walk': 12, 'Run': 10, 'Sit': 60, 'SitWork': 48, 'Work': 48, 'Wave': 44, 'Dance': 60, 'Jump': 27, 'Clap': 36, 'Cheer': 42, 'Shrug': 36,
         'Nod': 30, 'Laugh': 42, 'Facepalm': 48, 'Spin': 27}


def smooth(a, b, x):
    t = max(0, min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def weigh(c):
    """Ties every part to its bones, while it is still clear what it is."""
    c.low = 9
    for o in c.parts:
        points = [v.co for v in o.data.vertices]
        middle = sum(points, Vector()) / len(points)
        bone = o['bone']
        if not bone and max(p.z for p in points) < .26 and abs(middle.x) > .05:
            bone = 'leg.L' if middle.x > 0 else 'leg.R'
        bone = bone or 'spine'
        if bone == 'spine':
            c.low = min(c.low, min(p.z for p in points))
        groups = {}

        def tie(name, i, w):
            if w > .001:
                (groups.get(name) or groups.setdefault(name, o.vertex_groups.new(name=name))).add([i], w, 'REPLACE')
        for i, p in enumerate(points):
            if bone == 'spine':  # bends softly at the waist
                w = smooth(.30, .56, p.z)
                tie('spine', i, w)
                hem = smooth(.35, .28, p.z)
                tie('hips', i, (1 - w) * (1 - hem))
                tie('skirt', i, (1 - w) * hem)
            elif bone == 'tail':
                along = (p - c.tail[0]).dot((c.tail[1] - c.tail[0]).normalized()) / (c.tail[1] - c.tail[0]).length
                root, tip = smooth(-.1, .35, along), smooth(.55, 1.25, along)
                tie('hips', i, 1 - root)
                tie('tail', i, root * (1 - tip))
                tie('tail.tip', i, root * tip)
            else:  # arms and legs turn about the round end of their tube, so nothing opens
                tie(bone, i, 1)


def skeleton(c):
    data = bpy.data.armatures.new(f'{c.name} skeleton')
    o = bpy.data.objects.new(c.name, data)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT')

    def bone(name, at, parent=None):
        b = data.edit_bones.new(name)
        b.head, b.tail, b.roll = at, Vector(at) + Vector((0, .12, 0)), 0
        if parent:
            b.parent = data.edit_bones[parent]
    bone('root', (0, 0, 0))
    bone('hips', HIP, 'root')
    bone('spine', WAIST, 'hips')
    bone('head', NECK, 'spine')
    for side, x in (('L', .125), ('R', -.125)):
        bone(f'arm.{side}', (math.copysign(SHOULDER.x, x), 0, SHOULDER.z), 'spine')
        bone(f'leg.{side}', (x, 0, .36), 'hips')
    bone('hold', HAND, 'arm.L')
    bone('skirt', SKIRT, 'hips')
    bone('tail', TAIL, 'hips')
    bone('tail.tip', TIP, 'tail')
    bpy.ops.object.mode_set(mode='OBJECT')
    return o


def turn(x=0, y=0, z=0):
    return Euler((rad(x), rad(y), rad(z))).to_quaternion()


def rest(side):
    way = HAND - SHOULDER
    return way if side == 'L' else Vector((-way.x, way.y, way.z))


def reach(p, side, hand):
    """Puts a hand somewhere, in the measures of the character standing on the floor. The arm grows a little if it has to."""
    (spin, _), lift = p['spine'], Vector(p['hips'][1])
    s = 1 if side == 'L' else -1
    hand = WAIST + spin.inverted() @ (Vector(hand) - lift - WAIST)
    move = Vector((-s * .015, -.06, .01))
    way = hand - move - Vector((s * SHOULDER.x, 0, SHOULDER.z))
    p[f'arm.{side}'] = rest(side).rotation_difference(way), move, way.length / HAND_LONG


def sit(p):
    p['hips'] = turn(), (0, 0, UP)
    p['skirt'] = turn(), (0, 0, 0), (1.04, 1.04, .08)  # what hangs down lies on the seat
    p['leg.L'], p['leg.R'] = (turn(-80, 0, 7), (0, 0, .035)), (turn(-80, 0, -7), (0, 0, .035))
    p['tail'] = turn(14), (0, 0, .02)


def pose(clip, t):
    """Where everything is at t, from 0 to 1. Gives {bone: (rotation, movement)}; the start and the end are the same."""
    a = 2 * pi * t
    p = {}
    if clip == 'Idle':
        breath = (1 - cos(a)) / 2
        p['spine'] = turn(-1.2 * breath), (0, 0, .014 * breath)
        p['head'] = turn(1.6 * breath, 1.5 * sin(a)), (0, 0, .004 * breath)
        out = 3.5 * breath
        p['arm.L'], p['arm.R'] = (turn(-1.5 * breath, -out), (0, 0, 0)), (turn(-1.5 * breath, out), (0, 0, 0))
        p['tail'], p['tail.tip'] = (turn(0, 0, 7 * sin(a)), (0, 0, 0)), (turn(0, 6 * sin(a - .8)), (0, 0, 0))
    elif clip == 'Walk':
        step = sin(a)
        p['hips'] = turn(5, 3.5 * sin(a), 5 * step), (0, 0, .085 * abs(cos(a)) - .012)
        p['spine'] = turn(4, -2 * sin(a), -9 * step), (0, 0, 0)
        p['head'] = turn(-7 + 1.5 * cos(2 * a), -2.5 * sin(a), 4 * step), (0, 0, 0)
        p['leg.L'], p['leg.R'] = (turn(-54 * step - 5), (0, 0, .03 * max(0, cos(a)))), (turn(54 * step - 5), (0, 0, .03 * max(0, -cos(a))))
        p['arm.L'], p['arm.R'] = (turn(48 * step, -7), (0, 0, 0)), (turn(-48 * step, 7), (0, 0, 0))
        p['tail'], p['tail.tip'] = (turn(4 * cos(2 * a), 0, -12 * step), (0, 0, 0)), (turn(0, 9 * sin(a - .9)), (0, 0, 0))
    elif clip == 'Run':  # leans into it, both feet off the floor twice in a loop
        step, air = sin(a), abs(sin(a))
        p['hips'] = turn(13, 4 * sin(a), 9 * step), (0, -.02, .075 * air - .01)
        p['spine'] = turn(13, -3 * sin(a), -17 * step), (0, 0, 0)
        p['head'] = turn(-19 + 3 * cos(2 * a), -2 * sin(a), 8 * step), (0, 0, 0)
        p['leg.L'] = turn(-76 * step - 8), (0, 0, .07 * max(0, cos(a)))
        p['leg.R'] = turn(76 * step - 8), (0, 0, .07 * max(0, -cos(a)))
        p['arm.L'] = turn(74 * step - 38, -14), (0, -.02, .01)
        p['arm.R'] = turn(-74 * step - 38, 14), (0, -.02, .01)
        p['tail'], p['tail.tip'] = (turn(10 + 6 * cos(2 * a), 0, -15 * step), (0, 0, 0)), (turn(0, 11 * sin(a - .9)), (0, 0, 0))
    elif clip == 'Sit':
        breath = (1 - cos(a)) / 2
        sit(p)
        p['spine'], p['head'] = (turn(-2 - breath), (0, 0, .010 * breath)), (turn(3 + 1.5 * breath, 1.5 * sin(a)), (0, 0, 0))
        p['arm.L'] = p['arm.R'] = turn(-34 - 2 * breath), (0, 0, 0)
        p['hold'] = turn(), (0, 0, 0), .001  # no room for it between lap and table
        p['tail.tip'] = turn(0, 5 * sin(a)), (0, 0, 0)
    elif clip in ('Work', 'SitWork'):  # typing: the hands take turns, the eyes on the screen
        top = DESK if clip == 'SitWork' else RAISED
        p['hips'] = turn(), (0, 0, 0)
        if clip == 'SitWork':
            sit(p)
        else:
            p['hips'] = turn(0, 1.5 * sin(a)), (.012 * sin(a), 0, 0)
            p['leg.L'] = p['leg.R'] = turn(0, -1.5 * sin(a)), (-.012 * sin(a), 0, 0)
        p['spine'] = turn(5 + .8 * sin(a)), (0, 0, .004 * sin(2 * a))
        p['head'] = turn((1 if clip == 'SitWork' else -5) + 2 * sin(2 * a), 0, 5 * sin(a)), (0, 0, 0)
        for side, s in (('L', 1), ('R', -1)):
            tap = max(0, sin(6 * a + (0 if s > 0 else pi)))
            reach(p, side, (s * .115 + .028 * sin(a + s), KEYS - AWAY, top + (.108 if clip == 'SitWork' else .135) + .030 * tap))
        p['hold'] = turn(), (0, 0, 0), .001  # put away, to have both hands free
        p['tail.tip'] = turn(0, 6 * sin(a)), (0, 0, 0)
    elif clip == 'Wave':
        up = turn(0, 15 * sin(3 * a)) @ Vector((-.76, -.44, .47))  # beside the face, not in it
        p['arm.R'] = rest('R').rotation_difference(up), (-.045, -.02, .015)
        p['arm.L'] = turn(0, -2 - 2 * cos(a)), (0, 0, 0)
        p['spine'] = turn(-1, 2.5 + 1.2 * sin(3 * a)), (0, 0, .008 * (1 - cos(a)) / 2)
        p['head'] = turn(-2, 5 + 2 * sin(3 * a - .5)), (0, 0, 0)
        p['tail'], p['tail.tip'] = (turn(0, 0, 14 * sin(2 * a)), (0, 0, 0)), (turn(0, 9 * sin(2 * a - .8)), (0, 0, 0))
    else:
        react(clip, t, a, p)
    return p


def react(clip, t, a, p):
    on = smooth(0, .2, t) * smooth(0, .2, 1 - t)  # in and out of the pose
    still = (0, 0, 0)

    def aim(side, way, much=1, move=still):
        """Points an arm somewhere; way is for the left arm, and mirrored for the right."""
        name = f'arm.{side}'
        s = 1 if side == 'L' else -1
        there = rest(side).rotation_difference(Vector((s * way[0], way[1], way[2])))
        p[name] = Quaternion().slerp(there, much), (s * move[0] * much, move[1] * much, move[2] * much)

    def both_arms(way, much=1, move=still):
        aim('L', way, much, move)
        aim('R', way, much, move)

    def hop(height, left=0, right=0, bend=0):
        """Up in the air, or with bend, down in the knees while the feet stay where they are."""
        p['hips'] = p.get('hips', (turn(), still))[0], (0, 0, height - bend)
        p['leg.L'], p['leg.R'] = (turn(left), (0, 0, bend)), (turn(right), (0, 0, bend))

    p['tail.tip'] = turn(0, 6 * sin(-.8)), still  # as at the start of Idle
    if clip == 'Dance':  # four beats, an arm up on each side in turn
        beat = sin(2 * a)
        p['hips'] = turn(0, 9 * beat, 16 * beat), still
        hop(.10 * abs(sin(4 * a)), -26 * max(0, beat), -26 * max(0, -beat))
        p['spine'] = turn(3 * abs(beat), -13 * beat, -10 * beat), still
        p['head'] = turn(5 * sin(4 * a), 12 * beat), still
        for side, up in (('L', max(0, beat)), ('R', max(0, -beat))):
            other = max(0, -beat if side == 'L' else beat)
            if up >= other:
                aim(side, (.62, -.40, .68), up ** .7, (.05, -.02, .03))
            else:
                aim(side, (.80, .10, -.35), other ** .7)
        p['tail'] = turn(0, 0, -20 * beat), still
    elif clip == 'Jump':
        air = max(0, min(1, (t - .24) / .52))
        height = 4 * air * (1 - air)
        knees = .075 * sin(pi * smooth(0, .24, t)) + .065 * sin(pi * smooth(.76, 1, t))
        p['hips'] = turn(8 * knees / .075), still
        hop(.62 * height, -34 * height, 26 * height, knees)
        p['spine'], p['head'] = (turn(10 * knees / .075 - 5 * height), still), (turn(-8 * height), still)
        both_arms((.72, -.34, .60), smooth(0, .55, height), (.05, -.02, .03))
    elif clip == 'Clap':
        apart = (1 + cos(8 * a)) / 2
        both_arms((-.20 + .46 * apart, -.40, -.03), on)
        p['spine'], p['head'] = (turn(3 * on, 2 * sin(4 * a) * on), still), (turn(4 * on * cos(8 * a), 4 * sin(2 * a)), still)
        hop(.022 * on * (1 - apart))
    elif clip == 'Cheer':
        up = smooth(0, .16, t) * smooth(0, .2, 1 - t)
        bounce = abs(sin(3 * pi * t)) if t < 1 else 0
        both_arms((.64 + .10 * sin(6 * a), -.40, .66), up, (.06, -.03, .04))
        hop(.20 * bounce, -14 * bounce, 14 * bounce)
        p['spine'], p['head'] = (turn(-5 * up, 4 * sin(3 * a) * up), still), (turn(-9 * up, 5 * sin(3 * a) * up), still)
        p['tail'] = turn(0, 0, 22 * sin(4 * a)), still
    elif clip == 'Shrug':
        lift = on * (1 + .18 * sin(2 * a))
        both_arms((.80, -.42, .10), on, (.01, -.02, .055))
        p['spine'], p['head'] = (turn(-3 * on), (0, 0, .015 * lift)), (turn(3 * on, 14 * on), (0, 0, -.022 * lift))
    elif clip == 'Nod':
        down = sin(2 * a) ** 2 * (1 if t < .5 else .8)
        p['head'], p['spine'] = (turn(25 * down), (0, -.01 * down, 0)), (turn(5 * down), still)
    elif clip == 'Laugh':
        shake = abs(sin(5 * a)) * on
        both_arms((-.26, -.46, -.34), on, (.02, -.03, 0))
        p['hips'] = turn(0, 2.5 * sin(5 * a) * on), still
        hop(.035 * shake)
        lean = 7 * sin(2 * a) * on
        p['spine'] = turn(-13 * on + lean, 4 * sin(5 * a) * on), (0, 0, .025 * shake)
        p['head'] = turn(-17 * on + lean + 9 * shake, 5 * sin(5 * a) * on), still
        p['tail'] = turn(0, 0, 10 * sin(5 * a) * on), still
    elif clip == 'Facepalm':
        there = smooth(.06, .30, t) * smooth(0, .22, 1 - t)
        no = sin(6 * a) * smooth(.30, .42, t) * smooth(.24, .34, 1 - t)
        aim('R', (-.10, -.50, .44), there, (-.02, -.10, .06))
        p['arm.R'] += (1 + .28 * there,)  # those arms are too short to reach the face, so they grow a little
        p['spine'], p['head'] = (turn(3 * there), still), (turn(9 * there, -4 * there, 10 * no), still)
    elif clip == 'Spin':
        air = sin(pi * t)
        p['root'] = turn(0, 0, 0) if t in (0, 1) else Quaternion((0, 0, 1), 2 * pi * smooth(0, 1, t)), still
        hop(.20 * air ** 2, -12 * air, 12 * air)
        both_arms((.86, -.16, .22), smooth(0, .5, air), (.02, 0, .01))
        p['head'] = turn(-4 * air), still


def finish(c, body, x, y):
    o = skeleton(c)
    body.parent = o
    body.modifiers.new('Skeleton', 'ARMATURE').object = o
    c.body, c.rig, c.actions, c.top = body, o, {}, max(v.co.z for v in body.data.vertices)
    anim = o.animation_data_create()
    for b in o.pose.bones:
        b.rotation_mode = 'QUATERNION'
    for clip, length in CLIPS.items():
        action = c.actions[clip] = bpy.data.actions.new(f'{c.name} {clip}')
        anim.action = action
        for frame in range(length + 1):
            now = pose(clip, frame / length)
            for b in o.pose.bones:
                spin, move, *size = now.get(b.name, (Quaternion(), (0, 0, 0)))
                b.rotation_quaternion, b.location = spin, move
                b.keyframe_insert('rotation_quaternion', frame=frame)
                b.keyframe_insert('location', frame=frame)
                b.scale = size[0] if size and isinstance(size[0], tuple) else (size or [1])[0:1] * 3
                if size:
                    b.keyframe_insert('scale', frame=frame)
        slot = anim.action_slot
        anim.action = None
        track = anim.nla_tracks.new()
        track.name = clip
        strip = track.strips.new(clip, 0, action)
        strip.action_slot = slot
        track.mute = False
    os.makedirs(OUT, exist_ok=True)
    bpy.context.scene.render.fps = FPS
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{c.name.lower()}.glb', use_selection=True, export_yup=True, export_texcoords=False,
                              export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_frame_step=1,
                              export_optimize_animation_size=True, export_skins=True, export_def_bones=False, export_rest_position_armature=True)
    print(f'RIGGED {c.name}: {sum(len(p.vertices) - 2 for p in body.data.polygons)} triangles, lowest {c.low:.2f}')
    body.name = f'{c.name} body'
    c.shell.name = f'{c.name} shell'
    o.location = (x, y, 0)


SHOTS = [('Idle', 0), ('Walk', .25), ('Run', .25), ('Run', .5), ('Sit', 0), ('SitWork', .04), ('SitWork', .04), ('Work', .04), ('Work', .04),
         ('Sit', 0), ('Sit', 0), ('Clap', .25), ('Cheer', .5), ('Jump', .5)]
STAGE = [None] * 4 + ['desk', 'desk', 'desk', 'desk up', 'desk up', 'table-2', 'bench', None, None, None]
FROM = {5: (-3.6, -.6, 2.2), 7: (-3.6, -.6, 2.2), 6: (1.6, -4.0, 3.2), 8: (1.6, -4.0, 3.2), 4: (3.4, -1.2, 1.7), 9: (3.4, -1.2, 1.7), 10: (3.4, -1.2, 1.7)}


def sheet(made, stage_floor):
    """Small pictures of the poses, one file for each character and pose, in a folder given by SHEET."""
    folder = os.environ.get('SHEET')
    scene = bpy.context.scene
    for c in made:
        for track in c.rig.animation_data.nla_tracks:
            track.mute = track.name != 'Idle'
    bpy.ops.wm.save_as_mainfile(filepath=f'{OUT}/rigged.blend')
    if not folder:
        return
    for o in bpy.data.objects:
        if o.name.endswith(' label'):
            o.hide_render = True
    props = {}
    # Standing, the platform is under the feet, and all of it is that much lower: see ../map/props/build.py.
    stages = {'desk': [('desk', (0, -AWAY, 0), 0), ('desk-top', (0, -AWAY, 0), 0), ('desk-chair', (0, .14, 0), 0)],
              'desk up': [('desk', (0, -AWAY, -.2), 0), ('desk-top', (0, -AWAY, RAISED - DESK), 0), ('desk-chair', (.98, .1, -.2), -.75), ('desk-mat', (0, 0, -.2), 0)],
              'table-2': [('table-2', (0, -1.05, .045), pi / 2)], 'bench': [('bench', (0, .02, 0), 0)]}
    for stage, parts in stages.items():
        props[stage] = []
        for kind, at, turn in parts:
            before = set(bpy.data.objects)
            bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, '../../map/props', f'{kind}.glb'))
            for o in [o for o in bpy.data.objects if o not in before]:
                props[stage].append(o)
                if not o.parent:
                    o.location, o.rotation_mode, o.rotation_euler = at, 'XYZ', (0, 0, turn)
    camera = bpy.data.objects.new('Check', bpy.data.cameras.new('Check'))
    scene.collection.objects.link(camera)
    camera.data.lens = 58
    scene.camera = camera
    scene.render.resolution_x, scene.render.resolution_y = 150, 185
    scene.render.resolution_percentage = int(os.environ.get('SIZE', 100))
    scene.eevee.taa_render_samples = 8
    only = os.environ.get('ONLY')
    for c in made:
        if only and c.name.lower() not in only.split(','):
            continue
        c.rig.location = (0, 0, 0)
        for track in c.rig.animation_data.nla_tracks:
            track.mute = True
        for other in made:
            other.body.hide_render = other is not c
        for i, (clip, t) in enumerate(SHOTS):
            if os.environ.get('SHOT') and str(i) not in os.environ['SHOT'].split(','):
                continue
            anim = c.rig.animation_data
            for b in c.rig.pose.bones:
                b.scale = (1, 1, 1)
            anim.action = c.actions[clip]
            anim.action_slot = c.actions[clip].slots[0]
            scene.frame_set(round(CLIPS[clip] * t))
            for kind, parts in props.items():
                for o in parts:
                    o.hide_render = kind != STAGE[i]
            at = Vector(FROM.get(i) or ((-3.6, -3.2, 2.6) if clip in ('Walk', 'Run') else (-1.3, -4.3, 3.6)))
            look = Vector((0, -.35 if STAGE[i] else 0, .9))
            camera.location, camera.rotation_euler = at, (look - at).to_track_quat('-Z', 'Y').to_euler()
            scene.render.filepath = f'{folder}/{c.name.lower()}-{i}.png'
            bpy.ops.render.render(write_still=True)
