import { couch, couchNeeds, fill, type Path, type Prop, type Rect, type Round, type Seat, seatsOf, solidOf, toPath, toRect } from './scenery'
import { areaOf, type BoardConfig, type Config, type ExtraSpot, type Offset, type Person } from './types'

export type Point = { x: number; z: number; facing: number }
/** `label` is where its name begins, and who is inside below that; both are at most `most` wide. `emblem` is where its logo is, in the middle of the desks. */
export type Area = { id: string; name: string; color: string; kind: 'hall' | 'common' | 'team' | 'shared'; x: number; z: number; w: number; d: number; anchor: Offset; label: Offset & { most: number }; emblem?: Offset & { size: number } }
export type Desk = { id: string; x: number; z: number }
/**
 * A couch in an office, an open meeting room in the courtyard, or stools or a round of sofas in a common area. `turn` is
 * where a couch or a room looks; people sit at `seats`. `r` is how far it reaches, but a couch or a room is where its `rug` is.
 */
export type Spot = { id: string; name: string; x: number; z: number; r: number; size: number; look: 'couch' | 'room' | 'stools' | 'sofas'; turn: number; seats: Seat[]; rug?: Rect; color?: string }
/** The courtyard, around 0, 0: `w` and `d` to its edge, the low walls of its meeting rooms, and the small gardens in it. */
export type Court = { w: number; d: number; walls: Rect[]; beds: Rect[] }
/** `props` is everything that stands around, `solid` what nobody walks through, and `paths` what stays free, in the courtyard too. */
export type Plan = { boards: (BoardConfig & Offset)[]; areas: Area[]; desks: Desk[]; spots: Spot[]; props: Prop[]; solid: Round[]; seats: Seat[]; paths: Path[]; court: Court }

const TEAM_COLORS = ['#5b9bd0', '#7f9648', '#b5483a', '#8a6bb0', '#3f9a93', '#c9783a', '#4d6fb8', '#c06a92', '#5c9a5f', '#9a7b4f', '#5a8fa8', '#d1903f']
const SHARED_COLOR = '#e0a93b'
const COMMON_COLORS = ['#d9806c', '#6fae9b', '#a08ab8']
const DESK_W = 3.8
const ROW_D = 4.8
const EMBLEM = 3.8 // the logo on the floor of an office, at most
const SPOT_GAP = 0.8 // between meeting spots in an office
const COUCH_W = 6.6 // the lounge at the right of an office
const COUCH_AT = 3.1 // from the right edge to the middle of that
const RUG = 5.2 // how wide its rug is
const GAP = 2.4 // between offices
const NAME = 3.4 // before an area: its name, and who is inside
const EDGE = 3 // of green around everything
const LANE = 3 // how wide the paths are, and the smaller ones to each area:
const LANE_IN = 2.4
const AVENUE = 2.6 // half of what the ways through the courtyard take
const INNER = 9 // from the fountain to the meeting places, at least
const WALK = 3 // between those and the garden in the middle
const GALLERY = 4 // the way around the courtyard
const BED = 2.8 // a small garden with one tree
const ROW_CELL = 8.6 // for each added meeting spot that is not in the courtyard
const SHAPE = 1.4 // how much wider than deep the map likes to be

export const teamColor = (config: Config, team: string) => {
  const index = (config.teams ?? []).findIndex((t) => t.id === team)
  return index < 0 ? '#8c8371' : TEAM_COLORS[index % TEAM_COLORS.length]
}

type Sized = Omit<Spot, 'x' | 'z' | 'seats' | 'rug'>
// A meeting room: two rows of seats that look at each other over the tables, a wall behind, and open at the front.
const ROOM = 6.4 // at least
const ROW_AT = 2.1 // from the middle to a row
const roomRows = (size: number) => Math.ceil(size / 2)
const roomNeeds = (size: number) => Math.max(ROOM, roomRows(size) + 2.6)
const seatRadius = (size: number) => Math.max(1.05, (size * 1.4) / (Math.PI * 2))
const groupsOf = (size: number) => Math.max(2, Math.round(size / 3)) // of sofas, with a way in between
const sofaRadius = (size: number) => (size + groupsOf(size) * 1.3) / (Math.PI * 2) + 0.5
const spotOf = (id: string, name: string, size: number, look: Spot['look']): Sized => ({ id, name, size, look, turn: 0, r: look === 'sofas' ? sofaRadius(size) + 0.95 : look === 'room' ? Math.hypot(ROW_AT, (roomRows(size) - 1) / 2 + 0.3) + 0.35 : seatRadius(size) + 0.8 })
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0)

/** Above each other in columns, as many as fit in this depth. */
function stacked(spots: Sized[], d: number) {
  const stacks: Sized[][] = []
  for (const spot of spots) {
    const last = stacks.at(-1)
    if (last && sum([...last, spot].map((s) => s.r * 2 + SPOT_GAP)) + 0.8 <= d) last.push(spot)
    else stacks.push([spot])
  }
  return stacks.map((spots) => ({ spots, w: Math.max(...spots.map((s) => s.r)) * 2 + SPOT_GAP }))
}

