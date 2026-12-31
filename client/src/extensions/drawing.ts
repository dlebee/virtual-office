import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Offset } from '../types'

// A plugin draws itself with one shape per line, see BOARDS.md. This is all that it can do: no pictures, links or code.
const SHAPES = 800
const FAR = 9 // how far from where it stands a shape can be
const TALL = 16

/** How many numbers each word takes. A color comes after them, and then the words of a text. */
const NUMBERS: Record<string, number> = { box: 6, cylinder: 6, sphere: 4, disc: 4, plate: 6, hand: 7, text: 6, digits: 6 }

function writing(words: string, size: number, align: number, most: number, color: string, digits: boolean) {
  const canvas = document.createElement('canvas')
  const c = canvas.getContext('2d')!
  const font = 'bold 96px ' + (digits ? 'ui-monospace, Menlo, Consolas, monospace' : 'system-ui')
  c.font = font
  const width = Math.max(1, Math.ceil(c.measureText(words).width))
  canvas.width = Math.min(2048, width + 8)
  canvas.height = 128
  c.font = font
  c.fillStyle = color
  c.textBaseline = 'middle'
  c.fillText(words, 4, 66, canvas.width - 8)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  const high = size * 128 / 96
  const wide = Math.min(most, high * canvas.width / canvas.height)
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wide, high), new THREE.MeshBasicMaterial({ map, transparent: true }))
  mesh.position.x = (0.5 - align / 2) * wide // 0 begins there, 1 is in the middle, 2 ends there
  return mesh
}

function plate(w: number, h: number, corner: number) {
  const [x, y, r] = [w / 2, h / 2, Math.min(corner, w / 2, h / 2)]
  const shape = new THREE.Shape()
  shape.moveTo(-x + r, -y).lineTo(x - r, -y).quadraticCurveTo(x, -y, x, -y + r).lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y)
    .lineTo(-x + r, y).quadraticCurveTo(-x, y, -x, y - r).lineTo(-x, -y + r).quadraticCurveTo(-x, -y, -x + r, -y)
  return new THREE.ShapeGeometry(shape)
}

/** Builds what a plugin drew, where the office lets it stand. */
export function drawingAt(id: string, position: Offset, drawing: string, preview = false) {
  const stand = new THREE.Group()
  stand.userData.place = 'board/' + id
  stand.position.set(position.x, 0, position.z)
  let [group, base] = [stand, 0]
  let alike = new Map<string, THREE.BufferGeometry[]>() // of one color, to draw them at once
  const finish = () => {
    for (const [key, these] of alike) {
      const [flat, color] = key.split(' ')
      group.add(new THREE.Mesh(mergeGeometries(these), flat ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.2 })))
      for (const one of these) one.dispose()
    }
    alike = new Map()
  }
  for (const line of drawing.split('\n').slice(0, SHAPES)) {
    const [what, ...rest] = line.split(' ')
    if (what === 'face' && group === stand) { // from here on it turns to whoever looks, around this height
      finish()
      base = THREE.MathUtils.clamp(Number(rest[0]) || 0, 0, TALL)
      group = new THREE.Group()
      group.name = 'display'
      group.position.y = base
      stand.add(group)
      continue
    }
    const count = NUMBERS[what]
    if (!count) continue
    const n = rest.slice(0, count).map(Number)
    const color = rest[count]
    if (n.length < count || !n.every((v) => Math.abs(v) <= TALL) || !/^#[0-9a-f]{6}$/i.test(color ?? '')) continue
    const [x, y, z, a, b, d, e] = n
    if (Math.abs(x) > FAR || Math.abs(z) > FAR || y < 0) continue
    const size = Math.abs
    let geometry: THREE.BufferGeometry
    if (what === 'text' || what === 'digits') {
      const mesh = writing(rest.slice(count + 1).join(' ').slice(0, 80), size(a), b, size(d), color, what === 'digits')
      mesh.position.add(new THREE.Vector3(x, y - base, z))
      group.add(mesh)
      continue
    } else if (what === 'box') geometry = new THREE.BoxGeometry(size(a), size(b), size(d))
    else if (what === 'cylinder') { // up, or with 1 to the side, or with 2 to the front
      geometry = new THREE.CylinderGeometry(size(a), size(a), size(b), 32)
      if (d === 1) geometry.rotateZ(Math.PI / 2)
      if (d === 2) geometry.rotateX(Math.PI / 2)
    } else if (what === 'sphere') geometry = new THREE.SphereGeometry(size(a), 16, 12)
    else if (what === 'disc') geometry = new THREE.CircleGeometry(size(a), 48)
    else if (what === 'plate') geometry = plate(size(a), size(b), size(d))
    else { // a hand of a clock: which part of a turn, from where to where, how thick
      geometry = new THREE.PlaneGeometry(size(e), size(d - b))
      geometry.translate(0, (b + d) / 2, 0)
      geometry.rotateZ(-a * Math.PI * 2)
    }
    geometry.translate(x, y - base, z)
    const key = (['disc', 'plate', 'hand'].includes(what) ? 'flat ' : ' ') + color
    alike.set(key, [...(alike.get(key) ?? []), geometry])
  }
  finish()
  if (preview) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.81, 48), new THREE.MeshBasicMaterial({ color: 0xffce44 }))
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.09
    stand.add(ring)
  }
  return stand
}
