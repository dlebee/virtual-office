import * as THREE from 'three'
import type { Rect, Round } from './scenery'

// The furniture was made in Blender; see ../../map. Every kind is drawn at once, however many there are.
export type Placed = { kind: string; x: number; z: number; y?: number; turn: number; size: number; color?: string }

const files = import.meta.glob('./props/*.glb', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const loaded = new Map<string, Promise<THREE.Group>>()
export const hasModel = (kind: string) => `./props/${kind}.glb` in files

function load(kind: string) {
  let model = loaded.get(kind)
  if (!model) {
    model = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => (await new GLTFLoader().loadAsync(files[`./props/${kind}.glb`])).scene)
    loaded.set(kind, model)
  }
  return model
}

/** Puts these in the group, instead of what was there. */
export async function furnish(group: THREE.Group, placed: Placed[]) {
  const turn = group.userData.turn = (group.userData.turn ?? 0) + 1
  const kinds = [...new Set(placed.map((p) => p.kind))]
  const models = await Promise.all(kinds.map(load))
  if (group.userData.turn !== turn) return // there are newer ones
  for (const old of group.children as THREE.InstancedMesh[]) old.dispose()
  group.clear()
  kinds.forEach((kind, i) => {
    const these = placed.filter((p) => p.kind === kind)
    models[i].updateMatrixWorld(true)
    models[i].traverse((o) => {
      const part = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
      if (!part.isMesh) return
      const tinted = part.material.name === 'Shell'
      const material = tinted ? part.material.clone() : part.material
      if (tinted) material.color.set(0xffffff)
      const all = new THREE.InstancedMesh(part.geometry, material, these.length)
      all.castShadow = all.receiveShadow = true
      const spin = new THREE.Quaternion()
      these.forEach(({ x, y = 0, z, turn, size, color }, n) => {
        spin.setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn)
        all.setMatrixAt(n, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), spin, new THREE.Vector3(size, size, size)).multiply(part.matrixWorld))
        if (tinted) all.setColorAt(n, new THREE.Color(color ?? 0xfaf7f0))
      })
      group.add(all)
    })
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

/** Something round, but not quite, like a lawn. */
export function blob({ x, z, r }: Round, color: THREE.ColorRepresentation, y: number) {
  const points = Array.from({ length: 9 }, (_, i) => {
    const angle = (i / 9) * Math.PI * 2
    const out = r * (0.93 + 0.1 * Math.sin(i * 2.4 + x))
    return new THREE.Vector2(Math.cos(angle) * out, Math.sin(angle) * out)
  })
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p.x, p.y, 0)), true)
  const mesh = flat(new THREE.Shape(curve.getPoints(60).map((p) => new THREE.Vector2(p.x, p.y))), 0, color, y)
  mesh.position.x = x
  mesh.position.z = z
  return mesh
}
