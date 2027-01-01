import { signal } from '@preact/signals'

/** What people can do for everybody to see. `move` is an animation of the characters. */
export const REACTIONS = [
  { id: 'wave', emoji: '👋', name: 'Wave', move: 'Wave' },
  { id: 'yes', emoji: '👍', name: 'Yes', move: 'Nod' },
  { id: 'clap', emoji: '👏', name: 'Clap', move: 'Clap' },
  { id: 'cheer', emoji: '🎉', name: 'Cheer', move: 'Cheer' },
  { id: 'laugh', emoji: '😂', name: 'Laugh', move: 'Laugh' },
  { id: 'love', emoji: '❤️', name: 'Love', move: 'Jump' },
  { id: 'shrug', emoji: '🤷', name: 'No idea', move: 'Shrug' },
  { id: 'facepalm', emoji: '🤦', name: 'Facepalm', move: 'Facepalm' },
  { id: 'dance', emoji: '🪩', name: 'Dance', move: 'Dance' },
  { id: 'spin', emoji: '🌀', name: 'Spin', move: 'Spin' },
]
export type Reaction = (typeof REACTIONS)[number]

/** What everybody shows right now. */
export const showing = signal<Record<string, Reaction>>({})
let onReaction: ((person: string, move: string) => void) | undefined
export const watchReactions = (watch: typeof onReaction) => { onReaction = watch }

/** Sent like a reaction, but it is only a move. */
export const JUMP = 'jump'

export function reacted(person: string, id: string) {
  if (id === JUMP) return onReaction?.(person, 'Jump')
  const reaction = REACTIONS.find((r) => r.id === id)
  if (!reaction) return // from a newer version
  const mine = { ...reaction }
  showing.value = { ...showing.value, [person]: mine }
  onReaction?.(person, reaction.move)
  setTimeout(() => {
    if (showing.value[person] !== mine) return
    const { [person]: _, ...rest } = showing.value
    showing.value = rest
  }, 3000)
}

const STORED = 'office.keys'
const RESERVED = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF', 'KeyE', 'KeyZ', 'KeyX', 'KeyV', 'Escape', 'Enter', 'Tab', 'Space']
export const isReserved = (code: string) => RESERVED.includes(code) || code.startsWith('Arrow') || /^(Shift|Control|Alt|Meta)/.test(code)

/** The key of each reaction, by its code. This computer remembers changes. */
export const keys = signal<Record<string, string>>({
  ...Object.fromEntries(REACTIONS.map((r, i) => [r.id, `Digit${(i + 1) % 10}`])), ...JSON.parse(localStorage.getItem(STORED) ?? '{}'),
})
export function bind(id: string, code: string) {
  const others = Object.fromEntries(Object.entries(keys.value).map(([other, key]) => [other, key === code ? '' : key])) // one thing per key
  keys.value = { ...others, [id]: code }
  localStorage.setItem(STORED, JSON.stringify(keys.value))
}
/** How to do it without the mouse. */
export const howTo = (id: string) => {
  const { emoji, name } = REACTIONS.find((r) => r.id === id)!
  return keys.value[id] ? `${emoji} ${name}: press R, then ${keyName(keys.value[id])}` : ''
}
export const keyName = (code: string) => code.replace(/^(Digit|Key|Numpad)/, '')
