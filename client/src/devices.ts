import { signal } from '@preact/signals'
import type { RoomOptions } from 'livekit-client'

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
}

export async function findDevices() {
  devices.value = await navigator.mediaDevices.enumerateDevices()
  if (devices.value.some((d) => d.label)) return
  // Browsers only tell their names after allowing the camera and microphone.
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true })
  devices.value = await navigator.mediaDevices.enumerateDevices()
  stream.getTracks().forEach((track) => track.stop())
}

export async function callSettings(): Promise<RoomOptions> {
  const there = await navigator.mediaDevices.enumerateDevices()
  // One that was unplugged gives way to the usual one.
  const id = (kind: Kind) => there.find((d) => d.kind === kind && d.deviceId && d.deviceId === picked.value[kind])?.deviceId
  const [microphone, speaker, camera] = [id('audioinput'), id('audiooutput'), id('videoinput')]
  return {
    ...(microphone && { audioCaptureDefaults: { deviceId: microphone } }),
    ...(speaker && canPickSpeaker && { audioOutput: { deviceId: speaker } }),
    ...(camera && { videoCaptureDefaults: { deviceId: camera } }),
  }
}
