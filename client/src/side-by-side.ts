import { desktop, sideBySide } from './desktop'

// The desktop app shows its offices next to each other for whoever scrolls on when the map is at its farthest.

const PUSH = 150 // in pixels of scrolling; a step of a mouse wheel is about 100
const LONG_PUSH = 1200 // for who never paused, so what is left of a swipe is not enough
const PAUSE = 250 // ms without scrolling between two swipes
const REST = 600 // ms after a change, and until that swipe is over

let last = -Infinity
let changed = -Infinity
let resting = false
let need = PUSH
let pushed = 0
let sideways = false

sideBySide.subscribe(() => {
  last = changed = performance.now() // the swipe that did it may go on over this page
  resting = true
  pushed = 0
})

/** Scrolling on the map. The answer says that it was not for the map. */
export function scrolled(e: WheelEvent, farthest: boolean) {
  const now = performance.now()
  const fresh = now - last > PAUSE
  last = now
  if (fresh) {
    pushed = 0
    need = PUSH
    sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY)
  }
  if (sideBySide.value && sideways) return true // the app scrolls along
  e.preventDefault()
  if (resting) {
    if (now - changed < REST || !fresh) return true
    resting = false
  }
  const down = e.deltaY * [1, 16, 100][e.deltaMode] * (e.ctrlKey ? 10 : 1) // Chrome says ctrl for a pinch
  if (sideBySide.value) {
    pushed = Math.max(0, pushed - down)
    if (pushed >= need) { pushed = 0; desktop.closer?.() }
    return true
  }
  if (!farthest || down <= 0) {
    pushed = 0
    need = LONG_PUSH // this swipe was for the map
    return false
  }
  pushed += down
  if (pushed >= need) { pushed = 0; desktop.farther?.() }
  return false
}
