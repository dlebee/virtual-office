import { signal } from '@preact/signals'
import type { Room, RoomOptions } from 'livekit-client'
import { desktop } from './desktop'
import type { Devices } from './types'

export const KINDS = ['audioinput', 'audiooutput', 'videoinput'] as const
export type Kind = (typeof KINDS)[number]

const STORED = 'office.devices'

export const devices = signal<MediaDeviceInfo[]>([])
/** What was picked; this browser remembers it. */
export const picked = signal<Partial<Record<Kind, string>>>(JSON.parse(localStorage.getItem(STORED) ?? '{}'))
export const canPickSpeaker = 'setSinkId' in HTMLMediaElement.prototype

export function pick(kind: Kind, id: string) {
  picked.value = { ...picked.value, [kind]: id }
  localStorage.setItem(STORED, JSON.stringify(picked.value))
  const name = devices.value.find((d) => d.kind === kind && d.deviceId === id)?.label
  if (name) desktop.setDevices?.({ picked: { [kind]: name } })
}

export async function findDevices() {
  devices.value = await navigator.mediaDevices.enumerateDevices()
  if (devices.value.some((d) => d.label)) { share(); match(); return }
  // Browsers only tell their names after allowing the camera and microphone.
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true })
  devices.value = await navigator.mediaDevices.enumerateDevices()
  stream.getTracks().forEach((track) => track.stop())
  share()
  match()
}

/** In the desktop app, one choice counts for all offices. It goes by names, as every page has other ids for them. */
let wanted: Devices | undefined
export const volume = signal(1)

function match() {
  const next = { ...picked.value }
  for (const kind of KINDS) {
    const name = wanted?.picked[kind]
    if (name === undefined) continue
    if (!name) delete next[kind]
    else next[kind] = devices.value.find((d) => d.kind === kind && d.label === name)?.deviceId ?? next[kind]
  }
  if (JSON.stringify(next) === JSON.stringify(picked.value)) return
  picked.value = next
  localStorage.setItem(STORED, JSON.stringify(next))
}

/** Tells the settings what there is, once this page can see names. */
function share() {
  if (!desktop.setDevices || !devices.value.some((d) => d.label)) return
  const known: Devices['known'] = {}
  for (const kind of KINDS) {
    const names = devices.value.filter((d) => d.kind === kind && d.label && !['default', 'communications'].includes(d.deviceId)).map((d) => d.label)
    if (names.length) known[kind] = [...new Set(names)]
  }
  if (KINDS.some((k) => known[k] && JSON.stringify(known[k]) !== JSON.stringify(wanted?.known[k]))) desktop.setDevices({ known })
}

/** Brings a call that runs to what was chosen. Names only show while the microphone is on, so this comes after it. */
export async function useIn(room: Room | undefined) {
  devices.value = await navigator.mediaDevices.enumerateDevices()
  share()
  match()
  for (const kind of KINDS) {
    if (kind === 'audiooutput' && !canPickSpeaker) continue
    const there = devices.value.filter((d) => d.kind === kind && d.deviceId)
    const usual = wanted?.picked[kind] === '' ? (there.find((d) => d.deviceId === 'default') ?? there[0])?.deviceId : undefined
    const id = there.find((d) => d.deviceId === picked.value[kind])?.deviceId ?? usual
    if (id && room && room.getActiveDevice(kind) !== id) await room.switchActiveDevice(kind, id)
  }
}

/** Runs `act` whenever the settings of the app change. */
export function watchDevices(act: () => void) {
  desktop.onDevices?.((next) => {
    const changed = JSON.stringify(next.picked) !== JSON.stringify(wanted?.picked)
    wanted = next
    volume.value = next.volume / 100
    match()
    if (changed) act()
  })
}

export async function callSettings(): Promise<RoomOptions> {
  const there = devices.value = await navigator.mediaDevices.enumerateDevices()
  match()
  // One that was unplugged gives way to the usual one.
  const id = (kind: Kind) => there.find((d) => d.kind === kind && d.deviceId && d.deviceId === picked.value[kind])?.deviceId
  const [microphone, speaker, camera] = [id('audioinput'), id('audiooutput'), id('videoinput')]
  return {
    ...(microphone && { audioCaptureDefaults: { deviceId: microphone } }),
    ...(speaker && canPickSpeaker && { audioOutput: { deviceId: speaker } }),
    ...(camera && { videoCaptureDefaults: { deviceId: camera } }),
  }
}
