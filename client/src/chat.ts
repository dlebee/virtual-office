import { computed, signal } from '@preact/signals'
import { looking } from './desktop'
import { decrypt } from './keys'
import type { SealedMessage } from './link'
import type { Session } from './server'

export type Message = { from: string; name: string; at: number; text: string }

export const chats = signal<Record<string, Message[]>>({})
/** The chat on screen, if any. */
export const shown = signal('')
/** Goes up when somebody wants to write, also in the chat that is open already. */
export const writing = signal(0)
export const unread = signal<Record<string, number>>({})
export const unreadCount = computed(() => Object.values(unread.value).reduce((sum, n) => sum + n, 0))

let onNews: ((channel: string, messages: Message[]) => void) | undefined
/** Messages from others that nobody is looking at. */
export const watchMessages = (watch: typeof onNews) => { onNews = watch }

export const directChannel = (a: string, b: string) => `dm/${[a, b].sort().join('/')}`

function without<T>(record: Record<string, T>, key: string) {
  const { [key]: _, ...rest } = record
  return rest
}

export function show(channel: string) {
  shown.value = channel
  writing.value++
  unread.value = without(unread.value, channel)
}

let queue = Promise.resolve() // decrypting takes a moment, and messages have to stay in order

export function received(session: Session, me: string, channel: string, sealed: SealedMessage[], all: boolean) {
  queue = queue.then(async () => {
    const messages = await Promise.all(sealed.map(async ({ from, name, at, body }) => ({
      from, name, at, text: await decrypt(session.login, channel, from, body).catch(() => '(this message could not be decrypted)'),
    })))
    const before = chats.value[channel]
    chats.value = { ...chats.value, [channel]: all ? messages : [...(chats.value[channel] ?? []), ...messages] }
    // After a lost connection everything comes again, with what we missed.
    const news = messages.filter((m) => m.from !== me && (!all || (before && m.at > (before.at(-1)?.at ?? 0))))
    if (news.length === 0 || (shown.value === channel && looking.value)) return
    unread.value = { ...unread.value, [channel]: (unread.value[channel] ?? 0) + news.length }
    onNews?.(channel, news)
  })
}

export function closed(channel: string) {
  queue = queue.then(() => {
    chats.value = without(chats.value, channel)
    unread.value = without(unread.value, channel)
    if (shown.value === channel) shown.value = ''
  })
}

export function closeAll() {
  chats.value = {}
  unread.value = {}
  shown.value = ''
}
