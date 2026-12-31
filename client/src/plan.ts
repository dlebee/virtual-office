import { decorate, type Prop, type Rect, type Scenery, SOLID } from './scenery'
import { areaOf, type Config, type ExtraSpot, type Offset, type Person } from './types'

export type Point = { x: number; z: number; facing: number }
export type Area = { id: string; name: string; color: string; kind: 'hall' | 'common' | 'team' | 'shared'; x: number; z: number; w: number; d: number; anchor: Offset }
export type Desk = { id: string; x: number; z: number }
export type Spot = { id: string; name: string; x: number; z: number; r: number; size: number }
export type Plan = { areas: Area[]; desks: Desk[]; spots: Spot[]; scenery: Scenery; benches: Prop[] }

const TEAM_COLORS = ['#5b9bd0', '#7f9648', '#b5483a', '#8a6bb0', '#3f9a93', '#c9783a']
const SHARED_COLOR = '#e0a93b'
const DESK_W = 3.8
const ROW_D = 4.8
const SPOT_GAP = 0.8 // between meeting spots in an office
const PLAZA_GAP = 9 // and outside
const GAP = 17 // between offices, also for what is added to them
const APRON = 8 // from the meeting spots outside to the offices
const EDGE = 20 // of the ground around everything
const STANDING_W = 9
const COMMON_COLORS = ['#d9806c', '#6fae9b', '#a08ab8']

export const teamColor = (config: Config, team: string) => {
  const index = (config.teams ?? []).findIndex((t) => t.id === team)
  return index < 0 ? '#8c8371' : TEAM_COLORS[index % TEAM_COLORS.length]
}

const seatRadius = (size: number) => Math.max(1.05, (size * 1.4) / (Math.PI * 2))
const spotRadius = (size: number) => seatRadius(size) + 0.8
const numbered = (area: string, sizes: number[] | null) =>
  (sizes ?? []).map((size, i) => ({ id: `${area}/spot-${i + 1}`, name: '', size, r: spotRadius(size) }))

/** From the middle to both sides: 1, 0, 2 for three. */
const fromMiddle = (count: number) => Array.from({ length: count }, (_, i) => i).sort((a, b) => Math.abs(a - (count - 1) / 2) - Math.abs(b - (count - 1) / 2) || a - b)

/**
 * Lays out the grounds: a hallway with rows of offices on both sides and much space between them. There is room for
 * all shared offices and added meeting spots from the start, so nothing moves when they come and go.
 */
