import * as THREE from 'three'
import type { Path, Rect } from './scenery'

// The furniture was made in Blender; see ../../map. Every kind is drawn at once, however many there are.
export type Placed = { kind: string; x: number; z: number; y?: number; turn: number; size: number; color?: string }

const files = import.meta.glob('./props/*.glb', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const FLAT = ['meadow'] // no shadow

/** A model as one or two shapes, so it takes one or two pictures: what gets the colour of its area, and the rest. */
type Model = { shape: THREE.BufferGeometry; tinted: boolean }[]
const loaded = new Map<string, Promise<Model>>()

function load(kind: string) {
  let model = loaded.get(kind)
  if (!model) loaded.set(kind, model = read(kind))
  return model
}

async function read(kind: string): Promise<Model> {
  const [{ GLTFLoader }, { mergeGeometries }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/utils/BufferGeometryUtils.js')])
  const { scene } = await new GLTFLoader().loadAsync(files[`./props/${kind}.glb`])
  const parts: Model = []
  scene.updateMatrixWorld(true)
  scene.traverse((o) => {
    const part = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
    if (!part.isMesh) return
    const shape = part.geometry.applyMatrix4(part.matrixWorld)
    const tinted = part.material.name === 'Shell'
    const { r, g, b } = tinted ? new THREE.Color(0xffffff) : part.material.color
    const colors = new Float32Array(shape.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) colors.set([r, g, b], i)
    shape.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    parts.push({ shape, tinted })
  })
  return [false, true].flatMap((tinted) => {
    const these = parts.filter((p) => p.tinted === tinted).map((p) => p.shape)
    return these.length ? { shape: mergeGeometries(these), tinted } : []
  })
}

// Two that are the same: one that is used with and without colors of its own is prepared again for every picture.
const [plain, tintable] = [0, 1].map(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 }))

const matrixOf = ({ x, y = 0, z, turn, size }: Placed) => new THREE.Matrix4().makeRotationY(turn).scale(new THREE.Vector3(size, size, size)).setPosition(x, y, z)

/** Moves some of what `furnish` put there to where it is now. */
export function replace(group: THREE.Group, these: Set<Placed>) {
  for (const all of group.children as THREE.InstancedMesh[]) {
    (all.userData.placed as Placed[]).forEach((p, n) => {
      if (!these.has(p)) return
      all.setMatrixAt(n, matrixOf(p))
      all.instanceMatrix.needsUpdate = true
    })
  }
}

/** Puts these in the group, instead of what was there. */
export async function furnish(group: THREE.Group, placed: Placed[]) {
  const turn = group.userData.turn = (group.userData.turn ?? 0) + 1
  const kinds = [...new Set(placed.map((p) => p.kind))]
  const models = await Promise.all(kinds.map(load))
  if (group.userData.turn !== turn) return // there are newer ones
  for (const old of group.children as THREE.InstancedMesh[]) old.dispose()
  group.clear()
  const color = new THREE.Color()
  kinds.forEach((kind, i) => {
    const these = placed.filter((p) => p.kind === kind)
    for (const { shape, tinted } of models[i]) {
      const all = new THREE.InstancedMesh(shape, tinted ? tintable : plain, these.length)
      all.castShadow = !FLAT.includes(kind)
      all.receiveShadow = true
      all.userData.placed = these
      these.forEach((p, n) => {
        all.setMatrixAt(n, matrixOf(p))
        if (tinted) all.setColorAt(n, color.set(p.color ?? 0xfaf7f0))
      })
      group.add(all)
    }
  })
}

const flat = (shape: THREE.Shape, height: number, color: THREE.ColorRepresentation, y: number) => {
  const geometry = height > 0.01 ? new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 10 }) : new THREE.ShapeGeometry(shape, 10)
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.9 }))
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = y - height
  mesh.receiveShadow = true
  return mesh
}

/** A floor with round corners; `y` is its top. */
export function slab({ x, z, w, d }: Rect, corner: number, height: number, color: THREE.ColorRepresentation, y: number) {
  const [r, a, b] = [Math.min(corner, w / 2, d / 2), w / 2, d / 2]
  const shape = new THREE.Shape()
  shape.moveTo(-a + r, -b).lineTo(a - r, -b).quadraticCurveTo(a, -b, a, -b + r).lineTo(a, b - r).quadraticCurveTo(a, b, a - r, b)
    .lineTo(-a + r, b).quadraticCurveTo(-a, b, -a, b - r).lineTo(-a, -b + r).quadraticCurveTo(-a, -b, -a + r, -b)
  const mesh = flat(shape, height, color, y)
  mesh.position.x = x
  mesh.position.z = z
  return mesh
}

/** A path with round ends and bends. */
export function ribbon({ points, w }: Path, color: THREE.ColorRepresentation, y: number) {
  const line = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p.x, 0, p.z)), false, 'centripetal').getSpacedPoints(points.length * 12)
  const at: number[] = []
  const faces: number[] = []
  line.forEach((p, i) => {
    const along = (line[i + 1] ?? p).clone().sub(line[i - 1] ?? p).normalize().multiplyScalar(w / 2)
    at.push(p.x + along.z, 0, p.z - along.x, p.x - along.z, 0, p.z + along.x)
    if (i) faces.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2)
  })
  for (const end of [line[0], line[line.length - 1]]) {
    const middle = at.length / 3
    at.push(end.x, 0, end.z)
    for (let i = 0; i <= 48; i++) {
      const angle = (i / 48) * Math.PI * 2
      at.push(end.x + (Math.cos(angle) * w) / 2, 0, end.z + (Math.sin(angle) * w) / 2)
      if (i) faces.push(middle, middle + i + 1, middle + i)
    }
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setIndex(faces)
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(at.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide }))
  mesh.position.y = y
  mesh.receiveShadow = true
  return mesh
}

