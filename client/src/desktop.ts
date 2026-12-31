import { signal } from '@preact/signals'
import type { Shell } from './notify'

/** Without the desktop app, as in the tests: one office, and nothing outside the page. */
const alone: Shell = {
  report() {},
  notify() {},
  startCall: async () => [],
  callEnded() {},
  onHere(act) {
    const look = () => {
      const shown = document.visibilityState === 'visible'
      act({ shown, looking: shown && document.hasFocus() })
    }
    for (const event of ['focus', 'blur']) window.addEventListener(event, look)
    document.addEventListener('visibilitychange', look)
    look()
  },
  onOpen() {},
  onEndCall() {},
}
const real = (window as unknown as { desktop?: Shell }).desktop
export const isAlone = !real
/** The desktop app around this page. */
export const desktop = real ?? alone

/** Where something about this office is kept, as several offices may share a storage. */
export const keyFor = (name: string) => (desktop.office ? `${name}:${desktop.office}` : name)

/** Whether this office is on the screen. The desktop app keeps others going behind it. */
export const onScreen = signal(true)
/** Whether somebody can be expected to see what happens here. */
export const looking = signal(true)

/** The offices are next to each other, and this is one of them. */
export const sideBySide = signal(false)

desktop.onHere((here) => { onScreen.value = here.shown; looking.value = here.looking; sideBySide.value = !!here.sideBySide })
window.addEventListener('pointerdown', () => { if (sideBySide.value && !looking.value) desktop.touched?.() }, true)
