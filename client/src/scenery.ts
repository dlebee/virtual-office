// What makes the grounds nice: paths, lawns, trees and so on, around the offices. The same for everybody.
export type Rect = { x: number; z: number; w: number; d: number }
export type Round = { x: number; z: number; r: number }
export type Prop = { kind: 'tree' | 'bench' | 'lamp' | 'plant' | 'coffee'; x: number; z: number; turn: number; size: number; color?: string }
export type Scenery = { paths: Rect[]; lawns: Round[]; ponds: Round[]; props: Prop[]; solid: Round[] }
/** `apron` is how far the offices are from its middle. */
type Hallway = { start: number; end: number; half: number; apron: number; coffee: { x: number; z: number }; avenues: number[] }

const LEAVES = ['#7f9f4a', '#94b353', '#5f8a45', '#4c7a4a', '#a9bf5e', '#e0a93b', '#e39a86']
export const SOLID = { tree: 0.35, bench: 0.75, lamp: 0.12, plant: 0.35, coffee: 1.5 }

/** Always the same numbers, so the trees are at the same place for everybody. */
function dice(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const reaches = (a: Rect, { x, z, r }: Round, room: number) =>
  Math.hypot(Math.max(0, Math.abs(x - a.x) - a.w / 2), Math.max(0, Math.abs(z - a.z) - a.d / 2)) < r + room

export function decorate(ground: Rect, offices: Rect[], { start, end, half, apron, coffee, avenues }: Hallway): Scenery {
  const roll = dice(7)
  const between = (low: number, high: number) => low + roll() * (high - low)
  const props: Prop[] = []
  const edge = ground.d / 2
  const main: Rect = { x: (start + end) / 2, z: 0, w: end - start, d: half * 2 }
  const paths = [
    main,
    ...avenues.map((x) => ({ x, z: 0, w: 4, d: ground.d - 14 })),
    ...offices.map((o) => {
      const [near, far] = [half - 1, Math.abs(o.z) - o.d / 2]
      return { x: o.x, z: (Math.sign(o.z) * (near + far)) / 2, w: 3.4, d: far - near }
    }),
  ]
  const crosses = (x: number, room: number) => paths.slice(1).some((p) => Math.abs(x - p.x) < p.w / 2 + room)

  props.push({ kind: 'coffee', ...coffee, turn: 0, size: 1.2 })
  for (const side of [-1, 1]) {
    for (let x = start + 4; x < end; x += 13) if (!crosses(x, 0.8)) props.push({ kind: 'lamp', x, z: side * (apron - 3), turn: 0, size: 1.2 })
    for (let x = start + 10; x < end; x += 26) if (!crosses(x, 1.8)) props.push({ kind: 'bench', x, z: side * (apron - 3), turn: side < 0 ? 0 : Math.PI, size: 1 })
  }

  const lawns: Round[] = []
  const ponds: Round[] = []
  for (let i = 0; i < 2500; i++) {
    const r = between(3.5, 9)
    const lawn = { r, x: ground.x + between(-1, 1) * (ground.w / 2 - r - 1.5), z: between(-1, 1) * (edge - r - 1.5) }
    if (offices.some((o) => reaches(o, lawn, 4.5)) || Math.abs(lawn.z) - r < apron - 1 || paths.some((p) => reaches(p, lawn, 1.2))) continue
    if (lawns.some((o) => Math.hypot(o.x - lawn.x, o.z - lawn.z) < o.r + r + 1.5) || Math.hypot(coffee.x - lawn.x, coffee.z - lawn.z) < r + 5) continue
    lawns.push(lawn)
    if (r > 6.5 && ponds.length < 3 && !ponds.some((p) => Math.hypot(p.x - lawn.x, p.z - lawn.z) < 45)) ponds.push({ ...lawn, r: r * 0.55 })
    const pond = ponds.find((p) => p.x === lawn.x && p.z === lawn.z)
    const trees: Round[] = []
    for (let n = 0; n < r * r * 0.9; n++) {
      const [angle, out] = [between(0, Math.PI * 2), Math.sqrt(roll()) * (r - 1)]
      const tree = { x: lawn.x + Math.cos(angle) * out, z: lawn.z + Math.sin(angle) * out, r: 1.35 }
      if ((pond && out < pond.r + 1.2) || trees.some((t) => Math.hypot(t.x - tree.x, t.z - tree.z) < 2.9)) continue
      trees.push(tree)
      props.push({ kind: 'tree', x: tree.x, z: tree.z, turn: angle, size: between(0.85, 1.5), color: LEAVES[Math.floor(roll() ** 1.6 * LEAVES.length)] })
    }
  }
  return { paths, lawns, ponds, props, solid: [...ponds, ...props.map((p) => ({ x: p.x, z: p.z, r: SOLID[p.kind] * p.size }))] }
}