export function layOut(config: Config, shared: string[], extra: ExtraSpot[]): Plan {
  type Sized = Omit<Spot, 'x' | 'z'>
  const teams = config.teams ?? []
  const { sharedOffices } = config
  const offices = [
    ...teams.map((t) => ({ kind: 'team' as const, id: t.id, name: t.name, color: teamColor(config, t.id), desks: t.desks, spots: numbered(t.id, t.spots) })),
    ...Array.from({ length: sharedOffices.max }, (_, i) => ({
      kind: 'shared' as const, id: `shared-${i + 1}`, name: `Shared ${i + 1}`, color: SHARED_COLOR, desks: sharedOffices.desks, spots: numbered(`shared-${i + 1}`, sharedOffices.spots),
    })),
  ].map((o) => {
    const across = Math.ceil(Math.sqrt(o.desks * 1.3))
    const tall = o.spots.reduce((sum, s) => sum + s.r * 2 + SPOT_GAP, 1.2)
    const aside = o.spots.length ? Math.max(...o.spots.map((s) => s.r)) * 2 + SPOT_GAP : 0
    return { ...o, across, d: Math.max(ROW_D * Math.ceil(o.desks / across) + 2, tall), w: across * DESK_W + aside + 1 }
  })
  const added = (area: string): Sized[] => extra.filter((s) => areaOf(s.id) === area).map((s) => ({ ...s, r: spotRadius(s.size) }))

  const perSide = Math.ceil(offices.length / 2)
  const columns = fromMiddle(Math.min(perSide, Math.max(2, Math.ceil(Math.sqrt(perSide * 1.5)))))
  const slotW = Math.max(12, ...offices.map((o) => o.w)) + GAP
  const slotD = Math.max(8, ...offices.map((o) => o.d)) + GAP * 0.7
  const fixed = numbered('hall', config.hallwaySpots)
  // Along the hallway: a common area, the small meeting spots, and the other common areas. On both ends is room for more spots.
  const commons = (config.commonAreas ?? []).map((c, i) => {
    const spots = numbered(c.id, c.spots)
    return { id: c.id, name: c.name, color: COMMON_COLORS[i % COMMON_COLORS.length], spots, w: spots.reduce((sum, s) => sum + s.r * 2 + 3, 3), d: Math.max(6, ...spots.map((s) => s.r * 2)) + 4 }
  })
  const row = [...commons.slice(0, 1), ...fixed, ...commons.slice(1)]
  const widthOf = (item: (typeof row)[number]) => ('w' in item ? item.w : item.r * 2)
  const start = -(STANDING_W + row.reduce((sum, item) => sum + widthOf(item) + PLAZA_GAP, 0)) / 2
  const slot = spotRadius(4) * 2 + PLAZA_GAP
  const end = -start + Math.ceil(config.extraSpots / 2) * slot
  const strip = Math.max(2.2, ...fixed.map((s) => s.r), ...commons.map((c) => c.d / 2)) + APRON // half of what is free between the sides
  const depth = strip + Math.ceil(perSide / Math.max(1, columns.length)) * slotD - GAP * 0.7 + EDGE
  const right = Math.max((columns.length * slotW) / 2 - GAP / 2 + EDGE, end + EDGE / 2)
  const left = -right
  const ground = { x: 0, z: 0, w: right - left, d: depth * 2 }

  const bench = (x: number, z: number, turn: number): Prop => ({ kind: 'bench', x, z, turn, size: 1 })
  const places = offices.map((o, i) => {
    const order = Math.floor(i / 2)
    const side = i % 2 ? 1 : -1
    const x = (columns[order % columns.length] - (columns.length - 1) / 2) * slotW
    const front = strip + Math.floor(order / columns.length) * slotD
    return { x, z: side * (front + o.d / 2), w: o.w, d: o.d }
  })
  const plan: Plan = {
    areas: [{ id: 'hall', name: 'Hallway', color: '#cbbfa6', kind: 'hall', ...ground, anchor: { x: start, z: 0 } }],
    desks: [], spots: [], benches: [],
    scenery: sceneryOf(config, () => decorate(ground, places, {
      start: -end, end, half: 3.4, coffee: { x: start + 2, z: -8.5 }, apron: strip,
      avenues: columns.slice(1).map((_, i) => (i + 1 - columns.length / 2) * slotW),
    })),
  }
  let x = start + STANDING_W
  for (const item of row) {
    if ('w' in item) {
      const { spots, ...area } = item
      plan.areas.push({ ...area, kind: 'common', x: x + area.w / 2, z: 0, anchor: { x, z: -area.d / 2 } })
      let inside = x + 3
      for (const spot of spots) {
        plan.spots.push({ ...spot, x: inside + spot.r, z: 0 })
        inside += spot.r * 2 + 3
      }
      for (const side of [-1, 1]) plan.benches.push(bench(x + area.w / 2, side * (area.d / 2 - 0.5), side < 0 ? 0 : Math.PI))
    } else plan.spots.push({ ...item, x: x + item.r, z: 0 })
    x += widthOf(item) + PLAZA_GAP
  }
  for (const spot of added('hall')) { // each number has its place, at one end or the other
    const n = Number(spot.id.split('-').pop()) - fixed.length - 1
    plan.spots.push({ ...spot, x: (n % 2 ? -1 : 1) * (-start + (Math.floor(n / 2) + 0.5) * slot), z: 0 })
  }
  for (const area of commons.flatMap((c) => added(c.id))) { // above and below the others
    const common = plan.areas.find((a) => a.id === areaOf(area.id))!
    const n = Number(area.id.split('-').pop()) - commons.find((c) => c.id === common.id)!.spots.length - 1
    plan.spots.push({ ...area, x: common.x + (Math.floor(n / 2) % 3 - 1) * 5.5, z: (n % 2 ? -1 : 1) * (common.d / 2 + area.r + 0.6) })
  }

  offices.forEach(({ across, desks, spots, ...area }, i) => {
    if (area.kind === 'shared' && !shared.includes(area.id)) return
    const west = places[i].x - area.w / 2
    const top = places[i].z - area.d / 2
    for (let n = 0; n < desks; n++) {
      plan.desks.push({ id: `${area.id}/desk-${n + 1}`, x: west + 0.5 + DESK_W * ((n % across) + 0.5), z: top + 3 + Math.floor(n / across) * ROW_D })
    }
    // Added spots get columns of their own, and the office grows into the space beside it.
    const stacks: Sized[][] = spots.length ? [spots] : []
    let stack: Sized[] | undefined
    for (const spot of added(area.id)) {
      if (!stack || [...stack, spot].reduce((sum, s) => sum + s.r * 2 + SPOT_GAP, 1.2) > area.d) stacks.push(stack = [])
      stack.push(spot)
    }
    let east = west + 0.5 + across * DESK_W
    for (const spots of stacks) {
      const w = Math.max(...spots.map((s) => s.r)) * 2 + SPOT_GAP
      let z = top + 0.8
      for (const spot of spots) {
        plan.spots.push({ ...spot, x: east + w / 2, z: z + spot.r })
        z += spot.r * 2 + SPOT_GAP
      }
      east += w
    }
    const w = Math.max(area.w, east + 0.5 - west)
    plan.areas.push({ ...area, w, x: west + w / 2, z: places[i].z, anchor: { x: west, z: top } })
    for (const z of [-2, 2]) plan.benches.push(bench(west - 2, places[i].z + z, Math.PI / 2)) // to sit together beside the office
  })
  return plan
}