/**
 * Lays out the map: a courtyard with a fountain and meeting places around it, the areas close around that, and paths
 * between them. Everybody works it out alone, so it depends on nothing but what the server says. The config decides where
 * everything is. A shared office that opens and a meeting spot that people add have their places from the start, so nothing
 * else moves then; but nobody sees those places before, and the map only grows at its edge.
 */
export function layOut(config: Config, shared: string[], extra: ExtraSpot[]): Plan {
  const { sharedOffices } = config
  const spotsOf = (area: string, sizes: number[] | null, look: (size: number) => Spot['look']) => (sizes ?? []).map((size, i) => spotOf(`${area}/spot-${i + 1}`, '', size, look(size)))
  const commons = (config.commonAreas ?? []).map((c, i) => {
    const spots = spotsOf(c.id, c.spots, (size) => (size > 6 ? 'sofas' : 'stools'))
    return {
      kind: 'common' as const, id: c.id, name: c.name, color: COMMON_COLORS[i % COMMON_COLORS.length], spots, center: c.center ?? 0,
      w: Math.max(12, sum(spots.map((s) => s.r * 2 + 1.6)) + 1.6), d: Math.max(9, ...spots.map((s) => s.r * 2 + 3.4)),
    }
  })
  const offices = [
    ...(config.teams ?? []).map((t) => ({ kind: 'team' as const, id: t.id, name: t.name, color: teamColor(config, t.id), desks: t.desks, sizes: t.spots, center: t.center ?? 0 })),
    ...Array.from({ length: sharedOffices.max }, (_, i) => ({ kind: 'shared' as const, id: `shared-${i + 1}`, name: `Shared ${i + 1}`, color: SHARED_COLOR, desks: sharedOffices.desks, sizes: sharedOffices.spots, center: 0 })),
  ].map(({ sizes, ...o }) => {
    const across = Math.ceil(Math.sqrt(o.desks))
    const [first, ...spots] = spotsOf(o.id, sizes, () => 'stools') // the first is the couch
    const rows = Math.ceil(o.desks / across)
    const d = Math.max(ROW_D * rows + 1 + (o.kind !== 'team' ? 0 : rows > 1 ? 1.6 : 3.4), first ? couchNeeds(first.size) : 0, ...spots.map((s) => s.r * 2 + 1.6))
    const sofa = first && { ...first, look: 'couch' as const, turn: -half, r: Math.max(...couch(first.size, d).seats.map((p) => Math.hypot(p.x, p.z))) + 0.35 }
    const stacks = stacked(spots, d)
    return { ...o, across, sofa, stacks, d, w: Math.max(9, across * DESK_W + (sofa ? COUCH_W : 0) + sum(stacks.map((s) => s.w)) + 0.8) }
  })
  const areas = [...commons, ...offices]
  const fixed = spotsOf('hall', config.hallwaySpots, () => 'room')
  const needs = fixed.map((s) => roomNeeds(s.size))
  const { slots, centred } = arrange(areas, needs)
  const everything = placed(slots, centred, areas, areas.map(() => true), needs)
  const { court: { cells, ...court }, places, lanes, bounds } = placed(slots, centred, areas, areas.map((a) => a.kind !== 'shared' || shared.includes(a.id)), needs)

  // What people add gets the places in the courtyard where nobody meets, then a row of them behind everything.
  const spare = cells.slice(fixed.length)
  const added = extra.map((s, i) => {
    const spot = spotOf(s.id, s.name, s.size, 'room')
    const place = s.place ?? i
    if (place < spare.length && roomNeeds(spot.size) <= spare[place].size) return { spot, cell: spare[place] }
    const n = place < spare.length ? Math.max(0, config.extraSpots - spare.length) + place : place - spare.length
    return { spot, cell: { x: (n % 2 ? 1 : -1) * (AVENUE + (Math.floor(n / 2) + 0.5) * ROW_CELL), z: everything.bounds.bottom + 1 + LANE + ROW_CELL / 2, turn: Math.PI, size: ROW_CELL } }
  })
  const more = added.map((o) => o.cell).filter((cell) => !cells.includes(cell))
  if (more.length) {
    const z = everything.bounds.bottom + 0.8 + LANE / 2
    const { way } = everything
    const [left, right] = [Math.min(way.x, ...more.map((c) => c.x)), Math.max(way.x, ...more.map((c) => c.x))]
    lanes.push({ points: [way, { x: way.x, z }], w: LANE }, { points: [{ x: left, z }, { x: right, z }], w: LANE })
    if (way.x) lanes.push({ points: [{ x: Math.max(1 - court.w, Math.min(court.w - 1, way.x)), z: way.z }, way], w: LANE })
    bounds.left = Math.min(bounds.left, left - ROW_CELL / 2)
    bounds.right = Math.max(bounds.right, right + ROW_CELL / 2)
    bounds.bottom = z + LANE / 2 + ROW_CELL
  }

  const ground = { x: (bounds.left + bounds.right) / 2, z: (bounds.top + bounds.bottom) / 2, w: bounds.right - bounds.left + EDGE * 2, d: bounds.bottom - bounds.top + EDGE * 2 }
  const plan: Plan = {
    boards: [], areas: [{ id: 'hall', name: 'Courtyard', color: '#cbbfa6', kind: 'hall', ...ground, anchor: { x: -13.7, z: 0 }, label: { x: 0, z: court.d - GALLERY / 2, most: 9 } }],
    desks: [], spots: [], props: [], solid: [], seats: [], court: { ...court, walls: [] }, paths: [...court.paths, ...lanes],
  }
  const thing = (kind: string, x: number, z: number, turn = 0, color?: string, size = 1): Prop => ({ kind, x, z, turn, size, color })
  const addSpot = (spot: Sized, x: number, z: number, color: string, rug?: Rect) => {
    const { props, seats } = furnitureOf({ ...spot, x, z, rug }, color)
    plan.props.push(...props)
    plan.spots.push({ ...spot, x, z, seats, ...(rug && { rug }) })
  }

  // The courtyard. A place without a meeting room stays open.
  plan.props.push(thing('fountain', 0, 0), ...court.props)
  const meeting = [...cells.map((cell, i) => ({ cell, spot: fixed[i] ?? added.find((o) => o.cell === cell)?.spot })), ...added.filter((o) => more.includes(o.cell))]
  meeting.forEach(({ cell: { x, z, turn, size }, spot }, i) => {
    if (!spot) return
    const wide = size - 0.6
    const [sin, cos] = [Math.round(Math.sin(turn)), Math.round(Math.cos(turn))]
    addSpot({ ...spot, turn, color: ROOMS[i % ROOMS.length] }, x, z, ROOMS[i % ROOMS.length], { x, z, w: wide, d: wide })
    // Behind it and at the sides, but not to the front: people see that it is open, and walk by there.
    const wall = (dx: number, dz: number, w: number, d: number) => plan.court.walls.push({ x: x + dx * cos + dz * sin, z: z + dz * cos - dx * sin, w: cos ? w : d, d: cos ? d : w })
    const long = wide - 1.9
    wall(0, 0.1 - wide / 2, wide, 0.2)
    for (const way of [-1, 1]) wall(way * (wide / 2 - 0.1), (long - wide) / 2, 0.2, long)
  })

  const at = new Map(areas.map((a, i) => [a.id, places[i]]))
  for (const { spots, center: _, ...area } of commons) {
    const { x, z, label } = at.get(area.id)!
    let inside = x - area.w / 2 + 1.6
    const free = area.w - sum(spots.map((s) => s.r * 2 + 1.6)) - 1.6
    inside += free / 2
    for (const spot of spots) {
      addSpot(spot, inside + spot.r, z, area.color)
      inside += spot.r * 2 + 1.6
    }
    plan.areas.push({ ...area, x, z, label, anchor: { x: x - area.w / 2, z: z - area.d / 2 } })
  }
  offices.forEach(({ across, desks, sofa, stacks, center: _, ...area }, i) => {
    if (area.kind === 'shared' && !shared.includes(area.id)) return
    const place = at.get(area.id)!
    const { x, z, label } = place
    const [west, top] = [x - area.w / 2, z - area.d / 2]
    // Desks at the left, more spots if there are, and the lounge at the right, from the back to the front.
    const first = west + 0.4
    if (sofa) {
      const right = west + area.w
      addSpot(sofa, right - COUCH_AT, z, area.color, { x: right - 0.55 - RUG / 2, z, w: RUG, d: area.d - 1.1 })
    }
    // Half of the rows are behind the logo and half before it. A single row looks at it.
    const rows = Math.ceil(desks / across)
    const behind = Math.max(1, Math.floor(rows / 2))
    const aisle = area.kind === 'team' ? area.d - ROW_D * rows - 1 : 0
    const rowAt = (row: number) => top + 2.7 + row * ROW_D + (row >= behind ? aisle : 0)
    if (aisle) {
      const [from, to] = [rowAt(behind - 1) + 0.55, rows > behind ? rowAt(behind) - 1.6 : top + area.d - 0.5]
      Object.assign(area, { emblem: { x: first + (across * DESK_W) / 2, z: (from + to) / 2, size: Math.min(EMBLEM, to - from - 0.3) } })
    }
    for (let n = 0; n < across * rows; n++) {
      const [dx, dz] = [first + DESK_W * ((n % across) + 0.5), rowAt(Math.floor(n / across))]
      if (n < desks) plan.desks.push({ id: `${area.id}/desk-${n + 1}`, x: dx, z: dz })
      else if ((n + i) % 2) plan.props.push(thing('shelf', dx, dz - 0.6, 0, area.color))
      else plan.props.push(thing('plant', dx - 0.6, dz - 0.6, 0, area.color, 1.3), thing('plant', dx + 0.4, dz - 0.3, 1, area.color))
    }
    let next = first + across * DESK_W
    for (const { spots, w } of stacks) {
      let down = top + (area.d - sum(spots.map((s) => s.r * 2 + SPOT_GAP)) + SPOT_GAP) / 2
      for (const spot of spots) {
        addSpot(spot, next + w / 2, down + spot.r, area.color)
        down += spot.r * 2 + SPOT_GAP
      }
      next += w
    }
    plan.areas.push({ ...area, x, z, label, anchor: { x: west, z: top } })
  })

  // What grows is the same with and without what may come. It makes way for that, and only that.
  const around = (x: number, z: number, { w, d }: Box, label: Area['label']): Rect[] => [{ x, z, w: w + 0.6, d: d + 0.6 }, { x: label.x + label.most / 2, z: label.z + 0.7, w: label.most, d: NAME }]
  const most = everything.bounds
  const whole = { x: (most.left + most.right) / 2, z: (most.top + most.bottom) / 2, w: most.right - most.left + EDGE * 2, d: most.bottom - most.top + EDGE * 2 }
  const always = placed(slots, centred, areas, areas.map((a) => a.kind !== 'shared'), needs)
  const busy = [{ x: 0, z: 0, w: court.w * 2, d: court.d * 2 }, ...areas.flatMap((a, i) => (a.kind === 'shared' ? [] : around(places[i].x, places[i].z, a, places[i].label)))]
  const now = [...areas.flatMap((a, i) => (a.kind === 'shared' && shared.includes(a.id) ? around(places[i].x, places[i].z, a, places[i].label) : [])), ...more.map((c) => ({ x: c.x, z: c.z, w: c.size - 0.3, d: c.size - 0.3 }))]
  plan.props.push(...fill(whole, busy, always.lanes).filter(({ x, z }) => Math.abs(x - ground.x) < ground.w / 2 - 0.9 && Math.abs(z - ground.z) < ground.d / 2 - 0.9
    && now.every((b) => toRect(b, x, z) > 0.8) && lanes.every((lane) => toPath(lane, x, z) > 0.7)))
  // A board stands in one of the small gardens, instead of its tree.
  for (const board of config.boards ?? []) {
    // The last one is in the corner of the square if there is a garden, and hides no meeting room there.
    const bed = court.beds.filter((b) => board.place === 'square-' + (b.z < 0 ? 'n' : 's') + (b.x < 0 ? 'w' : 'e')).at(-1)
    if (!bed) continue
    const { x, z } = bed
    plan.props = plan.props.filter((p) => p.x !== x || p.z !== z)
    plan.boards.push({ ...board, x, z })
  }
  plan.solid = [...solidOf(plan.props), ...plan.court.walls.flatMap(alongWall), ...plan.boards.map(({ x, z }) => ({ x, z, r: 0.56 }))]
  const taken = plan.spots.flatMap((s) => s.seats)
  plan.seats = seatsOf(plan.props).filter((s) => !taken.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < 0.1))
  return plan
}

