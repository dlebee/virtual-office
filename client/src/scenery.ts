// What makes the grounds nice: paths, gardens, places to hang out and so on, around the offices. The same for everybody.
import type { Offset } from './types'

export type Rect = { x: number; z: number; w: number; d: number }
export type Round = { x: number; z: number; r: number }
export type Path = { points: Offset[]; w: number }
export type Prop = { kind: string; x: number; z: number; y?: number; turn: number; size: number; color?: string }
export type Seat = { x: number; z: number; facing: number }
/** `solid` is what nobody walks through, except on `decks` over the water. */
export type Scenery = { paths: Path[]; lawns: (Round & { dark: boolean })[]; ponds: Round[]; decks: Rect[]; props: Prop[] }

const LEAVES = ['#7f9f4a', '#94b353', '#5f8a45', '#4c7a4a', '#a9bf5e', '#e0a93b', '#e39a86']
const NEEDLES = ['#4c7a4a', '#5a8a58', '#3f7058']
const BLOSSOMS = ['#e39a86', '#a08ab8', '#7fb8dc', '#e3a835']

// What people bump into, and where they sit, from the middle of a thing that looks along +z.
type Shape = { solid?: [x: number, z: number, r: number][]; seats?: [x: number, z: number, facing: number][] }
const half = Math.PI / 2
const SHAPES: Record<string, Shape> = {
  tree: { solid: [[0, 0, 0.35]] }, pine: { solid: [[0, 0, 0.4]] }, birch: { solid: [[0, 0, 0.3]] }, bush: { solid: [[0, 0, 0.55]] },
  lamp: { solid: [[0, 0, 0.12]] }, signpost: { solid: [[0, 0, 0.25]] }, plant: { solid: [[0, 0, 0.35]] }, telescope: { solid: [[0, 0, 0.5]] },
  duck: { solid: [[0, 0, 0.45]] }, ball: { solid: [[0, 0, 0.3]] }, mower: { solid: [[0, 0, 0.35]] }, cat: { solid: [[0, 0, 0.3]] },
  'low-table': { solid: [[0, 0, 0.6]] },
  coffee: { solid: [[-0.8, 0, 0.8], [0, 0, 0.8], [0.8, 0, 0.8]] },
  cart: { solid: [[-0.6, 0, 0.65], [0, 0, 0.65], [0.6, 0, 0.65]] },
  shelf: { solid: [[-0.6, 0, 0.3], [0, 0, 0.3], [0.6, 0, 0.3]] },
  flowers: { solid: [[-0.6, 0, 0.75], [0.6, 0, 0.75]] },
  pingpong: { solid: [[-0.9, 0, 0.7], [0, 0, 0.7], [0.9, 0, 0.7]] },
  bench: { solid: [[-0.5, 0, 0.4], [0.5, 0, 0.4]], seats: [[-0.42, 0.02, 0], [0.42, 0.02, 0]] },
  pouf: { solid: [[0, 0, 0.35]], seats: [[0, 0, 0]] },
  armchair: { solid: [[0, 0, 0.5]], seats: [[0, 0.08, 0]] },
  sofa: { solid: [[-0.6, 0, 0.48], [0, 0, 0.48], [0.6, 0, 0.48]], seats: [[-0.45, 0.08, 0], [0.45, 0.08, 0]] },
  'sofa-corner': {
    solid: [[-1, -1, 0.5], [-0.3, -1, 0.5], [0.4, -1, 0.5], [1, -1, 0.5], [-1, -0.3, 0.5], [-1, 0.4, 0.5], [-1, 1, 0.5]],
    seats: [[0, -0.92, 0], [0.95, -0.92, 0], [-0.92, 0, half], [-0.92, 0.88, half]],
  },
  hammock: { solid: [[-1.5, 0, 0.35], [-0.7, 0, 0.4], [0, 0, 0.4], [0.7, 0, 0.4], [1.5, 0, 0.35]], seats: [[0, 0.05, 0]] },
  picnic: {
    solid: [[-0.5, -0.45, 0.6], [0.5, -0.45, 0.6], [-0.5, 0.45, 0.6], [0.5, 0.45, 0.6]],
    seats: [[-0.5, -0.82, 0], [0.5, -0.82, 0], [-0.5, 0.82, Math.PI], [0.5, 0.82, Math.PI]],
  },
  landmark: {
    solid: [[0, 0, 3.4]],
    seats: Array.from({ length: 10 }, (_, i) => [Math.sin((i / 5) * Math.PI) * 3.08, Math.cos((i / 5) * Math.PI) * 3.08, (i / 5) * Math.PI]),
  },
}

