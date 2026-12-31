// The things that stand around: what people bump into, where they sit, couches, and what grows between the offices.
import type { Offset } from './types'

export type Rect = { x: number; z: number; w: number; d: number }
/** Something in the way. With a `top` it is so low that people jump over it, or onto it. */
export type Round = { x: number; z: number; r: number; top?: number }
export type Path = { points: Offset[]; w: number }
export type Prop = { kind: string; x: number; z: number; y?: number; turn: number; size: number; color?: string }
export type Seat = { x: number; z: number; facing: number }
const LEAVES = ['#7f9f4a', '#94b353', '#5f8a45', '#4c7a4a', '#a9bf5e', '#e0a93b', '#e39a86']
const BLOSSOMS = ['#e39a86', '#a08ab8', '#7fb8dc', '#e3a835']

// What people bump into, and where they sit, from the middle of a thing that looks along +z.
type Shape = { top?: number; solid?: [x: number, z: number, r: number][]; seats?: [x: number, z: number, facing: number][] }
const half = Math.PI / 2
const SHAPES: Record<string, Shape> = {
  tree: { solid: [[0, 0, 0.35]] }, birch: { solid: [[0, 0, 0.3]] }, bush: { top: 0.65, solid: [[0, 0, 0.55]] },
  plant: { top: 0.6, solid: [[0, 0, 0.35]] },

  shelf: { solid: [[-0.6, 0, 0.3], [0, 0, 0.3], [0.6, 0, 0.3]] },
  'couch-seat': { top: 0.5, solid: [[0, 0, 0.5]] }, 'couch-corner': { top: 0.5, solid: [[0, 0, 0.55]] }, 'couch-table': { top: 0.48, solid: [[-0.4, 0, 0.42], [0.4, 0, 0.42]] },
  'round-table': { top: 0.42, solid: [[0, 0, 1.15]] },
  fountain: { solid: [[0, 0, 2.8]], seats: Array.from({ length: 8 }, (_, i) => [Math.sin(i * half * 0.5) * 2.36, Math.cos(i * half * 0.5) * 2.36, i * half * 0.5]) },
}

/** Something of a thing, wherever that was put. */
const placeOf = ({ x, z, turn, size }: Prop, dx: number, dz: number) =>
  ({ x: x + (dx * Math.cos(turn) + dz * Math.sin(turn)) * size, z: z + (dz * Math.cos(turn) - dx * Math.sin(turn)) * size })
export const solidOf = (props: Prop[]): Round[] => props.flatMap((p) => (SHAPES[p.kind]?.solid ?? []).map(([x, z, r]) => ({ ...placeOf(p, x, z), r: r * p.size, top: SHAPES[p.kind].top && SHAPES[p.kind].top! * p.size })))
export const seatsOf = (props: Prop[]): Seat[] => props.flatMap((p) => (SHAPES[p.kind]?.seats ?? []).map(([x, z, facing]) => ({ ...placeOf(p, x, z), facing: facing + p.turn })))

const put = (kind: string, x: number, z: number, turn = 0, color?: string, size = 1): Prop => ({ kind, x, z, turn, size, color })

/** How deep an office is at least, for a couch with this many seats. */
export const couchNeeds = (size: number) => Math.max(9, size + 0.6)

/** Match each visible cushion to one place in the call. Longer lounges wrap around the ends. */
export function couch(size: number, deep: number) {
  const row = Math.min(size, Math.floor(deep - 3.8))
  const [behind, side] = [-1.5, row / 2 + 0.5]
  const tables = row < 5 ? [0] : [-1, 1]
  const pieces: Prop[] = tables.map((way) => put('couch-table', way * Math.max(1.9, side - 2.1), 0))
  const seats: Seat[] = []
  for (let i = 0; i < row; i++) {
    const x = i - (row - 1) / 2
    pieces.push(put('couch-seat', x, behind))
    seats.push({ x, z: behind + 0.06, facing: 0 })
  }
  for (const way of [-1, 1]) {
    const length = way < 0 ? Math.ceil((size - row) / 2) : Math.floor((size - row) / 2)
    if (!length) {
      pieces.push(put('couch-arm', way * (side - 0.4), behind, 0))
      continue
    }
    pieces.push(put('couch-corner', way * side, behind, way < 0 ? 0 : -half))
    for (let i = 1; i <= length; i++) {
      pieces.push(put('couch-seat', way * side, behind + i, -way * half))
      seats.push({ x: way * (side - 0.06), z: behind + i, facing: -way * half })
    }
    pieces.push(put('couch-arm', way * side, behind + length + 0.6, -way * half))
  }
  seats.sort((a, b) => Math.hypot(a.x, a.z - behind) - Math.hypot(b.x, b.z - behind))
  return { pieces, seats }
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

export const toRect = (a: Rect, x: number, z: number) => Math.hypot(Math.max(0, Math.abs(x - a.x) - a.w / 2), Math.max(0, Math.abs(z - a.z) - a.d / 2))
export function toPath({ points, w }: Path, x: number, z: number) {
  let near = Infinity
  points.slice(1).forEach((b, i) => {
    const a = points[i]
    const [dx, dz] = [b.x - a.x, b.z - a.z]
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)))
    near = Math.min(near, Math.hypot(x - a.x - dx * t, z - a.z - dz * t))
  })
  return near - w / 2
}

/** Trees, bushes and flowers where nothing else is. `busy` is what has to stay free, like the paths. */
export function fill(ground: Rect, busy: Rect[], paths: Path[]): Prop[] {
  const roll = dice(7)
  const between = (low: number, high: number) => low + roll() * (high - low)
  const any = <T>(from: T[], power = 1) => from[Math.floor(roll() ** power * from.length)]
  const props: Prop[] = []
  for (let i = 0; i < ground.w * ground.d * 0.2; i++) {
    const [x, z] = [ground.x + between(-0.5, 0.5) * ground.w, ground.z + between(-0.5, 0.5) * ground.d]
    let room = Math.min(ground.w / 2 - Math.abs(x - ground.x), ground.d / 2 - Math.abs(z - ground.z))
    const free = <T>(list: T[], far: (o: T) => number) => { for (const o of list) if ((room = Math.min(room, far(o))) <= 0.75) return false; return true }
    if (!free(busy, (b) => toRect(b, x, z)) || !free(paths, (p) => toPath(p, x, z)) || !free(props, (o) => Math.hypot(o.x - x, o.z - z) - (o.kind === 'meadow' ? 1.1 : o.kind === 'bush' ? 0.9 : 1.3))) continue
    if (room > 1.25 && roll() < 0.2) props.push(put(roll() < 0.7 ? 'tree' : 'birch', x, z, between(0, 6), any(LEAVES, 1.6), between(0.85, 1.1)))
    else if (room > 0.95 && roll() < 0.3) props.push(put('bush', x, z, between(0, 6), any([...LEAVES.slice(0, 4), ...BLOSSOMS], 1.4), between(0.75, 1)))
    else if (room > 0.75) props.push(put('meadow', x, z, between(0, 6), any(BLOSSOMS), between(0.4, 0.55)))
  }
  return props
}