const half = Math.PI / 2
/** What people bump into at a wall. */
const alongWall = ({ x, z, w, d }: Rect): Round[] => {
  const long = Math.max(w, d) - 0.2
  const n = Math.ceil(long / 0.6)
  return Array.from({ length: n + 1 }, (_, i) => ({ x: w > d ? x + (i / n - 0.5) * long : x, z: w > d ? z : z + (i / n - 0.5) * long, r: 0.12, top: 0.98 }))
}
const ROOMS = ['#d9604c', '#3f9a93', '#e0a93b', '#5b7fc0', '#c9783a', '#8a6bb0']

type Box = { w: number; d: number }
type Ranked = Box & { kind: string; center: number }
/** Beside the courtyard, above or below the path from there ('x'), or in a row before or behind it ('z'). `ring` counts those rows, `turn` who comes before whom. */
type Slot = { along: 'x' | 'z'; sx: number; sz: number; ring: number; turn: number }

/**
 * Tries many ways to put the areas around the courtyard, and takes the most compact one. Who has a higher `center` gets a
 * place first, and is never further from the fountain than who has a lower one, measured to the closest edge of the area.
 */
function arrange(boxes: Ranked[], needs: number[]): { slots: Slot[]; centred: boolean } {
  const all = boxes.map((_, i) => i)
  const kinds = ['common', 'team', 'shared']
  const first = [...all].sort((a, b) => boxes[b].center - boxes[a].center || kinds.indexOf(boxes[a].kind) - kinds.indexOf(boxes[b].kind) || a - b)
  const inOrder = (places: Place[]) => {
    const far = first.map((i) => toRect({ ...places[i], w: boxes[i].w, d: boxes[i].d }, 0, 0))
    let [least, highest] = [0, 0] // how far those with higher numbers are, and these
    return first.every((i, n) => {
      if (n && boxes[i].center < boxes[first[n - 1]].center) least = highest
      highest = Math.max(highest, far[n])
      return far[n] >= least - 0.01
    })
  }
  let best = { slots: [] as Slot[], centred: false }
  let least = Infinity
  for (let sides = 0; sides <= Math.min(8, boxes.length); sides++) {
    const slots: Slot[] = []
    // The first four are right beside the courtyard, and others behind those.
    const beside = [...first.slice(0, Math.min(4, sides)), ...first.slice(first.length - Math.max(0, sides - 4))]
    beside.forEach((i, n) => { slots[i] = { along: 'x', sx: n % 2 ? 1 : -1, sz: n % 4 < 2 ? -1 : 1, ring: 0, turn: n } })
    const others = first.filter((i) => !slots[i])
    const { bounds, court } = placed(slots, false, boxes, all.map((i) => !!slots[i]), needs)
    const reach = Math.max(court.w, bounds.right, -bounds.left)
    const attempts = [closest(slots, others, boxes, court.d)]
    for (const wider of [1, 1.12, 1.25, 1.4, 1.6, 1.8, 2.1, 2.5]) {
      const tried = [...slots]
      attempts.push(tried)
      let widths = [0, 0, 0, 0]
      let ring = 0
      for (const i of others) {
        const w = boxes[i].w + GAP
        const fits = () => [0, 1, 2, 3].filter((n) => !widths[n] || widths[n] + w + AVENUE < reach * wider + 1.5)
        if (!fits().length) { widths = [0, 0, 0, 0]; ring++ }
        const n = fits().reduce((a, b) => (widths[b] < widths[a] - 0.01 ? b : a))
        widths[n] += w
        tried[i] = { along: 'z', sx: n % 2 ? 1 : -1, sz: n < 2 ? -1 : 1, ring, turn: widths[n] }
      }
    }
    for (const tried of attempts) for (const centred of [true, false]) {
      const { bounds: b, places } = placed(tried, centred, boxes, all.map(() => true), needs)
      const [w, d] = [b.right - b.left + EDGE * 2, b.bottom - b.top + EDGE * 2]
      const cost = w * d * (1 + 0.45 * Math.abs(Math.log(w / d / SHAPE))) * (centred ? 1 : 1.03)
      if (cost < least - 0.01 && inOrder(places)) [best, least] = [{ slots: tried, centred }, cost]
    }
  }
  return best
}

