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

export function Badge({ config, team, server }: { config: Config; team: Team; server: string }) {
  const [failed, setFailed] = useState('')
  const image = team.image && server + team.image
  if (image && image !== failed) return <img class="badge" src={image} alt="" onError={() => setFailed(image)} />
  const Icon = iconFor(team.name)
  return <i class="badge" style={{ background: teamColor(config, team.id) }} aria-hidden="true">{Icon ? <Icon /> : initials(team.name)}</i>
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

/** The same, for the floor. */
export async function badgePicture(config: Config, team: Team, server: string) {
  const canvas = document.createElement('canvas')
  const size = canvas.width = canvas.height = 256
  const c = canvas.getContext('2d')!
  const image = team.image && await load(server + team.image).catch(() => undefined)
  c.beginPath()
  c.roundRect(4, 4, size - 8, size - 8, 60)
  c.fillStyle = image ? '#fff' : teamColor(config, team.id)
  c.fill()
  c.clip()
  const inside = (picture: HTMLImageElement, most: number) => {
    const [w, h] = [picture.naturalWidth || 1, picture.naturalHeight || 1]
    const scale = most / Math.max(w, h)
    c.drawImage(picture, (size - w * scale) / 2, (size - h * scale) / 2, w * scale, h * scale)
  }
  if (image) {
    inside(image, 216)
    return canvas
  }
  const Icon = iconFor(team.name)
  if (Icon) {
    const holder = document.createElement('div')
    render(<Icon size={160} color="#fff" />, holder)
    const svg = new XMLSerializer().serializeToString(holder.firstElementChild!)
    render(null, holder)
    inside(await load('data:image/svg+xml,' + encodeURIComponent(svg)), 160)
  } else {
    c.fillStyle = '#fff'
    c.font = '700 120px system-ui, sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(initials(team.name), size / 2, size / 2 + 6)
  }
  return canvas
}