const sceneries = new WeakMap<Config, Scenery>() // it never changes while we are in the office
function sceneryOf(config: Config, make: () => Scenery) {
  let scenery = sceneries.get(config)
  if (!scenery) sceneries.set(config, scenery = make())
  return scenery
}

const REACH = 0.85 // from the desk to who works there, sitting or standing

/** A seat of a meeting spot. */
export function seatAt(spot: Spot, seat: number): Point {
  const angle = (seat / spot.size) * Math.PI * 2 + (spot.size % 2 ? Math.PI / 2 : 0)
  const r = seatRadius(spot.size)
  return { x: spot.x - Math.cos(angle) * r, z: spot.z - Math.sin(angle) * r, facing: Math.atan2(Math.cos(angle), Math.sin(angle)) }
}

/** Where someone is: where they walked to, else at their seat, worked out from the plan. */
export function standing(plan: Plan, person: Person): Point {
  if (person.at) return { ...fromOffset(plan, person.area, person.at), facing: 0 }
  const spot = plan.spots.find((s) => s.id === person.spot)
  if (spot) return seatAt(spot, person.seat)
  const desk = plan.desks.find((d) => d.id === person.desk)
  if (desk) return { x: desk.x, z: desk.z - REACH, facing: 0 }
  const { anchor } = plan.areas[0]
  const perRow = Math.floor((STANDING_W - 1) / 1.7)
  return {
    x: anchor.x + 1.3 + (person.seat % perRow) * 1.7,
    z: anchor.z - 0.9 + (Math.floor(person.seat / perRow) % 2) * 1.7,
    facing: 0,
  }
}

export function areaName(config: Config, area: string) {
  if (area === 'hall') return 'Hallway'
  const common = config.commonAreas?.find((c) => c.id === area)
  if (common) return common.name
  if (area.startsWith('shared-')) return `Shared ${area.split('-')[1]}`
  return config.teams?.find((t) => t.id === area)?.name ?? area
}

export const sizeName = (size: number) => (size === 2 ? '1:1' : `${size} people`)
export const spotName = (spot: { name: string; size: number }) => spot.name || sizeName(spot.size)

const anchorOf = (plan: Plan, area: string) => (plan.areas.find((a) => a.id === area) ?? plan.areas[0]).anchor

export function fromOffset(plan: Plan, area: string, at: Offset): Offset {
  const { x, z } = anchorOf(plan, area)
  return { x: x + at.x, z: z + at.z }
}
export function toOffset(plan: Plan, area: string, p: Offset): Offset {
  const { x, z } = anchorOf(plan, area)
  return { x: Math.round((p.x - x) * 100) / 100, z: Math.round((p.z - z) * 100) / 100 }
}

const BODY = 0.42