/** Puts each of these, in their order, in the place before or behind the courtyard that is closest to the middle now. */
function closest(slots: Slot[], these: number[], boxes: Box[], edge: number) {
  const done = [...slots]
  const rows = [-1, 1].map((sz) => ({ sz, rings: [{ front: edge + NAME, deep: 0, widths: [0, 0] }] }))
  for (const i of these) {
    const { w, d } = boxes[i]
    let best = { far: Infinity, take: () => {} }
    for (const { sz, rings } of rows) {
      const last = rings[rings.length - 1]
      const next = { front: last.front + last.deep + 0.8 + LANE + NAME, deep: 0, widths: [0, 0] }
      for (const [ring, row] of [...rings, ...(last.deep ? [next] : [])].entries()) for (const half of [0, 1]) {
        if (ring < rings.length - 1 && d > row.deep) continue // the row behind it is there already
        const far = Math.hypot(AVENUE + 0.4 + row.widths[half], row.front)
        if (far < best.far - 0.01) best = { far, take: () => {
          if (ring === rings.length) rings.push(row)
          row.widths[half] += w + GAP
          row.deep = Math.max(row.deep, d)
          done[i] = { along: 'z', sx: half ? 1 : -1, sz, ring, turn: row.widths[half] }
        } }
      }
    }
    best.take()
  }
  return done
}

