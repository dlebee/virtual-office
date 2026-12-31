import { corner, decorate, hobby, lounge, type Path, type Prop, type Rect, type Round, type Scenery, resting, type Seat, seatsOf, solidOf } from './scenery'
import { areaOf, type Config, type ExtraSpot, type Offset, type Person } from './types'

export type Point = { x: number; z: number; facing: number }
export type Area = { id: string; name: string; color: string; kind: 'hall' | 'common' | 'team' | 'shared'; x: number; z: number; w: number; d: number; anchor: Offset }
export type Desk = { id: string; x: number; z: number }
export type Spot = { id: string; name: string; x: number; z: number; r: number; size: number }
export type Plan = { areas: Area[]; desks: Desk[]; spots: Spot[]; scenery: Scenery; hangouts: Prop[]; solid: Round[]; seats: Seat[] }

const TEAM_COLORS = ['#5b9bd0', '#7f9648', '#b5483a', '#8a6bb0', '#3f9a93', '#c9783a']
const SHARED_COLOR = '#e0a93b'
const DESK_W = 3.8
const ROW_D = 4.8
const SPOT_GAP = 0.8 // between meeting spots in an office
const PLAZA_GAP = 5.3 // and outside
const GAP = 12 // between offices, also for what is added to them
const FRONT = 6.4 // before an office: its name, and who is inside
const BEHIND = 6.8 // the soft seats of an office
const EDGE = 7 // of the ground around everything
const STANDING_W = 9
const LOUNGE_W = 6.4 // the soft seats of a common area
const EXTRA_Z = 8 // from the middle of the hallway to the spots people add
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
 * Lays out the grounds: common areas and small meeting spots along the middle, with the landmark, and rows of offices on
 * both sides. The size follows from what there is. There is room for all shared offices and added meeting spots from the
 * start, so nothing moves when they come and go.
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
    return { ...o, across, d: Math.max(ROW_D * Math.ceil(o.desks / across) + 2, tall), w: Math.max(12, across * DESK_W + aside + 1) }
  })
  const added = (area: string): Sized[] => extra.filter((s) => areaOf(s.id) === area).map((s) => ({ ...s, r: spotRadius(s.size) }))

  // The middle: the small meeting spots in a row, places for more beside the landmark and the entrance, and common areas on both sides.
  const fixed = numbered('hall', config.hallwaySpots)
  const fixedW = fixed.reduce((sum, s) => sum + s.r * 2 + PLAZA_GAP, -PLAZA_GAP)
  const extraAt = (n: number): Offset => ({ x: (n % 2 ? 1 : -1) * (10 + Math.floor(n / 4) * 7.5), z: n % 4 < 2 ? EXTRA_Z : -EXTRA_Z })
  const plaza = Math.max(9, fixedW / 2, config.extraSpots ? Math.abs(extraAt(config.extraSpots - 1).x) + spotRadius(4) : 0) + 2.4
  const reach = { [-1]: plaza, 1: plaza } as Record<number, number>
  const commons = (config.commonAreas ?? []).map((c, i) => {
    const spots = numbered(c.id, c.spots)
    const [w, d] = [spots.reduce((sum, s) => sum + s.r * 2 + 2.4, 2.4) + LOUNGE_W, Math.max(6, ...spots.map((s) => s.r * 2)) + 4]
    const side = i % 2 ? 1 : -1
    const x = side * (reach[side] + w / 2)
    reach[side] += w + 6
    return { id: c.id, name: c.name, color: COMMON_COLORS[i % COMMON_COLORS.length], spots, w, d, side, x }
  })

  // The offices: columns as wide as their widest office, on both sides of the middle.
  const perSide = Math.ceil(offices.length / 2)
  const columns = fromMiddle(Math.min(perSide, Math.ceil(Math.sqrt(perSide * 2))))
  const cells = offices.map((_, i) => ({ side: i % 2 ? 1 : -1, column: columns[Math.floor(i / 2) % columns.length], row: Math.floor(i / 2 / columns.length) }))
  const widths = columns.map((_, column) => Math.max(...offices.filter((_, i) => cells[i].column === column).map((o) => o.w)))
  const span = widths.reduce((sum, w) => sum + w + GAP, -GAP)
  const westOf = (column: number) => widths.slice(0, column).reduce((sum, w) => sum + w + GAP, -span / 2)
  const strip = Math.max(EXTRA_Z + spotRadius(4), ...commons.map((c) => c.d / 2 + 3)) + FRONT
  const depthOf = (side: number, row: number) => Math.max(0, ...offices.filter((_, i) => cells[i].side === side && cells[i].row === row).map((o) => o.d))
  const frontOf = (side: number, row: number): number => (row ? frontOf(side, row - 1) + depthOf(side, row - 1) + BEHIND + 3 + FRONT : strip)
  const places = offices.map((o, i) => {
    const { side, column, row } = cells[i]
    return { x: westOf(column) + widths[column] / 2, z: side * (frontOf(side, row) + o.d / 2), w: o.w, d: o.d }
  })
  const [left, right] = [-1, 1].map((side) => side * (Math.max(span / 2 + 2, reach[side] - (commons.some((c) => c.side === side) ? 6 : 0)) + EDGE))
  const [north, south] = [-1, 1].map((side) => side * (Math.max(strip, ...places.filter((p) => p.z * side > 0).map((p) => Math.abs(p.z) + p.d / 2 + BEHIND)) + 3))
  const ground = { x: (left + right) / 2, z: (north + south) / 2, w: right - left, d: south - north }
  const landmark = { x: 0, z: -EXTRA_Z + 0.3 }
  const start = { x: -4.2, z: 6.6 }

  const scenery = sceneryOf(config, () => {
    const crossing = places.map((p) => p.x)
    const paths: Path[] = [
      { w: 4, points: wind(Math.min(-plaza, ...crossing), Math.max(plaza, ...crossing)) },
      { w: 14.6, points: [{ x: 0, z: -4.6 }, { x: 0, z: 4.6 }] }, // the square with the landmark
      ...places.map((p, i): Path => {
        const { side, column, row } = cells[i]
        const front = p.z - side * (p.d / 2 - 0.3)
        if (!row) return { w: 3, points: [{ x: p.x, z: front }, { x: p.x + side * 0.7, z: front - side * 5 }, { x: p.x, z: side * 4 }, { x: p.x, z: 0 }] }
        const inward = column < (columns.length - 1) / 2 || (column === (columns.length - 1) / 2 && columns.length > 1)
        const aside = inward ? westOf(column) + widths[column] + GAP / 2 : westOf(column) - GAP / 2
        const turn = front - side * (FRONT + 1.4)
        return { w: 3, points: [{ x: p.x, z: front }, { x: p.x, z: turn + side * 1.5 }, { x: p.x + Math.sign(aside - p.x) * 2, z: turn }, { x: aside - Math.sign(aside - p.x) * 2, z: turn }, { x: aside, z: turn - side * 2 }, { x: aside, z: turn / 2 }, { x: aside, z: 0 }] }
      }),
    ]
    const busy: Rect[] = [
      { x: 0, z: 0, w: plaza * 2, d: (EXTRA_Z + spotRadius(4) + 0.6) * 2 },
      ...commons.map((c) => ({ x: c.x, z: 0, w: c.w + 2, d: (strip - FRONT + 2.6) * 2 })),
      ...places.map((p) => ({ x: p.x + 2, z: p.z + Math.sign(p.z) * (BEHIND - FRONT) / 2, w: p.w + 6, d: p.d + BEHIND + FRONT })),
    ]
    const lamps = [[-6.3, -4.4], [6.3, -4.4], [-6.3, 4.4], [6.3, 4.4], ...commons.flatMap((c) => [-1, 1].map((s) => [c.x - c.side * (c.w / 2 + 1.1), s * 2.9]))]
    const thing = (kind: string, x: number, z: number, turn = 0, color?: string): Prop => ({ kind, x, z, turn, size: 1, color })
    return decorate(ground, busy, paths, [
      thing('landmark', landmark.x, landmark.z), thing('signpost', -6.2, 9.8), thing('duck', 6.1, 9.4, -0.5),
      thing('coffee', -plaza - 1.4, -EXTRA_Z), thing('cart', plaza + 1.4, -EXTRA_Z, 0, '#4fa39a'),
      ...lamps.map(([x, z]) => thing('lamp', x, z)),
    ], places.filter((_, i) => offices[i].kind === 'shared').map(({ x, z, d }) => ({ x, z, r: d / 2 + 2 })))
  })
  const plan: Plan = {
    areas: [{ id: 'hall', name: 'Hallway', color: '#cbbfa6', kind: 'hall', ...ground, anchor: start }],
    desks: [], spots: [], hangouts: [], solid: [], seats: [], scenery,
  }
  let x = -fixedW / 2
  for (const spot of fixed) {
    plan.spots.push({ ...spot, x: x + spot.r, z: 0 })
    x += spot.r * 2 + PLAZA_GAP
  }
  for (const { spots, side, ...area } of commons) {
    const west = area.x - area.w / 2
    plan.areas.push({ ...area, kind: 'common', z: 0, anchor: { x: west, z: -area.d / 2 } })
    let inside = west + 2.4 + (side < 0 ? LOUNGE_W : 0)
    for (const spot of spots) {
      plan.spots.push({ ...spot, x: inside + spot.r, z: 0 })
      inside += spot.r * 2 + 2.4
    }
    const soft = area.x + side * (area.w - LOUNGE_W) / 2 // at the far end
    const thing = (kind: string, x: number, z: number, turn: number, color?: string): Prop => ({ kind, x, z, turn, size: 1, color })
    plan.hangouts.push(
      { ...thing('rug', soft, 0.3, 0, area.color), y: 0.045 }, thing('low-table', soft - side * 0.2, 0.5, 0), thing('sofa-corner', soft + side * 0.5, -0.4, side < 0 ? 0 : -Math.PI / 2, area.color),
      thing('armchair', soft - side * 0.6, 2.6, Math.PI + side * 0.3, '#f1e3c4'), thing('pouf', soft - side * 2, 1.3, 0, '#e3a835'), thing('shelf', soft, -area.d / 2 + 0.5, 0, area.color),
      thing('cat', soft + side * 2.2, 2.8, 0.4),
    )
    for (const edge of [-1, 1]) plan.hangouts.push(thing('bench', area.x - side * LOUNGE_W / 2, edge * (area.d / 2 - 0.6), edge < 0 ? 0 : Math.PI, area.color))
  }
  // Each number has its place.
  for (const spot of added('hall')) plan.spots.push({ ...spot, ...extraAt(Number(spot.id.split('-').pop()) - fixed.length - 1) })
  for (const spot of commons.flatMap((c) => added(c.id))) { // above and below the others
    const common = plan.areas.find((a) => a.id === areaOf(spot.id))!
    const n = Number(spot.id.split('-').pop()) - commons.find((c) => c.id === common.id)!.spots.length - 1
    plan.spots.push({ ...spot, x: common.x + (Math.floor(n / 2) % 3 - 1) * 5.5, z: n % 2 ? -common.d / 2 - spot.r - 0.6 : common.d / 2 + spot.r + 4 })
  }

  offices.forEach(({ across, desks, spots, ...area }, i) => {
    const place = places[i]
    const back = Math.sign(place.z)
    if (area.kind === 'shared' && !shared.includes(area.id)) { // a meadow until somebody opens it
      plan.hangouts.push(...resting(place.x, place.z, area.color, i), ...[-1, 1].flatMap((s) => [
        { kind: 'meadow', x: place.x + s * 5, z: place.z - s * 2.4, turn: s, size: 1.2, color: area.color }, { kind: 'meadow', x: place.x + s * 3.4, z: place.z + s * 3.4, turn: s * 2, size: 1, color: '#e39a86' },
      ]))
      return
    }
    const west = place.x - area.w / 2
    const top = place.z - area.d / 2
    const terrace = place.z + back * (area.d / 2 + 3.5)
    plan.hangouts.push(...lounge(west + 3.2, terrace, area.color, i), ...hobby(west + area.w - 3.6, terrace, area.color, i))
    for (let n = 0; n < desks; n++) {
      plan.desks.push({ id: `${area.id}/desk-${n + 1}`, x: west + 0.5 + DESK_W * ((n % across) + 0.5), z: top + 3 + Math.floor(n / across) * ROW_D })
    }
    for (let n = desks; n < across * Math.ceil(desks / across); n++) { // where there is no desk
      plan.hangouts.push(...corner(west + 0.5 + DESK_W * ((n % across) + 0.5), top + 2.4 + Math.floor(n / across) * ROW_D, area.color, n + i))
    }
    // Added spots get columns of their own, and the office grows into the space on both sides.
    const stacks: Sized[][] = spots.length ? [spots] : []
    let stack: Sized[] | undefined
    for (const spot of added(area.id)) {
      if (!stack || [...stack, spot].reduce((sum, s) => sum + s.r * 2 + SPOT_GAP, 1.2) > area.d) stacks.push(stack = [])
      stack.push(spot)
    }
    let [far, east] = [west, west + 0.5 + across * DESK_W]
    stacks.forEach((spots, i) => {
      const w = Math.max(...spots.map((s) => s.r)) * 2 + SPOT_GAP
      const aside = i > 0 && i % 2 === 0
      if (aside) far -= w
      let z = top + 0.8
      for (const spot of spots) {
        plan.spots.push({ ...spot, x: (aside ? far : east) + w / 2, z: z + spot.r })
        z += spot.r * 2 + SPOT_GAP
      }
      if (!aside) east += w
    })
    const right = Math.max(west + area.w, east + 0.5)
    plan.areas.push({ ...area, w: right - far, x: (far + right) / 2, z: place.z, anchor: { x: west, z: top } })
  })
  // Things outside make way for the meeting spots people add, and for an office that grows.
  const onSpot = (p: Prop) => solidOf([p]).some((o) => plan.spots.some((s) => Math.hypot(s.x - o.x, s.z - o.z) < s.r + o.r))
  const atOffice = (p: Prop) => plan.areas.some((a) => (a.kind === 'team' || a.kind === 'shared')
    && Math.abs(p.x - a.x) < a.w / 2 + 1 && Math.abs(p.z - a.z + Math.sign(a.z) * FRONT / 2) < (a.d + FRONT) / 2 + 1)
  if (extra.length) {
    plan.scenery = { ...scenery, props: scenery.props.filter((p) => p.kind === 'landmark' || (!onSpot(p) && !atOffice(p))) }
    plan.hangouts = plan.hangouts.filter((p) => !onSpot(p))
  }
  const all = [...plan.scenery.props, ...plan.hangouts]
  plan.solid = [...scenery.ponds, ...solidOf(all)]
  plan.seats = seatsOf(all)
  return plan
}