export function areaAt(plan: Plan, { x, z }: Offset): string {
  const inside = (a: Area) => Math.abs(x - a.x) < a.w / 2 && Math.abs(z - a.z) < a.d / 2
  return plan.areas.find((a) => a.kind !== 'hall' && inside(a))?.id ?? 'hall'
}

export const spotAt = (plan: Plan, p: Offset) => plan.spots.find((s) => Math.hypot(p.x - s.x, p.z - s.z) < s.r)

/** Whether there is room to stand: on the ground, and not in the furniture. */
export function isFree({ areas: [ground], desks, spots, scenery, benches }: Plan, { x, z }: Offset): boolean {
  return Math.abs(x - ground.x) < ground.w / 2 - BODY && Math.abs(z - ground.z) < ground.d / 2 - BODY
    && !desks.some((d) => Math.abs(x - d.x) < 1 + BODY && Math.abs(z - d.z) < 0.4 + BODY)
    && !spots.some((s) => Math.hypot(x - s.x, z - s.z) < 0.42 + BODY)
    && !benches.some((b) => Math.hypot(x - b.x, z - b.z) < SOLID.bench + BODY)
    && !scenery.solid.some((s) => Math.hypot(x - s.x, z - s.z) < s.r + BODY)
}

const STEP = 0.5
type Grid = { free: Uint8Array; columns: number; rows: number; ground: Rect }
const grids = new WeakMap<Plan, Grid>()

function gridOf(plan: Plan): Grid {
  let grid = grids.get(plan)
  if (!grid) {
    const [ground] = plan.areas
    const [columns, rows] = [Math.ceil(ground.w / STEP), Math.ceil(ground.d / STEP)]
    grid = { free: new Uint8Array(columns * rows), columns, rows, ground }
    for (let c = 0; c < grid.free.length; c++) grid.free[c] = Number(isFree(plan, middleOf(grid, c)))
    grids.set(plan, grid)
  }
  return grid
}
const cellAt = ({ columns, rows, ground }: Grid, p: Offset) =>
  Math.min(rows - 1, Math.max(0, Math.floor((p.z - ground.z + ground.d / 2) / STEP))) * columns
  + Math.min(columns - 1, Math.max(0, Math.floor((p.x - ground.x + ground.w / 2) / STEP)))
const middleOf = ({ columns, ground }: Grid, c: number): Offset =>
  ({ x: ground.x - ground.w / 2 + ((c % columns) + 0.5) * STEP, z: ground.z - ground.d / 2 + (Math.floor(c / columns) + 0.5) * STEP })

function isStraight(grid: Grid, a: Offset, b: Offset) {
  const far = Math.hypot(b.x - a.x, b.z - a.z)
  const steps = Math.ceil(far / 0.25)
  for (let i = 1; i < steps; i++) {
    if (!grid.free[cellAt(grid, { x: a.x + ((b.x - a.x) * i) / steps, z: a.z + ((b.z - a.z) * i) / steps })]) return false
  }
  return true
}

/** The way to walk, around the furniture. */
export function route(plan: Plan, from: Offset, to: Offset): Offset[] {
  const grid = gridOf(plan)
  if (isStraight(grid, from, to)) return [to]
  const { free, columns, rows } = grid
  // Looks in circles from the goal until it finds where we are; then each step knows the next.
  const next = new Int32Array(free.length).fill(-1)
  const [start, goal] = [cellAt(grid, from), cellAt(grid, to)]
  next[goal] = goal
  const queue = [goal]
  for (let i = 0; i < queue.length && next[start] < 0; i++) {
    const [column, row] = [queue[i] % columns, Math.floor(queue[i] / columns)]
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const [x, z] = [column + dx, row + dz]
      const c = z * columns + x
      if (x < 0 || z < 0 || x >= columns || z >= rows || next[c] >= 0 || (c !== start && !free[c])) continue
      next[c] = queue[i]
      queue.push(c)
    }
  }
  if (next[start] < 0 || start === goal) return [to]
  const way: Offset[] = []
  for (let c = start; c !== goal; c = next[c]) way.push(middleOf(grid, next[c]))
  way[way.length - 1] = to
  // Cuts the corners that do not matter.
  const short: Offset[] = []
  let here = from
  for (let i = 0; i < way.length; i++) {
    for (let j = way.length - 1; j > i; j--) if (isStraight(grid, here, way[j])) { i = j; break }
    short.push(here = way[i])
  }
  return short
}