/** Something of a thing, wherever that was put. */
const placeOf = ({ x, z, turn, size }: Prop, dx: number, dz: number) =>
  ({ x: x + (dx * Math.cos(turn) + dz * Math.sin(turn)) * size, z: z + (dz * Math.cos(turn) - dx * Math.sin(turn)) * size })
export const solidOf = (props: Prop[]): Round[] => props.flatMap((p) => (SHAPES[p.kind]?.solid ?? []).map(([x, z, r]) => ({ ...placeOf(p, x, z), r: r * p.size })))
export const seatsOf = (props: Prop[]): Seat[] => props.flatMap((p) => (SHAPES[p.kind]?.seats ?? []).map(([x, z, facing]) => ({ ...placeOf(p, x, z), facing: facing + p.turn })))

const put = (kind: string, x: number, z: number, turn = 0, color?: string, size = 1): Prop => ({ kind, x, z, turn, size, color })

/** Soft seats round a low table, about 5 by 5. Every number gives another set. */
export function lounge(x: number, z: number, color: string, kind: number): Prop[] {
  const around = [put('rug', x, z, 0, color), put('low-table', x, z + 0.1)]
  if (kind % 3 === 0) return [...around, put('sofa', x, z - 1.65, 0, color), put('armchair', x + 1.75, z + 0.3, -half - 0.2, '#f1e3c4'), put('pouf', x - 1.6, z + 0.5, 0, color)]
  if (kind % 3 === 1) return [...around, put('sofa-corner', x - 0.35, z - 0.45, 0, color), put('pouf', x + 1.5, z + 0.9, 0, '#e3a835'), put('pouf', x + 0.4, z + 1.7, 0, color)]
  return [...around, put('armchair', x - 1.1, z - 1.5, 0.35, color), put('armchair', x + 1.1, z - 1.5, -0.35, color), put('pouf', x - 1.6, z + 0.8, 0, '#f1e3c4'), put('pouf', x + 1.6, z + 0.8, 0, '#f1e3c4')]
}

/** What a team does when it is not working; about 5 by 4. */
export function hobby(x: number, z: number, color: string, kind: number): Prop[] {
  return [
    () => [put('pingpong', x, z, 0, color), put('ball', x + 2.3, z + 1.2)],
    () => [put('hammock', x, z - 0.6, 0, color), put('shelf', x, z - 2.1), put('cat', x - 1.4, z + 0.9)],
    () => [put('picnic', x, z, 0, color), put('duck', x + 2.2, z + 1.2, 0.5)],
    () => [put('telescope', x - 1.6, z - 0.2, 0.6, color), put('flowers', x + 0.9, z - 0.9, 0, color), put('bench', x + 0.9, z + 1.1, 0, color)],
    () => [put('shelf', x, z - 1.6), put('pouf', x - 1, z, 0.4, color), put('pouf', x + 0.4, z + 0.3, -0.4, '#e3a835'), put('mower', x + 2, z + 1, 0.7, color)],
  ][kind % 5]()
}

/** Instead of a desk, in an office. */
export function corner(x: number, z: number, color: string, kind: number): Prop[] {
  return [
    () => [put('low-table', x, z), put('pouf', x - 1, z - 0.2, 0, color), put('pouf', x + 0.9, z + 0.4, 0, '#e3a835'), put('pouf', x + 0.3, z - 1.05, 0, '#f1e3c4')],
    () => [put('armchair', x - 0.5, z, 0.25, color), put('plant', x + 0.8, z - 0.2, 0, color)],
    () => [put('shelf', x, z - 0.9, 0, color), put('pouf', x + 0.2, z + 0.4, 0, color)],
  ][kind % 3]()
}

/** In the meadow where an office can open. */
export function resting(x: number, z: number, color: string, kind: number): Prop[] {
  return [
    () => [put('picnic', x, z, 0.2, color)],
    () => [put('hammock', x, z, 0.15, color), put('ball', x + 2.2, z + 1)],
    () => [put('flowers', x - 1.7, z - 0.6, 0.2, color), put('flowers', x + 1.6, z - 0.9, -0.3, '#a08ab8'), put('bench', x, z + 1.6, Math.PI, color)],
  ][kind % 3]()
}