/** A line along the middle that is not quite straight. */
function wind(from: number, to: number): Offset[] {
  const steps = Math.max(2, Math.round((to - from) / 9))
  return Array.from({ length: steps + 1 }, (_, i) => ({ x: from + ((to - from) * i) / steps, z: i % steps ? 0.45 * (i % 2 ? 1 : -1) : 0 }))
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
export function standing(plan: Plan, person: Pick<Person, 'at' | 'spot' | 'desk' | 'seat'> & { area?: string }): Point {
  if (person.at) return { ...fromOffset(plan, person.area ?? 'hall', person.at), facing: 0 }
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
export function isFree({ areas: [ground], desks, spots, scenery, solid }: Plan, { x, z }: Offset): boolean {
  return Math.abs(x - ground.x) < ground.w / 2 - BODY && Math.abs(z - ground.z) < ground.d / 2 - BODY
    && !desks.some((d) => Math.abs(x - d.x) < 1 + BODY && Math.abs(z - d.z) < 0.4 + BODY)
    && !spots.some((s) => Math.hypot(x - s.x, z - s.z) < 0.42 + BODY)
    && (!solid.some((s) => (x - s.x) ** 2 + (z - s.z) ** 2 < (s.r + BODY) ** 2) || scenery.decks.some((d) => Math.abs(x - d.x) < d.w / 2 && Math.abs(z - d.z) < d.d / 2))
}

/** Where to sit down, on a sofa or a bench, for who stands this close to it. */
export function seatNear(plan: Plan, { x, z }: Offset, near: number): Seat | undefined {
  let best: Seat | undefined
  for (const seat of plan.seats) {
    const far = Math.hypot(x - seat.x, z - seat.z)
    if (far < near) [best, near] = [seat, far]
  }
  return best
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
    const open = grid.free.map((_, c) => Number(isFree(plan, middleOf(grid!, c))))
    // Only what can be reached from the entrance: not the gap between a sofa and its table.
    const queue = [cellAt(grid, standing(plan, { at: null, spot: '', desk: '', seat: 0 }))]
    for (const c of queue) {
      if (grid.free[c] || !open[c]) continue
      grid.free[c] = 1
      const column = c % columns
      if (column) queue.push(c - 1)
      if (column < columns - 1) queue.push(c + 1)
      if (c >= columns) queue.push(c - columns)
      if (c < grid.free.length - columns) queue.push(c + columns)
    }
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

/** Where to begin or end: this place, or the closest free one for who sits on a sofa. */
function openCell(grid: Grid, p: Offset) {
  const cell = cellAt(grid, p)
  if (grid.free[cell]) return cell
  let [best, near] = [cell, Infinity]
  for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
    const c = cellAt(grid, { x: p.x + dx * STEP, z: p.z + dz * STEP })
    const { x, z } = middleOf(grid, c)
    const far = Math.hypot(x - p.x, z - p.z)
    if (grid.free[c] && far < near) [best, near] = [c, far]
  }
  return best
}

/** This place, or the closest one where somebody can stand and get to; nothing if there is none around. */
export function openNear(plan: Plan, p: Offset): Offset | undefined {
  const grid = gridOf(plan)
  const cell = openCell(grid, p)
  if (!grid.free[cell]) return undefined
  return cell === cellAt(grid, p) && isFree(plan, p) ? { x: p.x, z: p.z } : middleOf(grid, cell)
}

/** The way to walk, around the furniture. */
export function route(plan: Plan, from: Offset, to: Offset): Offset[] {
  const grid = gridOf(plan)
  if (isStraight(grid, from, to)) return [to]
  const { free, columns, rows } = grid
  // Looks in circles from the goal until it finds where we are; then each step knows the next.
  const next = new Int32Array(free.length).fill(-1)
  const [start, goal] = [openCell(grid, from), openCell(grid, to)]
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
  const way: Offset[] = start === cellAt(grid, from) ? [] : [middleOf(grid, start)]
  for (let c = start; c !== goal; c = next[c]) way.push(middleOf(grid, next[c]))
  if (goal === cellAt(grid, to)) way[way.length - 1] = to
  else way.push(to)
  // Cuts the corners that do not matter.
  const short: Offset[] = []
  let here = from
  for (let i = 0; i < way.length; i++) {
    for (let j = way.length - 1; j > i; j--) if (isStraight(grid, here, way[j])) { i = j; break }
    short.push(here = way[i])
  }
  return short
}
