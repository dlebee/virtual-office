import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Centerpiece, type CenterpieceConfig } from './centerpiece'
import { type Area, areaAt, besideDesk, fromOffset, isFree, lowAt, openNear, type Plan, type Point, route, seatAt, seatNear, spotAt, toOffset } from './plan'
import { bodyOf } from './avatars'
import { Desks } from './desks'
import { disc, furnish, type Placed, ribbon, slab, together } from './furniture'
import type { Rect } from './scenery'
import { areaOf, type Offset } from './types'

/** `pose` is what they do when they are there: an animation. */
export type Figure = Point & { id: string; avatar: string; color: string; place: string; walked: boolean; pose: string }
/** The person who walks with the keys. */
export type MapTarget = { place?: string; ground: Offset; seat?: number; publicSeat?: Offset }
export type Walker = {
  desk: () => string
  back: () => void
  rest: (area: string, at: Offset) => void
  id: string
  hasRoom: (spot: string) => boolean
  walked: (area: string, at: Offset, spot: string, running: boolean) => void
  /** They stopped on a meeting spot. */
  sit: (spot: string) => void
  /** They clicked where to go. */
  heading: () => void
}
/** Something to walk to. `label` is empty when it cannot be used. */
export type Sign = { text: string; free: boolean }

const WALK = 11 // units per second, by themselves
const ZOOM = 0.0018 // of a pixel of scrolling: a step of a mouse wheel is 20%
const MOST_PIXELS = 5_000_000
const GLIDE = 16 // how fast the zoom gets there
const DRIVE = 8 // with the keys
const RUN = 1.8 // times as fast
// Bunny hopping: who jumps again right when they land gets faster every time. On the ground it wears off.
const HOP = 1.17 // times as fast with every hop
const HOPS = 2.6 // and never more than this
const EARLY = 250 // ms before landing that a jump still counts for the next hop
const LATE = 180 // ms after it
const FAR = 30 // units; whoever has to go further by themselves runs
const STRIDE = 0.3 // units at once, so nobody runs through a thin thing on a slow computer
const LAG = 0.15 // seconds to get where somebody else just was; more than REPORT, so they never stop in between
const WHOLE_BODY = ['Jump', 'Dance', 'Spin'] // nobody does these on a chair
const GETS_UP: Record<string, string> = { Work: 'SitWork', SitWork: 'Work', Idle: 'Sit', Sit: 'Idle' } // and sits down
const INSTEAD: Record<string, string> = { Run: 'Walk', Work: 'Idle', SitWork: 'Sit' } // for models without these moves
const REPORT = 100 // ms between telling where we are
const SETTLE = 500 // ms of standing still on a meeting spot before joining, so crossing one disturbs nobody
const KEYS: Record<string, [ahead: number, right: number]> = {
  KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0],
  KeyA: [0, -1], ArrowLeft: [0, -1], KeyD: [0, 1], ArrowRight: [0, 1],
}
const PERSON = 0.95 // how close two people get
const PATIENCE = 0.6 // seconds
const TILTS = [0.28, 0.72, 1.1] // of the view, from straight down: from above, as usual, from low
const NEAR_SEAT = 1.2 // units; whoever stops this close to a sofa or a bench sits down
const WOOD = 0xc9a06f
const INK = 0x1b2a41
const PAPER = 0xfaf7f0
const SEAT = 0.45 // how high every seat is

const lengthOf = (path: THREE.Vector3[], from: THREE.Vector3) => path.reduce((sum, p, i) => sum + p.distanceTo(path[i - 1] ?? from), 0)

const paint = (color: THREE.ColorRepresentation) => new THREE.MeshStandardMaterial({ color, roughness: 0.75 })

function solid(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(geometry, paint(color))
  mesh.position.set(x, y, z)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
/** Text lying on the floor, or on the front of a desk. */
function lettering(text: string, height: number, color: string, weight = 700) {
  const canvas = document.createElement('canvas')
  const c = canvas.getContext('2d')!
  const font = `${weight} 64px system-ui, sans-serif`
  c.font = font
  canvas.width = Math.ceil(c.measureText(text).width) + 8
  canvas.height = 84
  c.font = font
  c.fillStyle = color
  c.textBaseline = 'middle'
  c.fillText(text, 4, 44)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const width = (canvas.width / canvas.height) * height
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }))
  return { mesh, width }
}

function dispose(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    o.geometry.dispose()
    for (const material of [o.material].flat()) {
      material.map?.dispose()
      material.dispose()
    }
  })
}

type Robot = { root: THREE.Group; mixer?: THREE.AnimationMixer; moves: Record<string, THREE.AnimationAction>; move: string; pose: string; speed: number; running: boolean; acting: string; actsUntil: number; look: string; exact: boolean; nearest: number; stuck: number; path: THREE.Vector3[]; facing: number; place: string; phase: number; lift?: number; gliding?: boolean }

/** The building from above. Clicking a desk or a meeting spot reports it. */
export class Scene {
  /** The card of each person, kept above their robot. */
  readonly cards = new Map<string, HTMLElement>()
  /** Something above a meeting spot. */
  readonly pins = new Map<string, HTMLElement>()
  /** What is on the floor of a department, in the middle of its desks. */
  badgeOf: (area: string) => Promise<HTMLCanvasElement> | undefined = () => undefined
  /** Who we walk after, until we walk ourselves. */
  followee = ''

