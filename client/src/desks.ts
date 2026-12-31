import * as THREE from 'three'
import { furnish, type Placed, replace } from './furniture'
import type { Plan } from './plan'
import { areaOf, type Offset } from './types'

// Every desk is an electric one: its top glides up when its owner stands, with everything on it. The mat below the chair
// comes up with them as a platform, as our people have short legs, and the chair rolls aside. The sizes are those of
// map/props/build.py: hands are on the keys at both heights, and on the way.
const SECONDS = 1.2
const RISE = 0.27 // of the top
const PLATFORM = 0.2
const REST = 0.06 - PLATFORM // the mat, a little over the floor
const [AWAY, MAT_W, MAT_D] = [0.85, 0.72, 0.6]
const CHAIR = [{ x: 0, z: -0.99, turn: 0 }, { x: 0.98, z: -0.95, turn: -0.75 }]

const ON_DESKS = ['lamp', 'books', 'plant', 'cactus', 'duck', 'globe', 'picture', 'headphones', 'rocket', 'blocks']
const PLACES = [[-0.74, 0.18], [0.76, 0.2], [-0.72, -0.18]]

/** `at` goes from 0, down, to 1, up. */
type Desk = { id: string; x: number; z: number; at: number; up: boolean; top: Placed; mat: Placed; chair: Placed; things: Placed[]; signs: THREE.Object3D[] }

const smooth = (t: number) => t * t * (3 - 2 * t)
const height = ({ at }: Desk) => smooth(at)

export class Desks {
  readonly group = new THREE.Group()
  private all = new Map<string, Desk>()
  private raised: Desk[] = [] // those that are not all the way down
  private shown = ''

  /** One that we see for the first time is where it belongs at once. */
  show(plan: Plan, isUp: (desk: string) => boolean) {
    const shown = JSON.stringify([plan.desks, plan.areas.map((a) => [a.id, a.color])])
    if (shown !== this.shown) {
      this.shown = shown
      const colors = new Map(plan.areas.map((a) => [a.id, a.color]))
      const before = this.all
      this.all = new Map(plan.desks.map(({ id, x, z }) => {
        const color = colors.get(areaOf(id))
        const part = (kind: string): Placed => ({ kind, x, z, turn: 0, size: 1, color })
        // Small things on it, always the same for a desk.
        let seed = [...id].reduce((sum, c) => (Math.imul(sum, 31) + c.charCodeAt(0)) >>> 0, 7)
        const left = [...ON_DESKS]
        const things = PLACES.slice(0, 2 + (seed % 2)).map(([dx, dz]): Placed => {
          seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
          const [thing] = left.splice((seed >>> 8) % left.length, 1)
          return { kind: `on-${thing}`, x: x + dx, z: z + dz, turn: Math.PI + (((seed >>> 16) % 10) - 5) / 12, size: 1.1, color }
        })
        const up = isUp(id)
        const desk: Desk = { id, x, z, up, at: before.get(id)?.at ?? +up, top: part('desk-top'), mat: part('desk-mat'), chair: part('desk-chair'), things, signs: before.get(id)?.signs ?? [] }
        this.place(desk)
        return [id, desk]
      }))
      const feet = plan.desks.map(({ id, x, z }): Placed => ({ kind: 'desk', x, z, turn: 0, size: 1, color: colors.get(areaOf(id)) }))
      void furnish(this.group, [...feet, ...[...this.all.values()].flatMap((d) => [d.top, d.mat, d.chair, ...d.things])])
    }
    for (const desk of this.all.values()) desk.up = isUp(desk.id)
    this.raised = [...this.all.values()].filter((d) => d.at > 0 || d.up)
  }

  /** What is written on the front of a desk moves with it. */
  carry(signs: Map<string, THREE.Object3D>) {
    for (const desk of this.all.values()) {
      const sign = signs.get(desk.id)
      desk.signs = sign ? [sign] : []
      this.place(desk)
    }
  }

  private place(desk: Desk) {
    const up = height(desk)
    desk.top.y = up * RISE
    for (const thing of desk.things) thing.y = 0.68 + up * RISE
    for (const sign of desk.signs) sign.position.y = 0.43 + up * RISE
    Object.assign(desk.mat, { y: REST * (1 - up), z: desk.z - AWAY })
    const aside = smooth(Math.min(1, desk.at / 0.45)) // before the platform is in its way
    const [from, to] = CHAIR
    Object.assign(desk.chair, { x: desk.x + from.x + (to.x - from.x) * aside, z: desk.z + from.z + (to.z - from.z) * aside, turn: from.turn + (to.turn - from.turn) * aside })
  }

  frame(delta: number) {
    const moving = this.raised.filter((d) => d.at !== +d.up)
    if (!moving.length) return
    for (const desk of moving) {
      desk.at = desk.up ? Math.min(1, desk.at + delta / SECONDS) : Math.max(0, desk.at - delta / SECONDS)
      this.place(desk)
    }
    replace(this.group, new Set(moving.flatMap((d) => [d.top, d.mat, d.chair, ...d.things])))
    this.raised = this.raised.filter((d) => d.at > 0 || d.up)
  }

  /** The platform that somebody is on: how high it is, how far its desk is up from 0 to 1, and whether it moves. */
  under({ x, z }: Offset): { high: number; up: number; moves: boolean } | undefined {
    const desk = this.raised.find((d) => Math.abs(x - d.x) < MAT_W / 2 && Math.abs(z - d.z + AWAY) < MAT_D / 2)
    return desk && { high: height(desk) * PLATFORM, up: height(desk), moves: desk.at !== +desk.up }
  }

  /** How high the top of a desk is. */
  topOf(id: string) {
    const desk = this.all.get(id)
    return desk && 0.68 + (desk.top.y ?? 0)
  }
}
