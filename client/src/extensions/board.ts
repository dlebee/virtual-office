import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Offset } from '../types'
import type { Clock } from './clock'
import { changeColor, dollars, lineColors, lines, moved, signed, type Row } from './markets'

export function boardAt(id: string, position: Offset, name: string, rows: Row[], texts?: string[], preview = false, clocks?: Clock[]) {
  const canvas = document.createElement('canvas')
  canvas.width = 960
  const small = (clocks?.length ?? 0) > 3 ? 0.62 : 1 // many clocks are smaller, so the board does not become a tower
  canvas.height = clocks ? 100 + Math.max(clocks.length, 1) * 230 * small : 198 + Math.max(texts?.length ?? rows.length, 1) * 192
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
  label((clocks ? '🕐  ' : '🦎  ') + name, 28, 68, 54, ink, 660)
  if (clocks) {
    clocks.forEach((clock, i) => {
      c.save()
      c.translate(0, 100 + i * 230 * small)
      c.scale(small, small)
      const wide = 960 / small
      c.fillStyle = i % 2 ? '#fff7e2' : '#eff3de'
      c.fillRect(0, 0, wide, 230)
      const hand = (turn: number, long: number, width: number) => {
        c.lineWidth = width
        c.beginPath()
        c.moveTo(132, 115)
        c.lineTo(132 + Math.sin(turn * Math.PI * 2) * long, 115 - Math.cos(turn * Math.PI * 2) * long)
        c.stroke()
      }
      c.strokeStyle = ink
      c.lineCap = 'round'
      c.lineWidth = 9
      c.fillStyle = '#ffffff'
      c.beginPath()
      c.arc(132, 115, 88, 0, Math.PI * 2)
      c.fill()
      c.stroke()
      if (clock.minute !== undefined) {
        hand(clock.minute / 720, 44, 13)
        hand(clock.minute / 60, 66, 8)
      }
      label(clock.name, 268, 104, 62, ink, wide - 690)
      label(clock.day, 268, 158, 32, '#687768', wide - 680)
      label(clock.time, wide - 394, 146, 88, ink, 366)
      c.restore()
    })
  } else if (texts) {
    texts.forEach((text, i) => label(text, 38, 210 + i * 192, 70, ink, 880))
  } else {
    for (const [text, x, color] of [['Exchange', 610, lineColors.cex], ['DEX', 842, lineColors.dex]] as const) {
      c.fillStyle = color
      c.fillRect(x - 44, text === 'DEX' ? 48 : 52, 34, text === 'DEX' ? 12 : 4)
      label(text, x, 66, 34)
    }
    for (const [i, title] of ['Token', '24h', '7d', 'USD'].entries()) label(title, [32, 232, 482, 732][i], 158, 34, '#687768')
    if (!rows.length) label('Click to add a token  +', 32, 257, 48)
    rows.forEach((row, i) => {
      const y = 188 + 192 * i
      c.fillStyle = i % 2 ? '#fff7e2' : '#eff3de'
      c.fillRect(0, y, 960, 192)
      label(row.symbol, 32, y + 92, 50, ink, 180)
      label(row.name, 32, y + 136, 28, '#687768', 180)
      for (const [move, x] of [[row.day, 232], [row.week, 482]] as const) {
        label(moved(move?.change), x, y + 48, 38, changeColor(move?.change), 220)
        if (!move) continue
        const paths = lines(move, 218, 68)
        c.save()
        c.translate(x, y + 68)
        c.lineJoin = 'round'
        for (const which of ['dex', 'cex'] as const) {
          c.strokeStyle = lineColors[which]
          c.lineWidth = which === 'dex' ? 12 : 4
          c.stroke(new Path2D(paths[which]))
        }
        c.restore()
        label(dollars(move.low) + ' – ' + dollars(move.high), x, y + 172, 23, '#687768', 222)
      }
      label(dollars(row.price), 732, y + 88, 46, ink, 206)
      label(row.error ? 'No prices' : row.dex ? 'DEX ' + (row.dex.gap == null ? dollars(row.dex.price) : signed(row.dex.gap)) : 'No DEX', 732, y + 138, 34, row.dex ? '#a85f0c' : '#687768', 206)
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