  private readonly renderer = new THREE.WebGLRenderer({ antialias: true })
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(36, 1, 1, 900)
  private readonly controls: OrbitControls
  private readonly timer = new THREE.Timer()
  private readonly sizes: ResizeObserver
  private building = new THREE.Group()
  private signs = new THREE.Group()
  private targets: THREE.Object3D[] = []
  private plan: Plan = { boards: [], areas: [], desks: [], spots: [], props: [], solid: [], seats: [], paths: [], court: { w: 0, d: 0, walls: [], beds: [] } }
  private readonly furniture = new THREE.Group()
  readonly desks = new Desks()
  private readonly grounds = new THREE.Group()
  private robots = new Map<string, Robot>()
  figures: Figure[] = [] // where everybody should be
  private goal?: { at: THREE.Vector3; far: number }
  private focused?: string
  /** From where we look at the map: around it, and from straight down. It stays when we go somewhere. */
  private readonly view = { turn: 0, tilt: TILTS[1] }
  private turning = false
  private lettered = NaN // the turn that the words on the ground are made for
  private following = '' // who walks somewhere by themselves
  options?: (target: MapTarget) => void
  private press?: { x: number; y: number }
  private walker?: Walker
  private readonly held = new Set<string>()
  private shift = false
  private boost = 1 // from hopping
  private again = false // jumps when they land
  /** Tells the others that we jumped. */
  jumped: () => void = () => {}
  private readonly listening = new AbortController()
  private drove = -Infinity // when, in ms
  private reported = -Infinity
  private settled = true // told where the keys took us in the end
  private report = ''
  private planned = -Infinity
  private heading = false // to where they clicked
  private readonly mark = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.46, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe0a93b, transparent: true, depthWrite: false }))
  /** Hears of scrolling on the map first. If it says true, the map stays as it is. */
  scrolled?: (e: WheelEvent, farthest: boolean) => boolean
  /** While something covers the view: nothing is drawn, and the keys do not walk. */
  covered = false
  private readonly sun = new THREE.DirectionalLight(0xfff2d8, 2)

  private readonly host: HTMLElement
  private readonly picked: (place: string) => void

  constructor(host: HTMLElement, picked: (place: string) => void) {
    this.host = host
    this.picked = picked
    this.renderer.shadowMap.enabled = true
    this.scene.background = new THREE.Color(0xf3ecdc)
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb09a72, 2), this.building, this.furniture, this.desks.group, this.grounds, this.signs, this.mark)
    this.mark.visible = false
    this.mark.position.y = 0.09
    const { sun } = this
    sun.castShadow = true
    sun.shadow.mapSize.set(4096, 4096)
    sun.shadow.normalBias = 0.08
    this.scene.add(sun, sun.target)

    host.append(this.renderer.domElement)
    // Before the controls hear of it.
    this.renderer.domElement.addEventListener('wheel', (e) => {
      e.stopImmediatePropagation() // the controls would jump, a little at a time
      if (!this.scrolled?.(e, this.controls.getDistance() > this.controls.maxDistance - 1)) this.zoom(e)
    }, { passive: false, capture: true })
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    // The button that turns the view: on Windows the wheel, as the right one is for the menu there.
    this.controls.mouseButtons = /Windows/.test(navigator.userAgent) ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: null } : { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
    this.controls.screenSpacePanning = false
    this.controls.minDistance = 7
    this.controls.maxDistance = 330
    this.controls.minPolarAngle = 0.2
    this.controls.maxPolarAngle = 1.15
    let before = [0, 0]
    const angles = () => [this.controls.getAzimuthalAngle(), this.controls.getPolarAngle()]
    this.controls.addEventListener('start', () => {
      this.following = ''
      this.goal = undefined
      this.focused = undefined
      this.turning = false
      before = angles()
    })
    this.controls.addEventListener('end', () => {
      const [turn, tilt] = angles()
      if (Math.hypot(turn - before[0], tilt - before[1]) > 0.01) Object.assign(this.view, { turn, tilt }) // and not only moved or closer
    })

    const canvas = this.renderer.domElement
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    canvas.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault() }) // or Windows scrolls by itself
    canvas.addEventListener('pointerdown', (e) => { this.press = { x: e.clientX, y: e.clientY } })
    canvas.addEventListener('pointerup', (e) => {
      if (!this.press || Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > 5) return
      if (e.button === 2 || (e.button === 0 && e.ctrlKey)) {
        if (this.covered || this.placing || !this.plan.areas.length) return
        const ground = this.groundAt(e)
        if (!ground) return
        const place = this.placeAt(e)
        const cushion = this.rayAt(e).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -SEAT), new THREE.Vector3())
        const spot = this.plan.spots.find((s) => s.id === place)
        const seat = cushion && spot ? spot.seats.findIndex((s) => Math.hypot(s.x - cushion.x, s.z - cushion.z) < 0.5) : -1
        const publicSeat = !place && cushion ? seatNear(this.plan, cushion, 0.7) : undefined
        this.options?.({ ground, place, seat: seat < 0 ? undefined : seat, publicSeat })
        return
      }
      if (e.button !== 0) return
      if (this.placing) {
        const point = this.groundAt(e)
        if (point) this.placing.commit(point)
        return
      }
      const place = this.placeAt(e)
      if (place) this.picked(place)
    })
    canvas.addEventListener('pointermove', (e) => {
      if (!this.placing) {
        canvas.style.cursor = this.placeAt(e) ? 'pointer' : 'grab'
        return
      }
      const point = this.groundAt(e)
      canvas.style.cursor = point ? 'crosshair' : 'not-allowed'
      this.placing.board.visible = !!point
      if (point) this.placing.board.position.set(point.x, 0, point.z)
    })
    const { signal } = this.listening
    window.addEventListener('keydown', (e) => {
      this.shift = e.shiftKey
      if (!(e.code in KEYS) || e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest?.('input, select, textarea')) return
      e.preventDefault()
      this.held.add(e.code)
    }, { signal })
    window.addEventListener('keyup', (e) => { this.shift = e.shiftKey; this.held.delete(e.code) }, { signal })
    window.addEventListener('blur', () => this.held.clear(), { signal }) // a key let go elsewhere is never reported
    this.sizes = new ResizeObserver(() => this.resize())
    this.sizes.observe(host)

    this.renderer.setAnimationLoop(() => this.frame())
  }

  private centerpiece?: Centerpiece
  /** What this office has over the middle of its map. */
  showCenterpiece(server: string, config?: CenterpieceConfig | null) {
    this.centerpiece?.end()
    this.centerpiece = config?.models.length ? new Centerpiece(server, config) : undefined
    if (this.centerpiece) this.scene.add(this.centerpiece.group)
  }

  end() {
    this.centerpiece?.end()
    this.renderer.setAnimationLoop(null)
    this.sizes.disconnect()
    this.listening.abort()
    this.controls.dispose()
    dispose(this.scene)
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  private far?: number // where the zoom is going

  private zoom(e: WheelEvent) {
    e.preventDefault()
    this.following = ''
    this.goal = this.focused = undefined
    this.turning = false
    const pixels = e.deltaY * [1, 16, 100][e.deltaMode] * (e.ctrlKey ? 5 : 1) // a pinch says ctrl, and little
    const { minDistance, maxDistance } = this.controls
    const from = this.far ?? this.controls.getDistance()
    this.far = THREE.MathUtils.clamp(from * Math.exp(THREE.MathUtils.clamp(pixels, -240, 240) * ZOOM), minDistance, maxDistance)
  }

  /** Glides to where the zoom is going. */
  private zoomStep(delta: number) {
    if (this.far === undefined) return
    if (this.goal) { this.far = undefined; return } // we go somewhere else
    const { camera, controls } = this
    const now = camera.position.distanceTo(controls.target)
    const left = Math.log(this.far / now)
    const done = Math.abs(left) < 0.001
    camera.position.sub(controls.target).setLength(done ? this.far : now * Math.exp(left * (1 - Math.exp(-GLIDE * delta)))).add(controls.target)
    if (done) this.far = undefined
  }

  private groundAt(e: PointerEvent) {
    const point = this.rayAt(e).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0)), new THREE.Vector3())
    const ground = this.plan.areas[0]
    if (point && Math.abs(point.x - ground.x) <= ground.w / 2 && Math.abs(point.z - ground.z) <= ground.d / 2) {
      return { x: point.x, z: point.z }
    }
  }

  private placing?: { board: THREE.Group; commit: (position: Offset) => void }
  private boards = new Set<THREE.Group>()

  addBoard(board: THREE.Group, commit?: (position: Offset) => void) {
    if (commit) this.placing = { board, commit }
    this.boards.add(board)
    this.scene.add(board)
    return () => {
      if (this.placing?.board === board) {
        this.placing = undefined
        this.renderer.domElement.style.cursor = 'grab'
      }
      this.boards.delete(board)
      this.scene.remove(board)
      dispose(board)
    }
  }

  private rayAt(e: PointerEvent) {
    const box = this.renderer.domElement.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2), this.camera)
    return ray
  }

  /** We walk to where they clicked on the ground, around what is in the way. */
  headFor(at: Offset, running: boolean) {
    const robot = this.robots.get(this.walker?.id ?? '')
    if (!robot || this.covered) return
    const goal = openNear(this.plan, at)
    if (!goal) return
    robot.path = route(this.plan, robot.root.position, goal).map(({ x, z }) => new THREE.Vector3(x, 0, z))
    robot.running = running
    robot.pose = 'Idle'
    robot.exact = false
    robot.nearest = Infinity
    robot.stuck = 0
    this.followee = this.following = ''
    this.goal = this.focused = undefined
    this.heading = true
    this.settled = false
    this.drove = performance.now()
    this.mark.position.set(goal.x, this.mark.position.y, goal.z)
    this.walker!.heading()
  }

  private placeAt(e: PointerEvent): string | undefined {
    const ray = this.rayAt(e)
    // People first: who sits at a desk is inside of what can be clicked of it.
    const [first] = [[...this.robots.values()].map((r) => r.root), [...this.boards], this.targets].flatMap((these) => ray.intersectObjects(these).slice(0, 1))
    let hit: THREE.Object3D | null = first?.object ?? null
    while (hit && !hit.userData.place) hit = hit.parent
    return hit?.userData.place
  }

  showPlan(plan: Plan) {
    const first = this.plan.areas.length === 0
    // Everybody moves along with the floor they are on.
    if (!first) for (const { root, path } of this.robots.values()) {
      const area = areaAt(this.plan, root.position)
      if (path.length || !plan.areas.some((a) => a.id === area)) continue
      const { x, z } = fromOffset(plan, area, toOffset(this.plan, area, root.position))
      root.position.set(x, 0, z)
    }
    this.plan = plan
    const [{ x, z, w, d }] = plan.areas
    const reach = Math.hypot(w, d) / 2
    this.sun.target.position.set(x, 0, z)
    this.sun.position.set(x - reach * 0.5, reach * 1.1, z + reach * 0.6)
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, far: reach * 3 })
    this.sun.shadow.camera.updateProjectionMatrix()
    dispose(this.building)
    this.building.clear()
    this.lettered = NaN
    this.targets = []
    for (const area of plan.areas) this.addArea(area)
    this.addGrounds()
    const placed: Placed[] = [...plan.props]
    const colorOf = (id: string) => plan.areas.find((a) => a.id === areaOf(id))?.color
    for (const desk of plan.desks) this.addTarget(desk.id, new THREE.BoxGeometry(2, 1.2, 2.4), desk.x, 0.6, desk.z - 0.75)
    for (const spot of plan.spots) {
      if (spot.rug) this.addTarget(spot.id, new THREE.BoxGeometry(spot.rug.w, 0.12, spot.rug.d), spot.rug.x, 0.06, spot.rug.z)
      else this.addTarget(spot.id, new THREE.CylinderGeometry(spot.r, spot.r, 0.12, 32), spot.x, 0.06, spot.z)
      const color = spot.color ?? colorOf(spot.id)!
      if (spot.rug) {
        const { x, z, w, d } = spot.rug
        const carpet = (grow: number, y: number, pale: number) => {
          const mesh = slab({ x, z, w: w + grow, d: d + grow }, 0.8, 0.03, color, y)
          mesh.material.color.lerp(new THREE.Color(PAPER), pale)
          this.building.add(mesh)
        }
        carpet(0, 0.056, 0.1)
        carpet(-0.35, 0.064, 0.75)
        carpet(-0.6, 0.072, 0.3)
        continue
      }
      const rug = (r: number, y: number, pale: number) => {
        const mesh = solid(new THREE.CylinderGeometry(r, r, 0.05, 64), color, spot.x, y, spot.z)
        mesh.material.color.lerp(new THREE.Color(PAPER), pale)
        mesh.castShadow = false
        this.building.add(mesh)
      }
      rug(spot.r, 0.03, 0.25)
      rug(spot.r - 0.14, 0.036, 0.6)
      if (spot.look === 'sofas') continue
      if (spot.size <= 4) placed.push({ kind: `table-${spot.size}`, x: spot.x, z: spot.z, y: 0.045, turn: 0, size: 1, color })
      else {
        this.building.add(solid(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 32), WOOD, spot.x, 0.55, spot.z), solid(new THREE.CylinderGeometry(0.06, 0.16, 0.52, 16), INK, spot.x, 0.28, spot.z))
        for (let seat = 0; seat < spot.size; seat++) {
          const { x, z } = seatAt(spot, seat)
          this.building.add(solid(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 24), color, x, SEAT - 0.04, z), solid(new THREE.CylinderGeometry(0.05, 0.16, SEAT - 0.08, 12), INK, x, (SEAT - 0.08) / 2, z))
        }
      }
    }
    for (const { kind, x, z, w, d, color } of plan.areas) {
      if (kind === 'hall') continue
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) placed.push({ kind: 'plant', x: x + sx * (w / 2 + 0.1), z: z + sz * (d / 2 + 0.1), turn: sx + sz, size: 1, color })
    }
    void furnish(this.furniture, placed)
    if (first) this.resize()
    if (first || this.focused === '') this.focus()
  }

  /** The desks, some of them for standing. */
  showDesks(isStanding: (desk: string) => boolean) {
    this.desks.show(this.plan, isStanding)
  }

  /** Something to click on, which is not drawn itself. */
  private addTarget(place: string, geometry: THREE.BufferGeometry, x: number, y: number, z: number) {
    const target = new THREE.Mesh(geometry)
    target.position.set(x, y, z)
    target.visible = false
    target.userData.place = place
    target.updateMatrixWorld()
    this.building.add(target)
    this.targets.push(target)
  }

  private addGrounds() {
    const { areas: [ground], paths, court } = this.plan
    dispose(this.grounds)
    this.grounds.clear()
    const flat = ({ x, z, w, d }: Rect, color: number, y: number, corner = 0.3) => slab({ x, z, w, d }, corner, 0, color, y)
    this.grounds.add(slab({ ...ground, w: ground.w + 0.8, d: ground.d + 0.8 }, 4, 0.9, 0xc9a877, -0.25), slab(ground, 4, 0.3, 0xb3c67a, 0))
    this.grounds.add(...together([
      ...paths.map((path) => ribbon(path, 0xeedfbd, 0.02)),
// One plain floor with a clear edge.
      flat({ x: 0, z: 0, w: court.w * 2 + 0.6, d: court.d * 2 + 0.6 }, 0xb9603f, 0.026, 0.1), flat({ x: 0, z: 0, w: court.w * 2 - 0.4, d: court.d * 2 - 0.4 }, 0xf6ecd9, 0.032, 0.1),
      disc(5.2, 0xb9603f, 0.036), disc(4.95, 0xeadbbd, 0.04),
      ...court.beds.flatMap((bed) => [flat(bed, 0xb9603f, 0.036, 0.1), flat({ ...bed, w: bed.w - 0.3, d: bed.d - 0.3 }, 0x9dba66, 0.044, 0.1)]),
    ]), ...together(court.walls.flatMap((wall) => [slab(wall, 0.05, 0.9, 0xfaf4e6, 0.9), slab({ ...wall, w: wall.w + 0.08, d: wall.d + 0.08 }, 0.05, 0.08, 0x9c6b45, 0.98)])).map((mesh) => { mesh.castShadow = true; return mesh }))
  }

  private addArea({ id, x, z, w, d, color, kind, name, label, emblem }: Area) {
    if (kind !== 'hall') {
      const floor = (grow: number, y: number, pale: number) => {
        const mesh = slab({ x, z, w: w + grow, d: d + grow }, 0.9, 0.05, color, y)
        mesh.material.color.lerp(new THREE.Color(PAPER), pale)
        this.building.add(mesh)
      }
      floor(0.5, 0.03, 0.15)
      floor(0, 0.045, 0.52)
    }
    const { mesh, width } = lettering(name, 1.6, '#1b2a41')
    const shrink = Math.min(1, label.most / width)
    mesh.scale.setScalar(shrink)
    mesh.rotation.x = -Math.PI / 2
    mesh.userData.word = true
    mesh.position.set(label.x + (kind === 'hall' ? 0 : (width * shrink) / 2), 0.07, label.z)
    this.building.add(mesh)
    if (emblem) void this.badgeOf(id)?.then((picture) => {
      if (mesh.parent !== this.building) return // another plan by now
      const map = new THREE.CanvasTexture(picture)
      map.colorSpace = THREE.SRGBColorSpace
      map.anisotropy = 8
      const badge = new THREE.Mesh(new THREE.PlaneGeometry(emblem.size, emblem.size), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }))
      badge.name = 'badge'
      badge.rotation.x = -Math.PI / 2
      badge.userData.word = true
      badge.position.set(emblem.x, 0.1, emblem.z)
      this.building.add(badge)
      this.lettered = NaN
    }).catch((error) => console.warn('No badge for', name, error))
  }

  /** Names on desks, and how full the meeting spots are. */
  showSigns(signs: Map<string, Sign>) {
    dispose(this.signs)
    this.signs.clear()
    this.lettered = NaN
    const onDesks = new Map<string, THREE.Object3D>()
    for (const { id, x, z } of this.plan.desks) {
      const sign = signs.get(id)
      if (!sign) continue
      const { mesh, width } = lettering(sign.text, 0.25, sign.free ? '#7f9648' : '#1b2a41', 600)
      if (width > 1.5) mesh.scale.setScalar(1.5 / width)
      mesh.position.set(x, 0.43, z + 0.395)
      this.signs.add(mesh)
      onDesks.set(id, mesh)
    }
    this.desks.carry(onDesks)
    for (const { id, x, z, r, look, turn, rug } of this.plan.spots) {
      const sign = signs.get(id)
      if (!sign) continue
      const { mesh, width } = lettering(sign.text, 0.6, sign.free ? '#1b2a41' : '#b5483a', 600)
      mesh.rotation.x = -Math.PI / 2
      const out = r - (look === 'stools' ? 0.4 : look === 'sofas' ? -0.1 : 0)
      const most = look === 'couch' ? 3 : look === 'room' ? (Math.abs(Math.sin(turn)) < 0.5 ? 4.4 : 2.7) : Math.max(r * 1.6, 3.2)
      // Between the tables of a couch, at the front of a room (before it, where that is at a side), or around.
      const front = !rug || look !== 'room' ? 0 : Math.abs(Math.sin(turn)) < 0.5 ? rug.w / 2 - 0.75 : rug.w / 2 + 0.2 + Math.min(width, most) / 2
      const around = look === 'couch' ? { x: rug!.x, z: rug!.z + rug!.d / 2 - 0.75, w: 0, d: 0 } : front ? { x: x + Math.round(Math.sin(turn)) * front, z: z + Math.round(Math.cos(turn)) * front, w: 0, d: 0 } : { x, z, w: out, d: out }
      mesh.userData = { word: true, around }
      if (width > most) mesh.scale.setScalar(most / width)
      mesh.position.set(around.x, 0.1, around.z + around.d)
      this.signs.add(mesh)
    }
    for (const { id, label } of this.plan.areas) {
      const sign = signs.get(id)
      if (!sign) continue
      const { mesh, width } = lettering(sign.text, 0.95, '#6b6658', 500)
      const shrink = Math.min(1, label.most / width)
      mesh.scale.setScalar(shrink)
      mesh.rotation.x = -Math.PI / 2
      mesh.userData.word = true
      mesh.position.set(label.x + (width * shrink) / 2, 0.07, label.z + 1.4)
      this.signs.add(mesh)
    }
  }

  showPeople(figures: Figure[]) {
    this.figures = figures
    for (const [id, robot] of this.robots) {
      if (figures.some((f) => f.id === id)) continue
      this.scene.remove(robot.root)
      this.robots.delete(id)
    }
    for (const figure of figures) {
      const target = new THREE.Vector3(figure.x, 0, figure.z)
      let robot = this.robots.get(figure.id)
      if (!robot) {
        const root = new THREE.Group()
        root.userData.place = `person/${figure.id}`
        root.position.copy(target)
        robot = { root, moves: {}, move: '', pose: 'Idle', speed: WALK, running: false, acting: 'Wave', actsUntil: performance.now() + 2500, look: '', exact: false, nearest: Infinity, stuck: 0, path: [], facing: figure.facing, place: figure.place, phase: Math.random() * 6 }
        this.robots.set(figure.id, robot)
        this.scene.add(root)
      }
      this.dress(robot, figure)
      const resting = figure.walked && this.settled && seatNear(this.plan, target, 0.03)
      if (figure.id === this.walker?.id && !resting && (figure.walked || performance.now() - this.drove < 400)) {
        robot.place = figure.place // they are where the keys took them
        robot.pose = 'Idle'
        if (figure.walked) this.rest(robot, target)
        if (figure.walked && robot.path.length && !this.followee && !this.heading && robot.path[robot.path.length - 1].distanceTo(target) > 0.1) { // we were on our way to a seat that we already left
          robot.path = []
          this.settled = false
        }
        continue
      }
      const end = robot.path.at(-1) ?? robot.root.position
      if (end.distanceTo(target) > 0.01) {
        robot.path = route(this.plan, robot.root.position, target).map(({ x, z }) => new THREE.Vector3(x, 0, z))
        robot.running = figure.walked ? robot.running : lengthOf(robot.path, robot.root.position) > FAR
      }
      robot.exact = false
      robot.nearest = Infinity
      robot.stuck = 0
      if (!figure.walked) robot.facing = figure.facing
      robot.pose = figure.pose
      if (figure.walked) this.rest(robot, target)
      robot.place = figure.place
    }
  }

  /** Jumps now, or when we land if that is soon. */
  jump() {
    const robot = this.robots.get(this.walker?.id ?? '')
    if (!robot) return
    const now = performance.now()
    const landed = robot.acting === 'Jump' ? robot.actsUntil : -Infinity
    if (now < landed) {
      this.again = landed - now < EARLY
      return
    }
    this.again = false
    if (this.held.size) this.boost = Math.min(HOPS, this.boost * (now - landed < LATE ? HOP : 1))
    this.react(this.walker!.id, 'Jump')
    this.jumped()
  }

  /** Shows a move once. */
  react(id: string, move: string) {
    const robot = this.robots.get(id)
    const clip = robot?.moves[move]?.getClip()
    if (!robot || !clip) return
    if (move === 'Jump' && robot.acting === move && performance.now() < robot.actsUntil) return // still in the air
    robot.acting = move
    robot.actsUntil = performance.now() + (move === 'Jump' ? clip.duration : Math.max(clip.duration, move === 'Dance' ? 4 : 1.4)) * 1000
    if (robot.move === move || robot.move === `${move} seated`) robot.moves[robot.move].reset().play()
  }

  /** The same move on a chair: only the arms and the head do it. */
  private seated(robot: Robot, move: string) {
    const [name, { Sit: sit, [move]: whole }] = [`${move} seated`, robot.moves]
    if (!sit || WHOLE_BODY.includes(move)) return robot.pose
    const isUpper = (track: THREE.KeyframeTrack) => /^(arm|hold|head)/.test(track.name)
    robot.moves[name] ??= robot.mixer!.clipAction(new THREE.AnimationClip(name, whole.getClip().duration, [
      ...whole.getClip().tracks.filter(isUpper), ...sit.getClip().tracks.filter((track) => !isUpper(track)),
    ]))
    return name
  }

  /** The person closest to us, if they are close. */
  nearest(): string | undefined {
    const me = this.robots.get(this.walker?.id ?? '')
    if (!me) return
    let [best, far]: [string | undefined, number] = [undefined, 4]
    for (const [id, robot] of this.robots) {
      const distance = robot.root.position.distanceTo(me.root.position)
      if (robot !== me && distance < far) [best, far] = [id, distance]
    }
    return best
  }

  /** Lets the keys move this person. */
  drive(walker: Walker) {
    this.walker = walker
  }

  /** Somebody else walks around. */
  walkTo(id: string, x: number, z: number, running: boolean) {
    const robot = this.robots.get(id)
    if (!robot) return
    this.moved(id, { x, z })
    robot.path = [new THREE.Vector3(x, 0, z)]
    robot.exact = true // they looked where they were going
    robot.speed = robot.root.position.distanceTo(robot.path[0]) / LAG
    robot.running = running
    robot.pose = 'Idle'
    this.rest(robot, robot.path[0])
  }

  /** Who is exactly on a sofa or a bench sits there. Everybody sees that from where they are. */
  private rest(robot: Robot, at: THREE.Vector3) {
    const seat = seatNear(this.plan, at, 0.03)
    if (!seat) return
    robot.pose = 'Sit'
    robot.facing = seat.facing
  }

  /** Somebody walked away from where they should have been. */
  private moved(id: string, { x, z }: Offset) {
    this.figures = this.figures.map((f) => (f.id === id ? { ...f, x, z, walked: true } : f))
  }

  private dress(robot: Robot, { avatar, color }: Figure) {
    const look = `${avatar}/${color}`
    if (robot.look === look) return
    robot.look = look
    void bodyOf(avatar, color).then(({ body, clips }) => {
      if (robot.look !== look) return // changed again already
      robot.root.clear()
      robot.root.add(body)
      body.position.y = robot.lift ?? 0
      robot.mixer = new THREE.AnimationMixer(body)
      robot.moves = Object.fromEntries(clips.map((clip) => [clip.name, robot.mixer!.clipAction(clip)]))
      robot.move = ''
    })
  }

  /** Whether somebody is in the way. Walking away from them is always possible. */
  private isTaken(robot: Robot, x: number, z: number) {
    const { x: fromX, z: fromZ } = robot.root.position
    return [...this.robots.values()].some((other) => {
      if (other === robot) return false
      const { x: ox, z: oz } = other.root.position
      const near = Math.hypot(x - ox, z - oz)
      return near < PERSON && near < Math.hypot(fromX - ox, fromZ - oz)
    })
  }

  /** Steps around whoever is in the way of somebody who walks by themselves. */
  private stepAround(robot: Robot, distance: number, delta: number) {
    const here = robot.root.position
    // Who gets no closer for a moment squeezes past everybody.
    const left = lengthOf(robot.path, here)
    if (left < robot.nearest - 0.1) { robot.nearest = left; if (robot.stuck < PATIENCE) robot.stuck = 0 } else robot.stuck += delta
    if (robot.stuck >= PATIENCE) return
    for (const other of this.robots.values()) {
      if (other === robot) continue
      const away = here.clone().sub(other.root.position).setY(0)
      const near = away.length()
      if (near >= PERSON) continue
      if (near < 0.01) away.set(1, 0, 0)
      else away.divideScalar(near)
      const aside = new THREE.Vector3(-away.z, 0, away.x).multiplyScalar(distance * 0.8) // both keep to the same side
      const next = here.clone().addScaledVector(away, Math.min(PERSON - near, distance * 1.2)).add(aside)
      if (isFree(this.plan, next)) here.copy(next)
      if (robot.path.length === 1 && !other.path.length && robot.path[0].distanceTo(other.root.position) < PERSON * 0.9) robot.path = [] // somebody stands there
    }
  }

  private driveStep(delta: number) {
    const { walker } = this
    const robot = walker && this.robots.get(walker.id)
    if (!robot) return
    const now = performance.now()
    let [ahead, right] = [0, 0]
    if (this.covered) this.held.clear()
    for (const code of this.held) { ahead += KEYS[code][0]; right += KEYS[code][1] }
    const landed = robot.acting === 'Jump' ? robot.actsUntil : -Infinity
    if (this.again && now >= landed) this.jump()
    else if (now > landed + LATE) this.boost = 1 + (this.boost - 1) * Math.exp((ahead || right ? -3 : -10) * delta)
    const here = robot.root.position
    if (ahead || right) this.followee = ''
    if (ahead || right || this.followee || !robot.path.length) this.heading = false
    if (this.heading) this.drove = now
    this.mark.visible = this.heading
    const leader = this.robots.get(this.followee)
    if (leader && now - this.planned > 250) {
      this.planned = now
      const { x, z } = leader.root.position
      const far = here.distanceTo(leader.root.position)
      robot.path = far < 2 ? [] : route(this.plan, here, { x: x + ((here.x - x) / far) * 1.6, z: z + ((here.z - z) / far) * 1.6 }).map((p) => new THREE.Vector3(p.x, 0, p.z))
      if (robot.path.length) { this.drove = now; this.settled = false; robot.pose = 'Idle' }
      robot.running = far > (robot.running ? 4 : 9)
      robot.nearest = Infinity
    }
    if (ahead || right) {
      robot.path = []
      robot.pose = 'Idle'
      robot.running = this.shift
      this.drove = now
      this.settled = false
      this.following = ''
      this.goal = undefined
      this.focused = undefined
      const look = this.controls.target.clone().sub(this.camera.position).setY(0).normalize()
      const step = new THREE.Vector3(look.x * ahead - look.z * right, 0, look.z * ahead + look.x * right).normalize()
      robot.facing = Math.atan2(step.x, step.z)
      const distance = DRIVE * (robot.running ? RUN : 1) * this.boost * delta
      const strides = Math.ceil(distance / STRIDE)
      step.multiplyScalar(distance / strides)
      const from = here.clone()
      const over = now < landed || !!lowAt(this.plan, here).length // in the air, or on a table
      const free = (x: number, z: number) => isFree(this.plan, { x, z }, over) && !this.isTaken(robot, x, z)
      for (let i = 0; i < strides; i++) {
        const stuck = !isFree(this.plan, here, over)
        // One direction at a time, to slide along walls and desks.
        if (stuck || free(here.x + step.x, here.z)) here.x += step.x
        if (stuck || free(here.x, here.z + step.z)) here.z += step.z
      }
      if (here.distanceTo(from) < distance / 4) this.boost = 1 // into a wall
    }
    if (this.settled && now - this.drove > SETTLE + 1000) return
    if (!this.goal) {
      const shift = here.clone().sub(this.controls.target).setY(0).multiplyScalar(1 - Math.exp(-3 * this.boost * delta))
      this.controls.target.add(shift)
      this.camera.position.add(shift)
    }
    const settled = now - this.drove > SETTLE
    if (this.settled || (robot.path.length && !leader && !this.heading) || (!settled && now - this.reported < REPORT)) return
    this.settled = settled
    const seated = settled && !leader && this.figures.some((f) => f.id === walker.id && !f.walked)
    if (seated) { // we got a seat while the keys had us
      this.showPeople(this.figures)
      return
    }
    if (settled && !leader && !spotAt(this.plan, here)) {
      if (besideDesk(this.plan, walker.desk(), here)) {
        walker.back()
        return
      }
      const seat = seatNear(this.plan, here, NEAR_SEAT)
      if (seat && !this.isTaken(robot, seat.x, seat.z)) {
        this.report = ''
        const area = areaAt(this.plan, seat)
        walker.rest(area, toOffset(this.plan, area, seat))
        return
      }
    }
    const area = areaAt(this.plan, here)
    const spot = spotAt(this.plan, here)?.id ?? ''
    const joined = spot && (robot.place === spot || (settled && !leader && walker.hasRoom(spot))) ? spot : ''
    const at = toOffset(this.plan, area, here)
    if (settled && joined) {
      this.report = ''
      walker.sit(joined)
      return
    }
    const report = JSON.stringify([area, at, joined])
    if (report === this.report) return
    this.report = report
    this.reported = now
    this.moved(walker.id, here)
    walker.walked(area, at, joined, robot.running)
  }

  /** We go to a place, wherever the keys took us or whomever we followed. */
  letGo() {
    const { walker } = this
    const robot = walker && this.robots.get(walker.id)
    if (robot && !this.settled) { // the last steps, in case we cannot go there
      const area = areaAt(this.plan, robot.root.position)
      const spot = spotAt(this.plan, robot.root.position)?.id ?? ''
      walker.walked(area, toOffset(this.plan, area, robot.root.position), robot.place === spot ? spot : '', false)
    }
    this.settled = true
    this.heading = false
    this.drove = -Infinity
    this.report = this.followee = ''
  }

  /** Shows where we are now: the faces at a meeting spot, else us and what is around, also while we go there. */
  follow(me: string, spot: string) {
    if (spot) this.focus(spot)
    else if (performance.now() - this.drove > SETTLE + 1000) this.following = me
  }

  /** Looks from another side, an eighth of the way around: 1 or -1. */
  turn(way: number) {
    const eighth = Math.PI / 4
    this.view.turn = (Math.round(this.view.turn / eighth) + way) * eighth
    this.turning = true
    if (this.focused !== undefined && this.goal) this.focus(this.focused || undefined)
  }

  /** From above, as usual, or from low; the next of them. */
  tilt() {
    this.view.tilt = TILTS.find((t) => t > this.view.tilt + 0.05) ?? TILTS[0]
    this.turning = true
  }

  /** Flies to somebody. */
  find(id: string, far = 16) {
    const at = this.robots.get(id)?.root.position
    if (!at) return
    this.focused = undefined
    this.goal = { at: at.clone(), far }
  }

  /** Flies to an area or meeting spot; without one, shows the whole building. */
  focus(place?: string) {
    this.following = ''
    this.focused = place ?? ''
    const spot = this.plan.spots.find((s) => s.id === place)
    const area = this.plan.areas.find((a) => a.kind !== 'hall' && a.id === areaOf(place ?? ''))
    let box = { x: 0, z: 0, w: 0, d: 0 }
    let low = 0 // how much further down in the picture
    if (spot && spot.size > 2) {
      box = { x: spot.x, z: spot.z, w: spot.r * 4, d: spot.r * 4 }
      low = -1.6 // the faces at the back are not under the top bar
    } else if (spot) {
      box = { x: spot.x, z: spot.z, w: 7, d: 6 }
      low = -0.8
    } else if (area) {
      box = { x: area.x, z: area.z, w: area.w + 1, d: area.d + 3.6 } // room for cards above the back row
      low = -1.1
    } else {
      const edges = (low: (a: Area) => number, high: (a: Area) => number) =>
        [Math.min(...this.plan.areas.map(low)), Math.max(...this.plan.areas.map(high))]
      const [left, right] = edges((a) => a.x - a.w / 2, (a) => a.x + a.w / 2)
      const [top, bottom] = edges((a) => a.z - a.d / 2, (a) => a.z + a.d / 2)
      box = { x: (left + right) / 2, z: (top + bottom) / 2, w: right - left, d: bottom - top }
      low = (bottom - top) * 0.045 // the buttons are below
    }
    // What is wide from the front is deep from the side.
    const [sin, cos] = [Math.sin(this.view.turn), Math.cos(this.view.turn)]
    const [w, d] = [Math.abs(box.w * cos) + Math.abs(box.d * sin), Math.abs(box.w * sin) + Math.abs(box.d * cos)]
    box = { x: box.x + low * sin, z: box.z + low * cos, w, d }
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    this.goal = {
      at: new THREE.Vector3(box.x, 0, box.z),
      far: Math.max(box.w / 2 / half / this.camera.aspect + box.d * 0.32, (box.d * 0.85) / 2 / half + box.d * 0.2),
    }
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.host
    if (!w || !h) return
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.max(1, Math.sqrt(MOST_PIXELS / (w * h))))) // a large window would be slow
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    if (this.focused !== undefined) this.focus(this.focused || undefined)
    this.renderer.render(this.scene, this.camera) // resizing cleared it, after this frame was drawn
  }

  private frame() {
    this.timer.update()
    const delta = Math.min(this.timer.getDelta(), 0.1)
    this.driveStep(delta)
    if (this.following) {
      const robot = this.robots.get(this.following)
      if (robot) this.find(this.following, 44)
      if (robot && !robot.path.length) this.following = ''
    }
    if (this.goal) {
      const eye = new THREE.Vector3().setFromSphericalCoords(this.goal.far, this.view.tilt, this.view.turn).add(this.goal.at)
      const blend = this.camera.position.lengthSq() === 0 ? 1 : 1 - Math.exp(-4 * delta)
      this.camera.position.lerp(eye, blend)
      this.controls.target.lerp(this.goal.at, blend)
      if (this.camera.position.distanceTo(eye) < 0.02) this.goal = undefined
    } else if (this.turning) {
      const now = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target))
      const turn = THREE.MathUtils.euclideanModulo(this.view.turn - now.theta + Math.PI, Math.PI * 2) - Math.PI
      const tilt = this.view.tilt - now.phi
      const blend = 1 - Math.exp(-7 * delta)
      now.theta += turn * blend
      now.phi += tilt * blend
      this.camera.position.setFromSpherical(now).add(this.controls.target)
      this.turning = Math.hypot(turn, tilt) > 0.002
    }
    this.zoomStep(delta)
    this.renderer.shadowMap.autoUpdate = this.far === undefined // they take a third of the time, and nobody sees it meanwhile
    this.controls.update()
    this.turnWords()

    this.desks.frame(delta)
    for (const robot of this.robots.values()) {
      const { root, path } = robot
      let facing = robot.facing
      const walking = path.length > 0 || (this.held.size > 0 && robot === this.robots.get(this.walker?.id ?? ''))
      const speed = robot.exact ? robot.speed : WALK * (robot.running ? RUN : 1)
      let left = speed * delta
      while (path.length && left > 0) {
        const step = path[0].clone().sub(root.position)
        const distance = step.length()
        if (distance > 0.01) facing = Math.atan2(step.x, step.z)
        if (distance <= left) { root.position.copy(path.shift()!); left -= distance } else { root.position.addScaledVector(step, left / distance); left = 0 }
      }
      if (path.length && !robot.exact) this.stepAround(robot, speed * delta, delta)
      const turn = THREE.MathUtils.euclideanModulo(facing - root.rotation.y + Math.PI, Math.PI * 2) - Math.PI
      root.rotation.y += turn * (1 - Math.exp(-12 * delta))
      const acting = performance.now() < robot.actsUntil && robot.moves[robot.acting] && (!walking || robot.acting === 'Jump')
      let move = acting ? (!walking && robot.pose.startsWith('Sit') ? this.seated(robot, robot.acting) : robot.acting) : walking ? (robot.running ? 'Run' : 'Walk') : robot.pose
      if (!robot.moves[move]) move = INSTEAD[move] ?? move
      // At a desk that moves they get up or sit down as fast as it does, with their hands on it.
      const under = this.desks.under(root.position)
      // On a table, a sofa or a wall that they jumped onto. In the air they are up before they get there.
      const jumping = acting && robot.acting === 'Jump'
      const tops = robot.pose === 'Idle' ? lowAt(this.plan, root.position, jumping ? 0.6 : 0.1).map((o) => ('r' in o ? o.top! : this.desks.topOf(o.id) ?? 0)) : []
      const high = Math.max(under?.high ?? 0, ...tops)
      const most = delta * (tops.length || (robot.lift ?? 0) > 0.3 ? 6 : 1)
      robot.lift = robot.lift === undefined ? high : robot.lift + Math.max(-most, Math.min(most, high - robot.lift))
      if (root.children[0]) root.children[0].position.y = robot.lift
      const other = under?.moves && !walking && !acting ? robot.moves[GETS_UP[move] ?? ''] : undefined
      if (other && robot.moves[move]) {
        if (robot.move !== move && robot.moves[robot.move] !== other) robot.moves[robot.move]?.fadeOut(0.2)
        robot.move = move
        robot.gliding = true
        const seated = move.startsWith('Sit') ? 1 - under!.up : under!.up
        for (const [action, weight] of [[robot.moves[move], seated], [other, 1 - seated]] as const) {
          action.enabled = true
          action.setEffectiveTimeScale(1).setEffectiveWeight(weight).play()
        }
      } else if (robot.gliding) {
        robot.gliding = false
        robot.moves[GETS_UP[robot.move] ?? '']?.stop()
        robot.moves[robot.move]?.setEffectiveWeight(1)
      }
      if (move !== robot.move && robot.moves[move]) {
        robot.moves[robot.move]?.fadeOut(0.2)
        robot.moves[move].reset().fadeIn(robot.move ? 0.2 : 0).play()
        robot.move = move
      }
      if (!this.covered) robot.mixer?.update(delta)
    }
    if (this.covered) return
    this.centerpiece?.frame(delta)
    for (const board of this.boards) board.getObjectByName('display')?.quaternion.copy(this.camera.quaternion)
    this.renderer.render(this.scene, this.camera)
    this.placeCards()
  }

  /** The words on the ground are for whoever looks at them. Around a meeting spot they come along; others only turn over. */
  private turnWords() {
    const turn = this.controls.getAzimuthalAngle()
    if (Math.abs(turn - this.lettered) < 0.002) return
    this.lettered = turn
    const over = Math.abs(turn) > Math.PI / 2 ? Math.PI : 0
    for (const { rotation, position, userData: { word, around } } of [...this.building.children, ...this.signs.children]) {
      if (!word) continue
      rotation.z = around ? turn : over
      if (around) Object.assign(position, { x: around.x + Math.sin(turn) * around.w, z: around.z + Math.cos(turn) * around.d })
    }
  }

  private placeCards() {
    const { clientWidth: w, clientHeight: h } = this.host
    const scale = h / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    const at = new THREE.Vector3()
    for (const [id, pin] of this.pins) {
      const spot = this.plan.spots.find((s) => s.id === id)
      if (!spot) continue
      at.set(spot.x, 3.6, spot.z).project(this.camera)
      pin.style.visibility = at.z < 1 ? 'visible' : 'hidden'
      pin.style.zIndex = '101' // over every card, to join also when people are in front of it
      pin.style.transform = `translate(${((at.x + 1) / 2) * w}px, ${((1 - at.y) / 2) * h}px) translate(-50%, -100%)`
    }
    for (const [id, card] of this.cards) {
      const robot = this.robots.get(id)
      if (!robot) { card.style.visibility = 'hidden'; continue }
      at.copy(robot.root.position).setY(1.95 + (robot.lift ?? 0))
      const far = at.distanceTo(this.camera.position)
      at.project(this.camera)
      card.style.visibility = at.z < 1 ? 'visible' : 'hidden'
      card.style.transform = `translate(${((at.x + 1) / 2) * w}px, ${((1 - at.y) / 2) * h}px) translate(-50%, -100%)`
      card.style.zIndex = String(Math.round((1 - far / 200) * 100))
      card.style.setProperty('--width', `${Math.round(Math.min(260, Math.max(64, (scale / far) * 2.25)))}px`)
    }
  }
}
