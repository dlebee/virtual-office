import { Banknote, Blocks, Brain, Briefcase, ChartColumn, Code, Compass, Database, FileCode, FlaskConical, Gamepad2, GraduationCap, Handshake, Headset, HeartHandshake, type LucideIcon, Megaphone, Monitor, Palette, Router, Satellite, Scale, Server, Shield, Smartphone, Truck, Wrench } from 'lucide-preact'
import { render } from 'preact'
import { useState } from 'preact/hooks'
import { teamColor } from './plan'
import type { Config, Team } from './types'

// What a department looks like: the image that the office gives it, or else an icon that goes with its name.
// The first that fits counts, so the special ones come first.
const ICONS: [RegExp, LucideIcon][] = [
  [/dev-?ops|infra|platform|\bsre\b|cloud/, Server],
  [/contract/, FileCode],
  [/protocol|chain|crypto/, Blocks],
  [/space|satellite/, Satellite],
  [/router|network/, Router],
  [/back-?end|\bdata/, Database],
  [/front-?end|\bweb\b|\bui\b/, Monitor],
  [/\bapps?\b|mobile|android|\bios\b/, Smartphone],
  [/\bgam(e|es|ing)\b/, Gamepad2],
  [/\bhr\b|people|human|talent/, HeartHandshake],
  [/\bem\b|exec|manag|leader|founder/, Briefcase],
  [/product/, Compass],
  [/design|brand|creative|\bart\b/, Palette],
  [/market|growth|communit|social/, Megaphone],
  [/legal|compliance/, Scale],
  [/financ|account|treasury/, Banknote],
  [/secur/, Shield],
  [/\bai\b|\bml\b|machine/, Brain],
  [/research|science|\blab|\bqa\b|quality|test/, FlaskConical],
  [/support|success|service|help/, Headset],
  [/analy|insight/, ChartColumn],
  [/sales|business|partner/, Handshake],
  [/learn|training|education/, GraduationCap],
  [/logistic|delivery/, Truck],
  [/operation|\bops\b/, Wrench],
  [/engineer|develop|software|tech|\bdev\b|code/, Code],
]
export const iconFor = (name: string) => ICONS.find(([word]) => word.test(name.toLowerCase()))?.[1]
export const initials = (name: string) => {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? ['?']
  return (words.length > 1 ? [...words[0]][0] + [...words[1]][0] : [...words[0]].slice(0, 2).join('')).toUpperCase()
}

// Every department has another shape, with its logo in the center. In a square of 100; the edge is drawn round, 10 wide.
const corners = (n: number, turn: number, r = 42, cy = 50) => 'M' + Array.from({ length: n }, (_, i) => {
  const at = ((i + turn) / n) * 2 * Math.PI - Math.PI / 2
  return `${(50 + r * Math.cos(at)).toFixed(1)} ${(cy + r * Math.sin(at)).toFixed(1)}`
}).join('L') + 'Z'
const petals = (n: number) => {
  const at = (i: number) => { const a = (i / n) * 2 * Math.PI - Math.PI / 2; return `${(50 + 37 * Math.cos(a)).toFixed(1)} ${(50 + 37 * Math.sin(a)).toFixed(1)}` }
  const r = (37 * Math.sin(Math.PI / n) * 1.05).toFixed(1)
  return `M${at(0)}` + Array.from({ length: n }, (_, i) => `A${r} ${r} 0 0 1 ${at(i + 1)}`).join('') + 'Z'
}
const SHAPES = [
  corners(6, 0), // hexagon
  'M50 8A42 42 0 1 1 49.9 8Z', // circle
  'M50 8L87 19V48C87 70 70 85 50 93C30 85 13 70 13 48V19Z', // shield
  petals(8), // flower
  'M14 14H86V86H14Z', // square
  corners(8, 0.5, 45), // octagon
  corners(4, 0, 45), // diamond
  corners(5, 0, 45, 53), // pentagon
  petals(5), // clover
  'M22 14H78L93 50L78 86H22L7 50Z', // gem
]
const shapeOf = (config: Config, team: Team) => SHAPES[Math.max(0, (config.teams ?? []).findIndex((t) => t.id === team.id)) % SHAPES.length]

export function Badge({ config, team, server }: { config: Config; team: Team; server: string }) {
  const [failed, setFailed] = useState('')
  const image = team.image && server + team.image
  const own = image && image !== failed
  const color = teamColor(config, team.id)
  const Icon = iconFor(team.name)
  return <i class="badge" aria-hidden="true">
    <svg viewBox="0 0 100 100"><path d={shapeOf(config, team)} fill={own ? '#fff' : color} stroke={color} stroke-width="10" stroke-linejoin="round" /></svg>
    {own ? <img src={image} alt="" onError={() => setFailed(image)} /> : Icon ? <Icon /> : <b>{initials(team.name)}</b>}
  </i>
}

function load(url: string) {
  return new Promise<HTMLImageElement>((done, fail) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => done(image)
    image.onerror = () => fail(Error('no image'))
    image.src = url
  })
}

/** The picture of the office, small, for the list of offices around us. */
export async function officePicture(url: string) {
  const image = await load(url)
  const canvas = document.createElement('canvas')
  const size = canvas.width = canvas.height = 96
  const [w, h] = [image.naturalWidth || 1, image.naturalHeight || 1]
  const scale = size / Math.max(w, h)
  canvas.getContext('2d')!.drawImage(image, (size - w * scale) / 2, (size - h * scale) / 2, w * scale, h * scale)
  return canvas.toDataURL('image/png')
}

/** The same, for the floor. */
export async function badgePicture(config: Config, team: Team, server: string) {
  const canvas = document.createElement('canvas')
  const size = canvas.width = canvas.height = 256
  const c = canvas.getContext('2d')!
  const image = team.image && await load(server + team.image).catch(() => undefined)
  const color = teamColor(config, team.id)
  const shape = new Path2D(shapeOf(config, team))
  c.save()
  c.scale(size / 100, size / 100)
  c.lineJoin = 'round'
  c.lineWidth = 10
  c.strokeStyle = color
  c.fillStyle = image ? '#fff' : color
  c.stroke(shape)
  c.fill(shape)
  // A thin line inside the edge, like on an emblem.
  c.translate(50, 50)
  c.scale(0.86, 0.86)
  c.translate(-50, -50)
  c.lineWidth = 3
  c.strokeStyle = image ? color : '#ffffffa0'
  c.stroke(shape)
  c.restore()
  const inside = (picture: HTMLImageElement, most: number) => {
    const [w, h] = [picture.naturalWidth || 1, picture.naturalHeight || 1]
    const scale = most / Math.max(w, h)
    c.drawImage(picture, (size - w * scale) / 2, (size - h * scale) / 2, w * scale, h * scale)
  }
  if (image) {
    inside(image, 130)
    return canvas
  }
  const Icon = iconFor(team.name)
  if (Icon) {
    const holder = document.createElement('div')
    render(<Icon size={256} color="#fff" />, holder)
    const svg = new XMLSerializer().serializeToString(holder.firstElementChild!)
    render(null, holder)
    inside(await load('data:image/svg+xml,' + encodeURIComponent(svg)), 122)
  } else {
    c.fillStyle = '#fff'
    c.font = '700 96px system-ui, sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(initials(team.name), size / 2, size / 2 + 6)
  }
  return canvas
}
