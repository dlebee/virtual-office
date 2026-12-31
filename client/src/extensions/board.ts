import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Offset } from '../types'
import { changeColor, dollars, percent, trend, type Row } from './markets'

export function boardAt(id: string, position: Offset, name: string, rows: Row[], lines?: string[], preview = false) {
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 198 + Math.max(lines?.length ?? rows.length, 1) * 192
  const c = canvas.getContext('2d')!
  const ink = '#193b39'
  const mint = '#b9edc9'
  const label = (text: string, x: number, y: number, size: number, color = ink, width = 900) => {
    c.fillStyle = color
    c.font = 'bold ' + size + 'px system-ui'
    c.fillText(text, x, y, width)
  }
  c.fillStyle = '#fffaec'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.fillStyle = mint
  c.fillRect(0, 0, 960, 100)
  label('🦎  ' + name, 28, 68, 54, ink, 660)
  if (lines) {
    lines.forEach((line, i) => label(line, 38, 210 + i * 192, 70, ink, 880))
  } else {
    label('CoinGecko', 718, 65, 36)
    for (const [i, title] of ['Token · USD', 'Venue', '24h', '7d'].entries()) label(title, [32, 303, 528, 755][i], 160, 36, '#687768')
    if (!rows.length) label('Click to add a token  +', 32, 257, 48)
    rows.forEach((row, i) => {
      const y = 188 + 192 * i
      c.fillStyle = i % 2 ? '#fff7e2' : '#eff3de'
      c.fillRect(0, y, 960, 192)
      label(row.symbol, 32, y + 80, 49, ink, 248)
      label(dollars(row.price), 32, y + 137, 38, ink, 248)
      ;[row.dex, row.cex].forEach((venue, j) => {
        const baseline = y + 59 + j * 94
        label(j ? 'CEX' : 'DEX', 303, baseline, 39, j ? '#80519d' : '#2e7093')
        ;[venue.day, venue.week].forEach((n, k) => {
          const x = 477 + 227 * k
          label(percent(n), x, baseline - 12, 41, changeColor(n), 207)
          const path = trend(venue, k ? 168 : 24)
          if (!path) return
          c.save()
          c.translate(x, baseline - 3)
          c.strokeStyle = changeColor(n)
          c.lineWidth = 6
          c.lineJoin = 'round'
          c.stroke(new Path2D(path))
          c.restore()
        })
      })
    })
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  const group = new THREE.Group()
  group.name = 'display'
  const w = 7.6, h = w * canvas.height / canvas.width
  const frame = new THREE.Mesh(new RoundedBoxGeometry(w + 0.32, h + 0.32, 0.28, 3, 0.14), new THREE.MeshStandardMaterial({ color: ink }))
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture }))
  face.position.z = 0.15
  group.add(frame, face)
  // Two little eyes peer over the bezel.
  for (const side of [-1, 1]) {
    for (const [r, z, color] of [[0.22, 0, mint], [0.15, 0.11, '#ffffff'], [0.08, 0.22, ink]] as const) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshStandardMaterial({ color }))
      eye.position.set(side * 0.29, h / 2 + 0.15, z)
      group.add(eye)
    }
  }
  const stand = new THREE.Group()
  stand.userData.place = 'board/' + id
  stand.position.set(position.x, 0, position.z)
  group.position.y = h * 0.72 + 1.95
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, group.position.y), new THREE.MeshStandardMaterial({ color: ink }))
  post.position.y = group.position.y / 2
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.56, 0.24, 32), new THREE.MeshStandardMaterial({ color: 0x469579 }))
  base.position.y = 0.16
  stand.add(base, post, group)
  if (preview) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.81, 48), new THREE.MeshBasicMaterial({ color: 0xffce44 }))
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.09
    stand.add(ring)
  }
  return stand
}
