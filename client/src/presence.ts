import { desktop } from './desktop'

// Whether somebody is at their computer. The desktop app may know it for the whole computer. Otherwise we only know what
// happens in this window.

const IDLE = 5 * 60_000

let computer: { idle: boolean; locked: boolean } | undefined // what the desktop app says
let told: (() => void) | undefined
desktop.onIdle?.((now) => { computer = now; told?.() })

export function watchPresence(inCall: () => boolean, report: (away: boolean) => void): () => void {
  const watching = new AbortController()
  const { signal } = watching
  let last = Date.now()
  let away = false

  const check = () => {
    const locked = computer?.locked ?? false
    const idle = computer ? computer.idle : Date.now() - last > IDLE
    const now = locked || (idle && !inCall()) // people in a call may just listen
    if (now !== away) report(away = now)
  }
  told = check
  const active = () => { last = Date.now(); if (away) check() }
  for (const event of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focus']) window.addEventListener(event, active, { signal, passive: true })
  const timer = setInterval(check, 10_000)
  signal.addEventListener('abort', () => { clearInterval(timer); told = undefined })
  return () => watching.abort()
}
