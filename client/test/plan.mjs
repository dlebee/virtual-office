// The map for many configs, without a browser: nothing overlaps, the paths are free, everything can be reached, everybody
// works out the same, and what opens or is added moves nothing.
import { registerHooks } from 'node:module'

registerHooks({ resolve: (name, context, next) => {
  const again = context.parentURL?.match(/\?.+$/)?.[0] ?? '' // the same files once more, as if on another computer
  return next(/^\.\.?\//.test(name) && !/\.\w+(\?.*)?$/.test(name) ? `${name}.ts${again}` : name, context)
} })
const { besideDesk, areaAt, isFree, layOut, route, seatAt, standing } = await import('../src/plan.ts')
const { solidOf, toPath, toRect } = await import('../src/scenery.ts')
const other = await import('../src/plan.ts?again')
if (other.layOut === layOut) throw new Error('it is not a second one')

const team = (i, desks, spots = [6]) => ({ id: `t${i}`, name: `Engineering ${i}`, desks, spots })
const teams = (desks) => desks.map((d, i) => team(i, d))
const common = (...sizes) => sizes.map((spots, i) => ({ id: `common-${i + 1}`, name: `Common ${i + 1}`, spots }))
const office = (teams, commonAreas, hallwaySpots = [4, 2, 6, 3, 4], sharedOffices = { max: 0, desks: 0, spots: null }) => ({ company: '', gifs: {}, extraSpots: 6, teams, commonAreas, hallwaySpots, sharedOffices })
const three = { max: 3, desks: 4, spots: [4] }
const centers = (config, numbers) => { [...(config.teams ?? []), ...(config.commonAreas ?? [])].forEach((a, i) => { if (numbers[i]) a.center = numbers[i] }); return config }
const configs = {
  ten: office(teams([6, 6, 4, 4, 4, 4, 4, 4, 4, 6]), common([12])),
  'ten with the last in the middle': centers(office(teams([6, 6, 4, 4, 4, 4, 4, 4, 4, 6]), common([12])), [0, 0, 0, 5, 0, 0, 0, 0, 0, 10]),
  'all in another order': centers(office(teams([4, 1, 20, 6, 9, 2, 12, 3, 16, 5, 7, 10, 4, 6]), common([8], [6], [4], [2, 2]), [2, 2, 4, 4, 8, 2], three), [3, 9, 1, 4, 4, 0, 7, 2, 8, 5, 0, 6, 11, 3, 10, 0, 12, 1]),
  'large ones first': centers(office(teams([1, 2, 3, 5, 8, 11, 14, 17, 20]), common([5], [12, 12], [2])), [0, 0, 0, 0, 1, 2, 3, 4, 5]),
  one: office(teams([1]), common()),
  'one of 20': office(teams([20]), common([8, 4])),
  example: office(teams([4, 6]), common([8, 4], [6, 3]), [2, 4, 2, 4, 2], three),
  three: office(teams([1, 20, 7]), common([12], [2, 3, 4]), [2], three),
  nine: office(teams([6, 6, 6, 6, 6, 6, 6, 6, 6]), common([8, 4], [6, 3])),
  'nine sizes': office(teams([1, 2, 3, 5, 8, 11, 14, 17, 20]), common([5], [12, 12], [2]), [8, 12, 2]),
  fourteen: office(teams([4, 1, 20, 6, 9, 2, 12, 3, 16, 5, 7, 10, 4, 6]), common([8], [6], [4], [2, 2]), [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2], three),
  'no common': office(teams([4, 4, 4, 4, 4]), null, null),
  'no teams': office(null, common([12]), [4], three),
  nothing: office([], [], []),
  // Every size of couch, and offices with more than that.
  couches: office(Array.from({ length: 11 }, (_, i) => team(i, 1 + (i % 7), [i + 2])), common([7], [9], [10], [11]), [5, 6, 7, 8, 9, 10, 11, 12]),
  odd: office([team(0, 6, []), team(1, 2, [2, 4, 3]), team(2, 12, [8, 12])], common([2, 2, 2, 2, 2, 2])),
}

const boards = ['square-nw', 'square-ne', 'square-sw', 'square-se'].map(place => ({ place, source: 'pocket-gecko', tokens: ['spacecoin-2', 'creditcoin-2'] }))
for (const [name, config] of Object.entries(configs)) configs[name + ' with boards'] = { ...config, boards }

let bad = 0
for (const [name, config] of Object.entries(configs)) {
  const many = Array.from({ length: config.sharedOffices.max }, (_, i) => `shared-${i + 1}`)
  const homes = ['hall', ...(config.commonAreas ?? []).map((c) => c.id), ...(config.teams ?? []).slice(0, 2).map((t) => t.id)]
  const spotsIn = (home) => (home === 'hall' ? config.hallwaySpots : [...(config.commonAreas ?? []), ...(config.teams ?? [])].find((a) => a.id === home).spots)?.length ?? 0
  // What people added: numbers go on after those of the config. `places` are the ones that they got.
  const more = (homes, places, sizes) => {
    const count = {}
    return places.map((place, i) => {
      const home = homes[i % homes.length]
      count[home] = (count[home] ?? spotsIn(home)) + 1
      return { id: `${home}/spot-${count[home]}`, name: '', size: sizes[i % sizes.length], place, until: 0 }
    })
  }
  const states = [[], more(homes, [0], [4]), more(homes, [4, 1], [12, 3]), more(['hall'], [0, 1, 2, 3, 4, 5], [2, 8, 4, 12, 3, 6]), more(homes.slice(-1), [0, 1, 2, 3, 4, 5], [12]), more(homes, [0, 1, 2, 3, 4, 5], [6, 2])]
  const plain = layOut(config, [], [])
  let size = `${plain.areas[0].w.toFixed(0)} x ${plain.areas[0].d.toFixed(0)}`
  for (const shared of many.length ? [[], ['shared-2'], many] : [[]]) for (const [state, extra] of states.entries()) {
    const problems = []
    const wrong = (...what) => problems.push(what.map((o) => (typeof o === 'number' ? o.toFixed(1) : o)).join(' '))
    const plan = layOut(structuredClone(config), shared, extra)
    for (const d of plan.desks) {
      const near = { x: d.x + 0.6, z: d.z - 1.3 }
      if (!besideDesk(plan, d.id, near) || besideDesk(plan, '', near) || besideDesk(plan, d.id, { x: d.x, z: d.z + 0.1 }) || besideDesk(plan, d.id, { x: d.x, z: d.z - 3 })) wrong('desk return zone', d.id)
    }
    const [ground, ...areas] = plan.areas
    const { court } = plan

    // Everybody works out the same, whatever they saw before.
    if (JSON.stringify(plan) !== JSON.stringify(other.layOut(structuredClone(config), [...shared], structuredClone(extra)))) wrong('it is another map on another computer')
    // What was there before stays where it is. Only plants make way, and only orange trees of the courtyard for a meeting.
    const has = (list) => { const all = new Set(list.map((o) => JSON.stringify(o))); return (o) => all.has(JSON.stringify(o)) }
    for (const { points: [a, b], w } of plain.paths) for (const k of [0, 0.5, 1]) if (!plan.paths.some((p) => p.w === w && toPath(p, a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k) < 0.01 - w / 2)) wrong('a path moved') // it may be longer
    for (const key of ['desks', 'spots']) if (!plain[key].every(has(plan[key]))) wrong(key, 'moved')
    if (!plain.areas.slice(1).every(has(areas)) || JSON.stringify(plain.areas[0].anchor) !== JSON.stringify(ground.anchor)) wrong('areas moved')
    const stays = has(plan.props)
    for (const p of plain.props) if (!stays(p) && !['tree', 'birch', 'bush', 'meadow', 'orange-tree', 'flowers'].includes(p.kind)) wrong(p.kind, 'moved')
    const [before, after] = [plain, plan].map(({ props }) => props.filter((p) => ['tree', 'birch', 'bush', 'meadow'].includes(p.kind)))
    if (!extra.length && !shared.length && before.length !== after.length) wrong('plants moved')
    for (const p of after) if (!has(before)(p) && Math.abs(p.x - plain.areas[0].x) < plain.areas[0].w / 2 - 0.9 && Math.abs(p.z - plain.areas[0].z) < plain.areas[0].d / 2 - 0.9) wrong('a new', p.kind)

    // Everything is there, and stays on the ground.
    const desks = (config.teams ?? []).reduce((n, t) => n + t.desks, 0) + shared.length * config.sharedOffices.desks
    const spots = [config.hallwaySpots, ...(config.commonAreas ?? []).map((c) => c.spots), ...(config.teams ?? []).map((t) => t.spots), ...shared.map(() => config.sharedOffices.spots)].reduce((n, s) => n + (s?.length ?? 0), extra.length)
    if (plan.desks.length !== desks || plan.spots.length !== spots) wrong('has', plan.desks.length, 'desks and', plan.spots.length, 'spots')
    const outside = (o, r) => Math.abs(o.x - ground.x) > ground.w / 2 - r || Math.abs(o.z - ground.z) > ground.d / 2 - r
    if (Math.abs(court.w - court.d) > 0.001) wrong('the courtyard is no square:', court.w, court.d)
    for (const a of areas) if (Math.abs(a.x - ground.x) > (ground.w - a.w) / 2 - 1 || Math.abs(a.z - ground.z) > (ground.d - a.d) / 2 - 1) wrong(a.id, 'is over the edge')

    // Nothing is on something else.
    const boxes = [{ id: 'the courtyard', x: 0, z: 0, w: court.w * 2, d: court.d * 2 }, ...areas]
    const names = areas.map((a) => ({ id: `the name of ${a.id}`, x: a.label.x + a.label.most / 2, z: a.label.z + 0.7, w: a.label.most, d: 2.6 }))
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => { if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 0.3 && Math.abs(a.z - b.z) < (a.d + b.d) / 2 + 0.3) wrong(a.id, 'is on', b.id) }))
    for (const n of names) for (const b of [...boxes, ...names]) if (n !== b && Math.abs(n.x - b.x) < (n.w + b.w) / 2 && Math.abs(n.z - b.z) < (n.d + b.d) / 2) wrong(n.id, 'is on', b.id)
    plan.spots.forEach((a, i) => plan.spots.slice(i + 1).forEach((b) => { if (a.rug && b.rug ? Math.abs(a.rug.x - b.rug.x) < a.rug.w && Math.abs(a.rug.z - b.rug.z) < (a.rug.d + b.rug.d) / 2 : a.rug ? toRect(a.rug, b.x, b.z) < b.r : b.rug ? toRect(b.rug, a.x, a.z) < a.r : Math.hypot(a.x - b.x, a.z - b.z) < a.r + b.r) wrong(a.id, 'is on', b.id) }))
    for (const s of plan.spots) for (const a of areas) if (a.id !== s.id.split('/')[0] && toRect(a, s.x, s.z) < (s.rug ? 0 : s.r)) wrong(s.id, 'is on', a.id)
    const props = plan.props.flatMap((p) => solidOf([p]).map((o) => ({ ...o, id: p.kind })))
    if (plan.boards.length !== (config.boards?.length ?? 0)) wrong('missing shared boards')
    if (!plain.boards.every(has(plan.boards))) wrong('boards moved')
    for (const { place, x, z } of plan.boards) {
      if (!court.beds.some(b => Math.abs(x - b.x) <= b.w / 2 - 0.56 && Math.abs(z - b.z) <= b.d / 2 - 0.56)) wrong(place, 'outside the garden')
      if (props.some(o => Math.hypot(x - o.x, z - o.z) < o.r + 0.56)) wrong(place, 'overlaps furniture')
      props.push({ id: place, x, z, r: 0.56 })
    }
    for (const o of props) {
      if (outside(o, o.r)) wrong(o.id, 'is over the edge')
      for (const n of names) if (toRect(n, o.x, o.z) < o.r) wrong(o.id, 'is on', n.id)
      for (const d of plan.desks) if (Math.abs(o.x - d.x) < 1 + o.r && o.z < d.z + 0.5 + o.r && o.z > d.z - 1.6 - o.r) wrong(o.id, 'is on', d.id)
    }
    for (const s of plan.spots) {
      const own = (o) => /^(couch|round|tea)/.test(o.id) || (o.id === 'pouf' && s.seats.some((p) => Math.hypot(p.x - o.x, p.z - o.z) < 0.1))
      for (const o of props) if (!own(o) && (s.rug ? toRect(s.rug, o.x, o.z) < o.r : Math.hypot(s.x - o.x, s.z - o.z) < s.r + o.r)) wrong(o.id, 'is on', s.id)
      // Everybody's camera picture is next to those of others, not on them.
      if (s.look === 'couch' || s.look === 'sofas' || (s.look === 'room' && s.size <= 6)) s.seats.forEach((a, i) => { for (const b of s.seats.slice(i + 1)) if (Math.abs(a.x - b.x) < 2.25 && Math.abs(a.z - b.z) < 2.3) wrong('the pictures of two people overlap at', s.id, a.x - b.x, a.z - b.z) })
      if (s.seats.length !== s.size) wrong(s.id, 'has', s.seats.length, 'seats')
      s.seats.forEach((a, i) => {
        if (Math.hypot(a.x - s.x, a.z - s.z) > s.r) wrong('a seat is outside of', s.id)
        if (areaAt(plan, a) !== s.id.split('/')[0]) wrong('a seat of', s.id, 'is in', areaAt(plan, a))
        if (s.seats.slice(i + 1).some((b) => Math.hypot(a.x - b.x, a.z - b.z) < 0.85)) wrong('people sit in each other at', s.id)
      })
    }

    // Nothing is on a path: no prop, seat, spot, desk, or name.
    for (const path of plan.paths) {
      for (const o of props) if (toPath(path, o.x, o.z) < o.r - 0.01) wrong(o.id, 'is on a path at', o.x, o.z)
      for (const s of plan.spots) {
        if (toPath(path, s.x, s.z) < (s.rug ? s.rug.w / 2 : s.r) - 0.01) wrong(s.id, 'is on a path')
        for (const p of s.seats) if (toPath(path, p.x, p.z) < 0.5) wrong('a seat of', s.id, 'is on a path')
      }
      for (const p of plan.seats) if (toPath(path, p.x, p.z) < 0.5) wrong('a seat is on a path at', p.x, p.z)
      for (const d of plan.desks) if (toPath(path, d.x, d.z) < 1) wrong(d.id, 'is on a path')
      for (const n of names) for (let x = n.x - n.w / 2; x <= n.x + n.w / 2; x += 0.5) if (toPath(path, x, n.z - n.d / 2) < 0 || toPath(path, x, n.z + n.d / 2) < 0) { wrong(n.id, 'is on a path'); break }
      const [a, b] = path.points
      if (path.points.length === 2) for (const area of areas) for (let k = 0; k <= 1; k += 0.05) {
        const p = { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k }
        if (Math.abs(p.x - area.x) < area.w / 2 - 0.6 && Math.abs(p.z - area.z) < area.d / 2 - 0.6) { wrong('a path goes through', area.id); break }
      }
    }
    // Every area has one that ends in it, and all of them hang together.
    const ends = plan.paths.flatMap(({ points, w }) => [points[0], points.at(-1)].map((p) => ({ ...p, w })))
    for (const a of areas) if (!ends.some((p) => toRect(a, p.x, p.z) < p.w / 2 - 0.1)) wrong('no path to', a.id)
    const joined = new Set([plan.paths[0]])
    for (const path of joined) for (const next of plan.paths) if ([...next.points.map((p) => toPath(path, p.x, p.z)), ...path.points.map((p) => toPath(next, p.x, p.z))].some((far) => far < 0) || crosses(path, next)) joined.add(next)
    if (joined.size < plan.paths.length) wrong(plan.paths.length - joined.size, 'paths lead nowhere')

    // A higher `center` is never further from the fountain, to the closest edge.
    const ranked = [...(config.teams ?? []), ...(config.commonAreas ?? [])].map((o) => { const a = areas.find((a) => a.id === o.id); return { id: o.id, center: o.center ?? 0, far: toRect(a, 0, 0) } })
    for (const a of ranked) for (const b of ranked) if (a.center > b.center && a.far > b.far + 0.02) wrong(a.id, 'is further from the middle than', b.id)

    // Desks, couches with their rugs, and other spots are inside, with a margin.
    for (const s of plan.spots) {
      if (extra.some((e) => e.id === s.id)) continue
      const area = areas.find((a) => a.id === s.id.split('/')[0])
      if (!area) { if (Math.abs(s.x) + s.r > court.w || Math.abs(s.z) + s.r > court.d) wrong(s.id, 'is outside of the courtyard'); continue }
      if (s.look === 'couch') {
        const top = area.z - area.d / 2
        if (s.rug.x + s.rug.w / 2 > area.x + area.w / 2 - 0.4 || s.rug.z - s.rug.d / 2 < top + 0.4 || s.rug.z + s.rug.d / 2 > top + area.d - 0.4) wrong('the rug of', s.id, 'is over the edge')
        if (s.rug.d < area.d - 1.5) wrong(s.id, 'does not fill its side')
        const own = plan.props.filter((p) => /^couch/.test(p.kind) && toRect(area, p.x, p.z) === 0)
        for (const p of own) if (Math.abs(p.x - s.rug.x) > s.rug.w / 2 - 0.6 || Math.abs(p.z - s.rug.z) > s.rug.d / 2 - 0.6) wrong(p.kind, 'of', s.id, 'is not on its rug')
        const cushions = own.filter((p) => p.kind === 'couch-seat' && toRect(s.rug, p.x, p.z) === 0)
        if (cushions.length !== s.size || cushions.some((c) => !s.seats.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 0.1))) wrong(s.id, 'has an unusable cushion')
        if (own.filter((p) => p.kind === 'couch-arm').length < 2 || !own.some((p) => p.kind === 'couch-table')) wrong(s.id, 'missing couch furniture')
        for (const d of plan.desks) if (Math.abs(d.x - s.rug.x) < s.rug.w / 2 + 1.1 && Math.abs(d.z - 0.5 - s.rug.z) < s.rug.d / 2 + 1) wrong(d.id, 'is on', s.id)
        continue
      }
      if (Math.abs(s.x - area.x) + s.r > area.w / 2 - 0.5 || Math.abs(s.z - area.z) + s.r > area.d / 2 - 0.5) wrong(s.id, 'is over the edge of its area')
      for (const d of plan.desks) if (Math.abs(d.x - s.x) < s.r + 1 && Math.abs(d.z - 0.5 - s.z) < s.r + 1) wrong(d.id, 'is on', s.id)
    }
    for (const d of plan.desks) if (areaAt(plan, { x: d.x - 1.3, z: d.z - 1.8 }) !== d.id.split('/')[0] || areaAt(plan, { x: d.x + 1.3, z: d.z + 0.8 }) !== d.id.split('/')[0]) wrong(d.id, 'is over the edge of its office')

    // The logo of a department is on its floor, with nothing on it.
    for (const t of config.teams ?? []) {
      const area = areas.find((a) => a.id === t.id)
      const e = area.emblem
      if (!e || e.size < 3) { wrong(t.id, 'has no room for its logo', e?.size ?? ''); continue }
      if (Math.abs(e.x - area.x) + e.size / 2 > area.w / 2 - 0.3 || Math.abs(e.z - area.z) + e.size / 2 > area.d / 2 - 0.3) wrong('the logo of', t.id, 'is over the edge')
      for (const d of plan.desks) if (Math.abs(d.x - e.x) < e.size / 2 + 1 && e.z + e.size / 2 > d.z - 1.6 && e.z - e.size / 2 < d.z + 0.5) wrong(d.id, 'is on the logo')
      for (const s of plan.spots) if (s.rug ? Math.abs(s.rug.x - e.x) < (s.rug.w + e.size) / 2 && Math.abs(s.rug.z - e.z) < (s.rug.d + e.size) / 2 : Math.hypot(s.x - e.x, s.z - e.z) < s.r + e.size / 2) wrong(s.id, 'is on the logo')
      for (const o of props) if (toRect({ ...e, w: e.size, d: e.size }, o.x, o.z) < o.r - 0.05) wrong(o.id, 'is on the logo of', t.id)
    }

    // Whoever comes in stands in the open, and gets everywhere on foot.
    const starts = Array.from({ length: 8 }, (_, seat) => standing(plan, { at: null, spot: '', desk: '', seat }))
    for (const p of starts) if (!isFree(plan, p)) wrong('no room to come in at', p.x, p.z)
    const step = 0.2
    const [columns, rows] = [Math.ceil(ground.w / step), Math.ceil(ground.d / step)]
    const cellOf = (p) => Math.floor((p.z - ground.z + ground.d / 2) / step) * columns + Math.floor((p.x - ground.x + ground.w / 2) / step)
    const pointOf = (c) => ({ x: ground.x - ground.w / 2 + ((c % columns) + 0.5) * step, z: ground.z - ground.d / 2 + (Math.floor(c / columns) + 0.5) * step })
    const seen = new Uint8Array(columns * rows)
    const next = [cellOf(starts[0])]
    for (const c of next) {
      if (c < 0 || c >= seen.length || seen[c] || !isFree(plan, pointOf(c))) continue
      seen[c] = 1
      next.push(c - 1, c + 1, c - columns, c + columns)
    }
    const near = (p) => {
      let best = 9
      for (let i = -9; i <= 9; i++) for (let j = -9; j <= 9; j++) { const c = cellOf({ x: p.x + i * step, z: p.z + j * step }); if (seen[c]) best = Math.min(best, Math.hypot(pointOf(c).x - p.x, pointOf(c).z - p.z)) }
      return best
    }
    for (const d of plan.desks) if (near({ x: d.x, z: d.z - 0.85 }) > 0.3) wrong('no way to', d.id)
    for (const s of plan.spots) if (s.seats.some((p) => near(p) > 1.7)) wrong('no way to a seat of', s.id)
    for (const p of plan.seats) if (near(p) > 1.15) wrong('no way to the seat at', p.x, p.z)
    // The way that people take by themselves does not lead through things, except at its end.
    if (state === 5 && shared.length === many.length) for (const [id, to] of [...plan.desks.map((d) => [d.id, { x: d.x, z: d.z - 0.85 }]), ...plan.spots.map((s) => [s.id, seatAt(s, 0)])]) {
      let here = starts[0]
      for (const p of route(plan, starts[0], to)) {
        for (let k = 0.1; k < 1; k += 0.1) {
          const q = { x: here.x + (p.x - here.x) * k, z: here.z + (p.z - here.z) * k }
          const beside = [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].some(([x, z]) => isFree(plan, { x: q.x + x, z: q.z + z }))
          if (!beside && Math.hypot(q.x - to.x, q.z - to.z) > 2.3) wrong('the way to', id, 'leads through something at', q.x, q.z)
        }
        here = p
      }
    }
    if (problems.length) {
      bad += problems.length
      console.log(`${name}, ${shared.length} shared, state ${state}: ${[...new Set(problems)].slice(0, 6).join('; ')}${problems.length > 6 ? `; and ${problems.length - 6} more` : ''}`)
    }
    if (shared.length === many.length && state === 5) size += `, with everything ${ground.w.toFixed(0)} x ${ground.d.toFixed(0)}`
  }
  if (process.argv.includes('sizes')) console.log(name, size)
}
if (bad) { console.log(`${bad} problems`); process.exitCode = 1 } else console.log('PASS')

function crosses({ points: a }, { points: b }) {
  const side = (p, q, r) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x))
  return a.slice(1).some((q, i) => b.slice(1).some((s, j) => side(a[i], q, b[j]) !== side(a[i], q, s) && side(b[j], s, a[i]) !== side(b[j], s, q)))
}
