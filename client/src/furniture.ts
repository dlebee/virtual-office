import * as THREE from 'three'
import type { Path, Rect, Round } from './scenery'

// The furniture was made in Blender; see ../../map. Every kind is drawn at once, however many there are.
export type Placed = { kind: string; x: number; z: number; y?: number; turn: number; size: number; color?: string }

const files = import.meta.glob('./props/*.glb', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
export const hasModel = (kind: string) => `./props/${kind}.glb` in files
const FLAT = ['rug', 'meadow', 'lilies'] // no shadow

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

/** Puts these in the group, instead of what was there. */
export async function furnish(group: THREE.Group, placed: Placed[]) {
  const turn = group.userData.turn = (group.userData.turn ?? 0) + 1
  const kinds = [...new Set(placed.map((p) => p.kind))]
  const models = await Promise.all(kinds.map(load))
  if (group.userData.turn !== turn) return // there are newer ones
  for (const old of group.children as THREE.InstancedMesh[]) old.dispose()
  group.clear()
  const [up, spin, matrix, color] = [new THREE.Vector3(0, 1, 0), new THREE.Quaternion(), new THREE.Matrix4(), new THREE.Color()]
  kinds.forEach((kind, i) => {
    const these = placed.filter((p) => p.kind === kind)
    for (const { shape, tinted } of models[i]) {
      const all = new THREE.InstancedMesh(shape, tinted ? tintable : plain, these.length)
      all.castShadow = !FLAT.includes(kind)
      all.receiveShadow = true
      these.forEach((p, n) => {
        all.setMatrixAt(n, matrix.compose(new THREE.Vector3(p.x, p.y ?? 0, p.z), spin.setFromAxisAngle(up, p.turn), new THREE.Vector3(p.size, p.size, p.size)))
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

/** Something round, but not quite, like a lawn. Each has a shape of its own, but never reaches further than `r`. */
export function blob({ x, z, r }: Round, color: THREE.ColorRepresentation, y: number, wild = 1) {
  const shift = x * 1.7 + z * 2.3
  const points = Array.from({ length: 14 }, (_, i) => {
    const angle = (i / 14) * Math.PI * 2
    const out = r * (1 - 0.13 * wild * (1 + 0.5 * Math.sin(angle * 2 + shift) + 0.3 * Math.sin(angle * 3 + shift * 2.1) + 0.2 * Math.sin(angle * 5 + shift * 0.7)))
    return new THREE.Vector3(Math.cos(angle) * out, Math.sin(angle) * out, 0)
  })
  const mesh = flat(new THREE.Shape(new THREE.CatmullRomCurve3(points, true).getPoints(70).map((p) => new THREE.Vector2(p.x, p.y))), 0, color, y)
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