type Place = { x: number; z: number; label: Area['label'] }

/** Where everything is, with these areas in these slots. Paths, and how far the map goes, are only for what is there. */
function placed(slots: Slot[], centred: boolean, boxes: (Box & { kind?: string })[], isThere: boolean[], needs: number[]) {
  const all = boxes.map((_, i) => i).filter((i) => slots[i]).sort((a, b) => slots[a].turn - slots[b].turn)
  const places: Place[] = []
  const lanes: Path[] = []
  const line = (x1: number, z1: number, x2: number, z2: number, w = LANE) => lanes.push({ points: [{ x: x1, z: z1 }, { x: x2, z: z2 }], w })
  // Beside the courtyard, which is as deep as they are.
  const beside = [-1, 1].map((sx) => all.filter((i) => slots[i].along === 'x' && slots[i].sx === sx))
  /** In the middle of its side; but no path leads to the back of a couch. */
  const alone = (these: number[]) => these.length === 1 && (slots[these[0]].sx > 0 || boxes[these[0]].kind === 'common')
  const deep = Math.max(0, ...beside.flatMap((these) => these.map((i) => (alone(these) ? boxes[i].d / 2 + NAME : LANE / 2 + NAME + boxes[i].d))))
  const court = courtOf(needs, deep ? deep + 0.6 + LANE / 2 : 0)
  let way = { x: 0, z: court.d - 0.3 } // where a path can go on behind everything
  const bounds = { left: -court.w, right: court.w, top: -court.d, bottom: court.d }
  const put = (i: number, x: number, z: number, label: Area['label']) => {
    const { w, d } = boxes[i]
    places[i] = { x, z, label }
    if (!isThere[i]) return
    bounds.left = Math.min(bounds.left, x - w / 2); bounds.right = Math.max(bounds.right, x + w / 2)
    bounds.top = Math.min(bounds.top, z - d / 2); bounds.bottom = Math.max(bounds.bottom, z + d / 2)
  }
  /** Areas beside each other along a path at this z, from x outwards, all moved by `shift`. Says where their paths begin. */
  const row = (these: number[], sx: number, sz: number, from: number, lane: number, front: number, shift = 0) => {
    const doors: number[] = []
    for (const i of these) {
      const { w, d } = boxes[i]
      const x = shift + sx * (from + w / 2)
      const door = x - w / 2 + 1.7 // where the desks are
      put(i, x, sz * front + (sz * d) / 2, { x: x - w / 2 + 3.6, z: sz < 0 ? sz * front + 0.95 : sz * front - 2.45, most: w - 3.6 })
      if (isThere[i]) {
        line(door, sz * (front - 0.8), door, lane, LANE_IN)
        doors.push(door)
      }
      from += w + GAP
    }
    return doors
  }
  beside.forEach((these, n) => {
    const sx = n ? 1 : -1
    if (alone(these)) {
      const [{ w, d }] = these.map((i) => boxes[i])
      const x = sx * (court.w + GAP + w / 2)
      put(these[0], x, 0, { x: x - w / 2, z: -d / 2 - 2.45, most: w })
      if (isThere[these[0]]) line(sx * (court.w - 0.3), 0, sx * (court.w + GAP - 1.1), 0)
      return
    }
    const doors = [-1, 1].flatMap((sz) => row(these.filter((i) => slots[i].sz === sz), sx, sz, court.w + 0.6, 0, LANE / 2 + NAME))
    if (doors.length) line(sx * (court.w - 0.3), 0, sx * Math.max(...doors.map(Math.abs)), 0)
  })
  for (const sz of [-1, 1]) {
    let back = 0
    for (let ring = 0; ; ring++) {
      const these = all.filter((i) => slots[i].along === 'z' && slots[i].sz === sz && slots[i].ring >= ring)
      if (!these.length) break
      const inRing = these.filter((i) => slots[i].ring === ring)
      if (!inRing.length) continue
      const lane = back ? back + 0.8 + LANE / 2 : court.d - GALLERY / 2
      const front = back ? lane + LANE / 2 + NAME : court.d + NAME
      const halves = [-1, 1].map((sx) => inRing.filter((i) => slots[i].sx === sx))
      // If `centred`, the last row is in the middle as a whole. The others leave room for the path to the next one.
      const [left, right] = halves.map((h) => sum(h.map((i) => boxes[i].w + GAP)))
      const last = these.length === inRing.length
      const shift = !last || !centred ? 0 : !right ? (left - GAP) / 2 + AVENUE + 0.4 : !left ? (GAP - right) / 2 - AVENUE - 0.4 : (left - right) / 2
      const doors = halves.flatMap((h, n) => row(h, n ? 1 : -1, sz, AVENUE + 0.4, sz * lane, front, shift))
      const [from, to] = [Math.min(0, ...doors), Math.max(0, ...doors)]
      if (back && doors.length) {
        line(0, sz * (court.d - 0.3), 0, sz * lane)
        line(from, sz * lane, to, sz * lane)
      } else if (!back) {
        if (from < 1 - court.w) line(0.3 - court.w, sz * lane, from, sz * lane)
        if (to > court.w - 1) line(court.w - 0.3, sz * lane, to, sz * lane)
      }
      back = front + Math.max(...inRing.map((i) => boxes[i].d))
      if (sz > 0 && last) way = { x: shift, z: lane }
    }
  }
  return { places, lanes, court, bounds, way }
}