/** Always the same numbers, so the trees are at the same place for everybody. */
function dice(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const toRect = (a: Rect, x: number, z: number) => Math.hypot(Math.max(0, Math.abs(x - a.x) - a.w / 2), Math.max(0, Math.abs(z - a.z) - a.d / 2))
function toPath({ points, w }: Path, x: number, z: number) {
  let near = Infinity
  points.slice(1).forEach((b, i) => {
    const a = points[i]
    const [dx, dz] = [b.x - a.x, b.z - a.z]
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)))
    near = Math.min(near, Math.hypot(x - a.x - dx * t, z - a.z - dz * t))
  })
  return near - w / 2
}

/** Gardens where nothing else is. `busy` is what has to stay free: areas with what is around them, and places kept for later. */
export function decorate(ground: Rect, busy: Rect[], paths: Path[], fixed: Prop[], later: Round[]): Scenery {
  const roll = dice(7)
  const between = (low: number, high: number) => low + roll() * (high - low)
  const any = <T>(from: T[], power = 1) => from[Math.floor(roll() ** power * from.length)]
  const props: Prop[] = [...fixed]
  const lawns: Scenery['lawns'] = later.map((place) => ({ ...place, dark: false }))
  const ponds: Round[] = []
  const decks: Rect[] = []
  const zones: Round[] = []
  const inside = (x: number, z: number) => Math.min(ground.w / 2 - Math.abs(x - ground.x), ground.d / 2 - Math.abs(z - ground.z))
  const room = (x: number, z: number) => Math.min(
    inside(x, z) - 0.8, ...busy.map((b) => toRect(b, x, z)), ...paths.map((p) => toPath(p, x, z) - 0.6), ...zones.map((o) => Math.hypot(x - o.x, z - o.z) - o.r),
  )
  const somewhere = (): Offset => ({ x: ground.x + between(-0.5, 0.5) * ground.w, z: ground.z + between(-0.5, 0.5) * ground.d })
  const plantTree = (x: number, z: number, kind: string) => {
    if (kind === 'pine') props.push(put('pine', x, z, between(0, 6), any(NEEDLES), between(0.9, 1.5)))
    else if (kind === 'birch') props.push(put('birch', x, z, between(0, 6), any(LEAVES.slice(0, 6), 1.5), between(1, 1.4)))
    else if (kind === 'bush') props.push(put('bush', x, z, between(0, 6), any([...LEAVES.slice(0, 4), ...BLOSSOMS], 1.4), between(0.8, 1.25)))
    else props.push(put('tree', x, z, between(0, 6), any(LEAVES, 1.6), between(0.9, 1.5)))
  }
  /** Trees between two circles, not too close to each other. */
  const grove = ({ x, z, r }: Round, from: number, kinds: string[], count: number) => {
    const trees: Offset[] = []
    for (let i = 0; i < count * 6 && trees.length < count; i++) {
      const [angle, out] = [between(0, Math.PI * 2), Math.sqrt(between((from / r) ** 2, 1)) * (r - 0.6)]
      const at = { x: x + Math.cos(angle) * out, z: z + Math.sin(angle) * out }
      if (trees.some((t) => Math.hypot(t.x - at.x, t.z - at.z) < 2.1)) continue
      trees.push(at)
      plantTree(at.x, at.z, any(kinds))
    }
  }

  const gardens: { least: number; wet?: boolean; make: (zone: Round) => void }[] = [
    { least: 5.2, wet: true, make: (zone) => { // water, with a jetty to look at the duck from
      const r = Math.min(5.6, zone.r - 1.8)
      const { x, z } = { x: zone.x, z: zone.z - 0.5 }
      ponds.push({ x, z, r })
      decks.push({ x: x + 0.6, z: z + r - 1.5, w: 0.9, d: 4.6 })
      props.push(put('jetty', x + 0.6, z + r + 0.6), put('duck', x - r * 0.42, z - r * 0.35, 0.8), put('lilies', x - r * 0.45, z + r * 0.4), put('lilies', x + r * 0.45, z - r * 0.55, 2))
      for (const p of props) if (p.kind === 'lilies') p.y = 0.05 // on the water
      if (r > 4) props.push(put('boat', x + r * 0.5, z + r * 0.2, 0.5))
      for (const angle of [0.3, 2.4, 3.6, 5.2]) props.push(put('reeds', x + Math.cos(angle) * r * 1.02, z + Math.sin(angle) * r * 1.02, angle, undefined, 1.2))
      props.push(put('bench', x - 2.2, z + r + 1.3, Math.PI, '#4fa39a'))
      for (let a = 3.4; a < 6.2; a += 0.7) plantTree(x + Math.cos(a) * (r + 1.3), z + Math.sin(a) * (r + 1.2), any(['birch', 'tree', 'bush']))
    } },
    { least: 4.2, make: ({ x, z, r }) => {
      props.push(put('picnic', x - 1.6, z - 1, 0.15, '#d9604c'), put('picnic', x + 2, z + 1.4, -0.25, '#e3a835'), put('ball', x - 1.4, z + 2.3), put('meadow', x + 2, z - 2, 1, '#d9806c'))
      grove({ x, z, r }, Math.min(r - 1, 4.4), ['tree', 'bush', 'birch'], Math.round(r))
    } },
    { least: 3.4, make: (zone) => grove(zone, 0, ['pine', 'pine', 'birch', 'bush'], Math.round(zone.r ** 2 * 0.3)) },
    { least: 4, make: ({ x, z, r }) => {
      props.push(put('hammock', x, z, 0.2, '#e39a86'), put('low-table', x + 1.8, z + 1.7), put('pouf', x + 0.7, z + 2.2, 0, '#7fb8dc'), put('mower', x - 2, z + 2, 0.8, '#4fa39a'), put('meadow', x - 1.8, z + 1.2, 0, '#a08ab8'))
      grove({ x, z: z - 0.5, r }, Math.min(r - 0.8, 3.4), ['birch', 'birch', 'tree'], Math.round(r))
    } },
    { least: 3.6, make: ({ x, z, r }) => {
      BLOSSOMS.slice(0, 3).forEach((color, i) => props.push(put('flowers', x + Math.cos(i * 2.1 - 1.57) * 2.1, z + Math.sin(i * 2.1 - 1.57) * 1.9, i * 1.1, color)))
      props.push(put('bench', x - 0.1, z + 3.1, Math.PI, '#e3a835'))
      if (r > 4.5) grove({ x, z, r }, 4.2, ['bush', 'tree'], 5)
    } },
    { least: 3.4, make: (zone) => grove(zone, 0, ['tree', 'tree', 'bush', 'birch'], Math.round(zone.r ** 2 * 0.3)) },
  ]
  // The largest free place first, each with the next kind of garden that fits.
  const waiting = [...gardens]
  for (let n = 0; n < 60; n++) {
    let best: Round = { x: 0, z: 0, r: 0 }
    for (let i = 0; i < 260; i++) {
      const at = somewhere()
      const r = Math.min(7.6, room(at.x, at.z))
      if (r > best.r) best = { ...at, r }
    }
    if (best.r < 2.4) break
    const next = waiting.findIndex((g) => g.least <= best.r && (!g.wet || busy.every((b) => toRect(b, best.x, best.z) > best.r + 4))) // an office may grow, but not into water
    lawns.push({ ...best, r: best.r * 1.02, dark: n % 3 !== 1 })
    if (next >= 0) {
      const [garden] = waiting.splice(next, 1)
      garden.make(best)
      waiting.push(garden)
    } else grove(best, 0, ['tree', 'pine', 'bush', 'birch'], 3)
    zones.push({ ...best, r: best.r + 0.5 })
  }
  // Something small in what is left.
  const small: Offset[] = []
  for (let i = 0; i < 900; i++) {
    const at = somewhere()
    const free = room(at.x, at.z)
    if (free < 0.7 || small.some((o) => Math.hypot(o.x - at.x, o.z - at.z) < 3.6)) continue
    small.push(at)
    if (free > 1.6 && roll() < 0.35) plantTree(at.x, at.z, any(['tree', 'birch', 'bush']))
    else if (free > 1.2 && roll() < 0.3) plantTree(at.x, at.z, 'bush')
    else props.push(put('meadow', at.x, at.z, between(0, 6), any(BLOSSOMS), between(0.6, 0.9)))
  }
  return { paths, lawns, ponds, decks, props }
}
