import type * as THREE from 'three'

// Every model in ./avatars can be picked; a picture with the same name shows the face.
const named = (files: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split('/').pop()!.replace(/\.\w+$/, ''), url as string]))

export const models = named(import.meta.glob('./avatars/*.glb', { eager: true, query: '?url', import: 'default' }))
export const faces = named(import.meta.glob('./avatars/*.png', { eager: true, query: '?url', import: 'default' }))
export const AVATARS = Object.keys(models).sort()

export const COLORS = ['5b9bd0', 'b5483a', '7f9648', '8a6bb0', 'e0a93b', '3f9a93', 'd4879c', '34507a', 'c9783a', '8c8371']

type Look = { id: string; avatar: string; color: string }
const number = (id: string) => [...id].reduce((sum, c) => sum + c.charCodeAt(0), 0)

/** What everybody looks like. Who chose no color gets one that nobody else with the same avatar has. */
export function looksOf(people: Look[]): Map<string, { avatar: string; color: string }> {
  const looks = new Map(people.map((p) => [p.id, { avatar: AVATARS.includes(p.avatar) ? p.avatar : AVATARS[number(p.id) % AVATARS.length], color: p.color }]))
  for (const { id } of [...people].sort((a, b) => a.id.localeCompare(b.id))) {
    const look = looks.get(id)!
    if (look.color) continue
    const taken = new Set([...looks.values()].filter((l) => l.avatar === look.avatar).map((l) => l.color))
    const from = number(id) % COLORS.length
    const choices = [...COLORS.slice(from), ...COLORS.slice(0, from)]
    look.color = choices.find((color) => !taken.has(color)) ?? choices[0]
  }
  return looks
}

type Body = { body: THREE.Object3D; clips: THREE.AnimationClip[] }
const bodies = new Map<string, Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>>()

/** A copy of a model with clothes in a color, and how it can move. */
export async function bodyOf(avatar: string, color: string): Promise<Body> {
  const { clone } = await import('three/addons/utils/SkeletonUtils.js')
  if (!bodies.has(avatar)) {
    bodies.set(avatar, import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => new GLTFLoader().loadAsync(models[avatar])))
  }
  const { scene, animations } = await bodies.get(avatar)!
  const body = clone(scene)
  body.traverse((o) => {
    const mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.frustumCulled = false // it moves out of the box it was made in
    if (mesh.material.name !== 'Shell') return
    mesh.material = mesh.material.clone()
    mesh.material.color.set(`#${color}`)
  })
  return { body, clips: animations }
}