type Cell = { x: number; z: number; turn: number; size: number }
/** The courtyard: an open square with a fountain, four small gardens around that, then the meeting rooms, and a way around everything. */
function courtOf(needs: number[], deep: number) {
  const each = Math.ceil(needs.length / 4) // in every quarter
  const [h, v] = [Math.ceil(each / 2), Math.floor(each / 2)]
  const size = each ? Math.max(...needs) : 0
  const [sideW, sideD] = [v ? size : 0, size]
  // It is a square: whatever makes one side longer makes the other one longer too.
  const edge = Math.max(INNER + sideD, AVENUE + h * size + sideW, AVENUE + v * size + sideD, deep - GALLERY / 2)
  const [x, z] = [edge - sideW, edge - sideD]
  const [w, d] = [edge + GALLERY, edge + GALLERY]
  const cells: Cell[] = []
  for (let i = 0; i < h; i++) {
    const quarters = [[-1, -1], [1, 1], [1, -1], [-1, 1]]
    for (const [sx, sz] of quarters) cells.push({ x: sx * (AVENUE + ((i + 0.5) * (x - AVENUE)) / h), z: sz * (z + size / 2), turn: sz < 0 ? 0 : Math.PI, size })
    if (i < v) for (const [sx, sz] of quarters) cells.push({ x: sx * (x + size / 2), z: sz * (AVENUE + ((i + 0.5) * (z - AVENUE)) / v), turn: sx < 0 ? half : -half, size })
  }
  const four = [[-1, -1], [1, -1], [-1, 1], [1, 1]]
  const inner = { x: x - (each ? WALK : 0.4), z: z - (each ? WALK : 0.4) }
  const corners = v ? four.map(([sx, sz]) => ({ x: sx * (x + size / 2), z: sz * (z + size / 2) })) : []
  const walks: Rect[] = [
    { x: 0, z: 0, w: w * 2, d: AVENUE * 2 - 1.2 }, { x: 0, z: 0, w: AVENUE * 2 - 1.2, d: d * 2 },
    ...[-1, 1].flatMap((s) => [{ x: 0, z: s * (d - GALLERY / 2), w: w * 2 - 0.4, d: GALLERY - 0.4 }, { x: s * (w - GALLERY / 2), z: 0, w: GALLERY - 0.4, d: d * 2 - 0.4 }]),
    ...(each ? [-1, 1].flatMap((s) => [{ x: 0, z: s * (z - WALK / 2), w: x * 2 - 0.4, d: WALK - 0.4 }, { x: s * (x - WALK / 2), z: 0, w: WALK - 0.4, d: z * 2 - 0.4 }]) : []),
  ]
  // The ways go around the fountain.
  const ring = Array.from({ length: 33 }, (_, i) => ({ x: Math.sin((i / 16) * Math.PI) * 4.4, z: Math.cos((i / 16) * Math.PI) * 4.4 }))
  const paths: Path[] = [{ points: ring, w: 2.4 }, ...walks.flatMap((r, i): Path[] => {
    const wide = r.w > r.d
    const long = (wide ? r.w : r.d) / 2 - Math.min(r.w, r.d) / 2 // paths have round ends
    const at = (n: number) => (wide ? { x: n, z: r.z } : { x: r.x, z: n })
    return (i < 2 ? [[-long, -5.2], [5.2, long]] : [[-long, long]]).map(([a, b]) => ({ points: [at(a), at(b)], w: Math.min(r.w, r.d) }))
  })]
  // Few trees, so that everybody sees the whole square.
  const beds = [...four.map(([sx, sz]) => ({ x: sx * (inner.x - BED / 2), z: sz * (inner.z - BED / 2) })), ...corners].map((at): Rect => ({ ...at, w: BED, d: BED }))
  const props = beds.map(({ x, z }): Prop => ({ kind: 'tree', x, z, turn: x + z, size: 1.05, color: '#7f9f4a' }))
  return { w, d, cells, paths, props, beds }
}