const [CREAM, TERRA, AQUA, COBALT, GOLD, LINE] = ['#f7eedb', '#c8694a', '#3fa7a0', '#2f62a8', '#e0a93b', '#e2cfa8']

/** Draws a pattern, once. */
const drawn = new Map<string, THREE.CanvasTexture>()
function picture(name: string, size: number, draw: (c: CanvasRenderingContext2D) => void) {
  let texture = drawn.get(name)
  if (!texture) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    draw(canvas.getContext('2d')!)
    drawn.set(name, texture = new THREE.CanvasTexture(canvas))
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 8
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  }
  return texture.clone() // the picture is shared, and each can be thrown away
}
function diamond(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  c.fillStyle = color
  c.beginPath()
  c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y)
  c.fill()
}
const PATTERNS = {
  // Pale tiles, with a small coloured one where their corners meet.
  walk: (c: CanvasRenderingContext2D) => {
    c.fillStyle = '#eddcb9'
    c.fillRect(0, 0, 256, 256)
    c.strokeStyle = LINE
    c.lineWidth = 4
    for (const n of [0, 128, 256]) for (const [x1, y1, x2, y2] of [[n, 0, n, 256], [0, n, 256, n]]) { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke() }
    for (const x of [0, 128, 256]) for (const y of [0, 128, 256]) diamond(c, x, y, 24, (x + y) % 256 ? AQUA : TERRA)
  },
  alcove: (c: CanvasRenderingContext2D) => {
    c.fillStyle = CREAM
    c.fillRect(0, 0, 256, 256)
    for (const [x, y, color] of [[128, 128, COBALT], [0, 0, AQUA], [256, 0, AQUA], [0, 256, AQUA], [256, 256, AQUA]] as const) { diamond(c, x, y, 112, color); diamond(c, x, y, 78, CREAM); diamond(c, x, y, 54, color === COBALT ? AQUA : COBALT); diamond(c, x, y, 22, GOLD) }
    for (const [x, y] of [[128, 0], [0, 128], [128, 256], [256, 128]]) diamond(c, x, y, 13, TERRA)
  },
}

/** Floors with the same tiles, `size` wide until they repeat. */
export function tiled(rects: Rect[], pattern: keyof typeof PATTERNS, size: number, y: number) {
  const [at, uv]: number[][] = [[], []]
  for (const { x, z, w, d } of rects) for (const [sx, sz] of [[-1, -1], [-1, 1], [1, 1], [-1, -1], [1, 1], [1, -1]]) {
    const [px, pz] = [x + (sx * w) / 2, z + (sz * d) / 2]
    at.push(px, y, pz)
    uv.push((pattern === 'walk' ? px : px - x) / size, (pattern === 'walk' ? pz : pz - z) / size)
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(at.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: picture(pattern, 256, PATTERNS[pattern]), roughness: 0.7 }))
  mesh.receiveShadow = true
  return mesh
}

/** The floor around the fountain: rings of tiles like the petals of a flower. */
export function plaza(r: number, y: number) {
  const map = picture('plaza', 1024, (c) => {
    c.translate(512, 512)
    const round = (r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill() }
    const petals = (count: number, out: number, long: number, wide: number, color: string, shift = 0) => {
      c.fillStyle = color
      for (let i = 0; i < count; i++) {
        c.save()
        c.rotate(((i + shift) / count) * Math.PI * 2)
        c.beginPath()
        c.moveTo(0, -out - long / 2); c.quadraticCurveTo(wide, -out, 0, -out + long / 2); c.quadraticCurveTo(-wide, -out, 0, -out - long / 2)
        c.fill()
        c.restore()
      }
    }
    round(512, TERRA); round(496, CREAM)
    petals(48, 470, 38, 22, COBALT); round(444, AQUA); round(434, CREAM)
    petals(24, 385, 92, 62, AQUA); petals(24, 385, 48, 30, CREAM); petals(24, 385, 24, 14, GOLD)
    petals(24, 402, 60, 26, COBALT, 0.5); petals(24, 350, 34, 20, TERRA, 0.5)
    round(328, COBALT); round(318, CREAM); petals(32, 298, 34, 24, TERRA)
  })
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(r, 72), new THREE.MeshStandardMaterial({ map, roughness: 0.7 }))
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = y
  mesh.receiveShadow = true
  return mesh
}

/** These as one mesh for each colour. */
export function together(meshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[]) {
  const byLook = new Map<string, typeof meshes>()
  for (const mesh of meshes) {
    const look = `${mesh.material.color.getHex()} ${mesh.material.side}`
    byLook.set(look, [...(byLook.get(look) ?? []), mesh])
  }
  return [...byLook.values()].map((these) => {
    const [at, normals]: number[][] = [[], []]
    for (const mesh of these) {
      mesh.updateMatrix()
      const { position, normal } = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry).applyMatrix4(mesh.matrix).attributes
      for (let i = 0; i < position.array.length; i++) { at.push(position.array[i]); normals.push(normal.array[i]) }
    }
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    const all = new THREE.Mesh(geometry, these[0].material)
    all.receiveShadow = true
    return all
  })
}