/** What stands at a meeting spot, and where people sit on that. */
function furnitureOf(spot: Omit<Spot, 'seats'>, color: string): { props: Prop[]; seats: Seat[] } {
  const { x, z, size, look, turn } = spot
  if (look === 'couch') {
    const { pieces, seats } = couch(size, spot.rug!.d + 1.1)
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)]
    const put = (dx: number, dz: number) => ({ x: x + dx * cos + dz * sin, z: z + dz * cos - dx * sin })
    return {
      props: pieces.map((p) => ({ ...p, ...put(p.x, p.z), turn: p.turn + turn, color })),
      seats: seats.map((s) => ({ ...put(s.x, s.z), facing: s.facing + turn })),
    }
  }
  if (look === 'room') {
    const rows = roomRows(size)
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)]
    const put = (kind: string, dx: number, dz: number, way: number): Prop => ({ kind, x: x + dx * cos + dz * sin, z: z + dz * cos - dx * sin, turn: turn + way * half, size: 1, color })
    const from = -0.3 - (rows - 1) / 2 // more room at the front, to come in
    const seats: Seat[] = []
    const tables = Math.max(1, Math.round(rows / 2))
    const props = Array.from({ length: tables }, (_, i) => put('couch-table', 0, -0.3 + ((i + 0.5) / tables - 0.5) * rows, 1))
    for (const way of [-1, 1]) {
      const n = way < 0 ? rows : size - rows
      for (let i = 0; i < n; i++) {
        props.push(put('couch-seat', way * ROW_AT, from + i, -way))
        const { x, z } = put('', way * (ROW_AT - 0.06), from + i, 0)
        seats.push({ x, z, facing: turn - way * half })
      }
      for (const end of [from - 0.6, from + n - 0.4]) props.push(put('couch-arm', way * ROW_AT, end, -way))
    }
    return { props, seats }
  }
  if (look === 'sofas') {
    const [r, groups] = [sofaRadius(size), groupsOf(size)]
    const around = r - 0.5 // at the front of the seats, where they touch
    const angles: number[] = []
    let along = 0.65
    for (let g = 0; g < groups; g++) {
      for (let n = Math.floor(((g + 1) * size) / groups) - Math.floor((g * size) / groups); n > 0; n--) { angles.push((along + 0.5) / around); along++ }
      along += 1.3
    }
    const seats = angles.map((a) => ({ x: x + Math.sin(a) * (r - 0.03), z: z + Math.cos(a) * (r - 0.03), facing: a + Math.PI }))
    return {
      props: [{ kind: 'round-table', x, z, turn: 0, size: Math.min(1.25, (around - 1) / 1.15), color }, ...angles.map((a) => ({ kind: 'couch-seat', x: x + Math.sin(a) * r, z: z + Math.cos(a) * r, turn: a + Math.PI, size: 1, color }))],
      seats,
    }
  }
  const seats = Array.from({ length: size }, (_, seat) => {
    const angle = (seat / size) * Math.PI * 2 + (size % 2 ? half : 0)
    const r = seatRadius(size)
    return { x: x - Math.cos(angle) * r, z: z - Math.sin(angle) * r, facing: Math.atan2(Math.cos(angle), Math.sin(angle)) }
  })
  return { seats, props: [] }
}

const REACH = 0.85 // from the desk to who works there, sitting or standing

/** Only the working side of the desk attracts a person who stops walking. */
export function besideDesk(plan: Plan, id: string, at: Offset) {
  const desk = plan.desks.find((d) => d.id === id)
  return !!desk && at.z < desk.z && Math.hypot(at.x - desk.x, at.z - desk.z + REACH) <= 1.2
}

/** A seat of a meeting spot. */
export const seatAt = (spot: Spot, seat: number): Point => spot.seats[seat % spot.seats.length]

/** Where someone is: where they walked to, else at their seat, worked out from the plan. */
export function standing(plan: Plan, person: Pick<Person, 'at' | 'spot' | 'desk' | 'seat'> & { area?: string }): Point {
  if (person.at) return { ...fromOffset(plan, person.area ?? 'hall', person.at), facing: 0 }
  const spot = plan.spots.find((s) => s.id === person.spot)
  if (spot) return seatAt(spot, person.seat)
  const desk = plan.desks.find((d) => d.id === person.desk)
  if (desk) return { x: desk.x, z: desk.z - REACH, facing: 0 }
  const { anchor } = plan.areas[0]
  return {
    x: anchor.x + 1.3 + (person.seat % 4) * 1.7,
    z: anchor.z - 0.9 + (Math.floor(person.seat / 4) % 2) * 1.7,
    facing: 0,
  }
}

export function areaName(config: Config, area: string) {
  if (area === 'hall') return 'Courtyard'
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
  const spot = spotAt(plan, { x, z }) // one that people added to an area may be outside of it
  if (spot) return areaOf(spot.id)
  const inside = (a: Area) => Math.abs(x - a.x) < a.w / 2 && Math.abs(z - a.z) < a.d / 2
  return plan.areas.find((a) => a.kind !== 'hall' && inside(a))?.id ?? 'hall'
}

export const spotAt = (plan: Plan, p: Offset) => plan.spots.find((s) => (s.rug ? toRect(s.rug, p.x, p.z) === 0 : Math.hypot(p.x - s.x, p.z - s.z) < s.r))

// What is in the way, by the tiles of the ground that it reaches into.
const TILE = 2
const tileOf = (x: number, z: number) => Math.floor(x / TILE) * 10_000 + Math.floor(z / TILE)
const things = new WeakMap<Plan, Map<number, (Round | Desk)[]>>()

function thingsOf(plan: Plan) {
  let tiles = things.get(plan)
  if (!tiles) {
    things.set(plan, tiles = new Map())
    const stools = plan.spots.filter((s) => s.look === 'stools').map(({ x, z }) => ({ x, z, r: 0.42, top: 0.75 }))
    for (const o of [...plan.desks, ...stools, ...plan.solid]) {
      const reach = ('r' in o ? o.r : 1) + BODY
      for (let i = Math.floor((o.x - reach) / TILE); i <= Math.floor((o.x + reach) / TILE); i++) {
        for (let j = Math.floor((o.z - reach) / TILE); j <= Math.floor((o.z + reach) / TILE); j++) {
          const tile = i * 10_000 + j
          tiles.set(tile, [...(tiles.get(tile) ?? []), o])
        }
      }
    }
  }
  return tiles
}

/** Whether there is room to stand: on the ground, and not in the furniture. */
export function isFree(plan: Plan, { x, z }: Offset, jumping = false): boolean {
  const [ground] = plan.areas
  return Math.abs(x - ground.x) < ground.w / 2 - BODY && Math.abs(z - ground.z) < ground.d / 2 - BODY
    && !(thingsOf(plan).get(tileOf(x, z)) ?? []).some((o) => !(jumping && isLow(o)) && reaches(o, x, z, BODY))
}

const isLow = (o: Round | Desk) => !('r' in o) || !!o.top
const reaches = (o: Round | Desk, x: number, z: number, near: number) =>
  ('r' in o ? (x - o.x) ** 2 + (z - o.z) ** 2 < (o.r + near) ** 2 : Math.abs(x - o.x) < 1 + near && Math.abs(z - o.z) < 0.4 + near)

/** The low things that are under somebody, or this close to them. */
export const lowAt = (plan: Plan, { x, z }: Offset, near = 0.1) => (thingsOf(plan).get(tileOf(x, z)) ?? []).filter((o) => isLow(o) && reaches(o, x, z, near))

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

/** Where to begin or end: this place, or the closest free one for who sits somewhere, before a couch and not behind it. */
function openCell(plan: Plan, grid: Grid, p: Offset) {
  const cell = cellAt(grid, p)
  if (grid.free[cell]) return cell
  const seat = [...plan.spots.flatMap((s) => s.seats), ...plan.seats].find((s) => Math.hypot(s.x - p.x, s.z - p.z) < 0.05)
  let [best, near] = [cell, Infinity]
  for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
    const c = cellAt(grid, { x: p.x + dx * STEP, z: p.z + dz * STEP })
    const { x, z } = middleOf(grid, c)
    const behind = seat && (x - p.x) * Math.sin(seat.facing) + (z - p.z) * Math.cos(seat.facing) < 0
    const far = Math.hypot(x - p.x, z - p.z) + (behind ? 4 : 0)
    if (grid.free[c] && far < near) [best, near] = [c, far]
  }
  return best
}

/** This place, or the closest one where somebody can stand and get to; nothing if there is none around. */
export function openNear(plan: Plan, p: Offset): Offset | undefined {
  const grid = gridOf(plan)
  const cell = openCell(plan, grid, p)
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
  const [start, goal] = [openCell(plan, grid, from), openCell(plan, grid, to)]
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
