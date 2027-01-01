import { effect, signal, untracked } from '@preact/signals'
import { officePicture } from './badge'
import { chats, type Message, show, shown, unread, unreadCount, watchMessages } from './chat'
import { desktop, looking } from './desktop'
import { gifIn } from './gifs'
import { forgetLogin, forgetMeet } from './keys'
import { type Ask, asks, leave, leaveCall, notice, online, session, state } from './office'
import { areaName } from './plan'
import { account, address, company, endMeetToo, invitation, readInvitation, signedOutOf } from './server'
import type { Devices } from './types'

/**
 * What the desktop app gives the client: an object at `window.desktop`, there before the client's own script runs.
 * Every office is one page with this client. All of them keep running, and one is in front. The tests run without it.
 *
 * The client calls these:
 */
export type Shell = {
  /**
   * Which office this page is, always the same for the same office: letters, digits and dashes. Offices whose pages
   * share one localStorage need it, as sign-ins are kept under it. Leave it out if each page has a storage of its own.
   */
  office?: string
  /** Of the desktop app, such as 0.1.0. */
  version?: string
  /**
   * At the start, and whenever something changes. No `name` means that the client does not know yet which office this is:
   * keep the name from before. An empty one means that nobody is signed in here any more. `unread` has questions too.
   * `image` is the picture of the office, a small PNG as a data address; empty if it has none, left out while unknown.
   */
  report(status: { name?: string; image?: string; email?: string; server?: string; connected: boolean; unread: number }): void
  /** Shows a notification of the computer. The text was encrypted on its way here, so it must not go anywhere else. */
  notify(message: { title: string; body: string; channel: string }): void
  /**
   * This office wants the microphone and the camera. The shell calls `onEndCall` of the office that has them, waits
   * for its `callEnded`, and only then answers, with the names of the offices whose call ended. If that takes too long,
   * reload the other page. Handle one request at a time. From the answer until `callEnded`, this office is in a call.
   */
  startCall(): Promise<string[]>
  openMeet?(code: string): Promise<void>
  /** Meet inside the window goes away. In a browser it stays, as that is not ours. */
  closeMeet?(): void
  /** Signs this person out of the office: their sign-in, their Google Meet, and Google for it. */
  signOut?(): void
  /** Whether this office is signed in to Google in its own browser, where its Meet is. */
  googleReady?(): Promise<boolean>
  /** Lets the person sign in to Google there. Says whether they did. */
  googleSignIn?(): Promise<boolean>
  /** The microphone and the camera are off. May come more than once. */
  callEnded(): void
  /**
   * Optional: the microphone, speaker and camera of all offices, by their names, and how loud others are, in percent. An
   * empty name is what the computer uses. `known` is what this page sees. `onDevices` tells of every change.
   */
  setDevices?(part: Partial<Devices>): void
  onDevices?(act: (devices: Devices) => void): void
  /**
   * Optional: lets somebody sign in with Google in the browser of the computer, for the client of this office at Google.
   * The office gets the ID token for what comes back, with this nonce in it.
   * Rejects with something that people can read. A new call ends the one before.
   */
  /** Optional: this app gets links from Google, which a client without a secret needs. Then `link` can be asked for. */
  googleByLink?: boolean
  signInWithGoogle?(ask: { nonce: string; client: string; link?: boolean; meet?: boolean; inApp?: boolean }): Promise<{ code: string; verifier: string; redirect: string }>

  /** Optional: the map is at its farthest and somebody scrolls on. Show the offices next to each other, if there are several. */
  farther?(): void
  /** Optional: somebody scrolls in on this office while they are next to each other. It fills the window again. */
  closer?(): void
  /** Optional: somebody clicks in this office while they are next to each other. It gets the keys. */
  touched?(): void

  // And these take a function, once, which the shell calls:

  /**
   * `shown`: this office is on the screen. `looking`: and it is the one in use, in a window that has the focus.
   * `sideBySide`: the others are on the screen, too. Call it at once, and on every change.
   */
  onHere(act: (here: { shown: boolean; looking: boolean; sideBySide?: boolean }) => void): void
  /** Somebody clicked a notification. Bring the window and this office to the front, then pass on its `channel`. */
  onOpen(act: (channel: string) => void): void
  /** Leave the call. `because` ends the sentence "You left the meeting: …". The client answers with `callEnded`. */
  onEndCall(act: (because: string) => void): void
  /** Optional: whether anybody uses the computer (idle after 5 minutes). Otherwise only this page is watched. */
  onIdle?(act: (computer: { idle: boolean; locked: boolean }) => void): void
  /** Optional, for a shared localStorage: this office is being removed. The client leaves, forgets the sign-in and reports an empty name. */
  onForget?(act: () => void): void
  /** Optional: somebody signs out in the settings of the app. The office stays in the list, to sign in again. */
  onSignOut?(act: () => void): void
  /**
   * Optional: somebody opened a link of the app, such as an invitation. Pass it on as it is, to a page where nobody is
   * signed in, also if it is what started the app. The part after # is a secret: never write it down. The client only
   * shows it.
   */
  onJoin?(act: (link: string) => void): void
}

// Tells people about messages and questions they are not looking at. The text was decrypted here, and goes nowhere
// but to the notifications of this computer.

function notify(title: string, body: string, channel = '') {
  desktop.notify({ title: `${company.value}: ${title}`, body, channel })
}

function open(channel: string) {
  if (channel in chats.value) show(channel) // it may be closed by now
}

function whereIn(channel: string) {
  const [kind, id] = channel.split('/')
  if (kind === 'dm') return ''
  if (kind === 'area') return id === 'hall' ? ' to everyone' : ` in ${areaName(session.value!.config, id)}`
  return kind === 'ghost' ? ' in the ghost meeting' : ' in the meeting'
}

watchMessages((channel, messages: Message[]) => {
  if (!session.value) return
  const last = messages.at(-1)!
  const more = messages.length > 1 ? ` (and ${messages.length - 1} more)` : ''
  notify(`${last.name}${whereIn(channel)}`, (gifIn(last.text) ? 'Sent a GIF' : last.text) + more, channel)
})

let known: Ask[] = []
effect(() => {
  const fresh = asks.value.filter((ask) => !known.includes(ask))
  known = asks.value
  if (looking.peek()) return
  const nameOf = (id: string) => state.peek()?.people.find((p) => p.id === id)?.name ?? 'Somebody'
  for (const { kind, from, person } of fresh) {
    notify(nameOf(from), kind === 'invite' ? 'Invites you to a meeting' : kind === 'ask' ? 'Asks for a ghost meeting' : `Wants to add ${nameOf(person)} to the ghost meeting`)
  }
})

effect(() => { if (looking.value) untracked(() => { if (unread.value[shown.value]) show(shown.value) }) }) // back at an open chat: now it is read

const image = signal<string | undefined>(undefined)
effect(() => {
  const now = session.value
  if (!now) return
  if (!now.config.image) { image.value = ''; return }
  void officePicture(now.server + now.config.image).then((made) => { if (session.peek() === now) image.value = made }, () => {}) // then the one from before stays
})
effect(() => desktop.report({ name: company.value, image: image.value, email: account.value, server: address.value, connected: online.value, unread: unreadCount.value + asks.value.length }))
desktop.onOpen(open)
desktop.onEndCall((because) => void leaveCall(because))
desktop.onForget?.(() => {
  endMeetToo()
  leave()
  forgetLogin()
  forgetMeet()
  account.value = address.value = company.value = ''
})
desktop.onSignOut?.(() => {
  const server = address.value
  endMeetToo()
  leave()
  forgetLogin()
  forgetMeet()
  account.value = ''
  signedOutOf.value = server ?? ''
})
desktop.onJoin?.((link) => {
  const read = readInvitation(link)
  if (read) invitation.value = read
  notice.value = !read ? 'That invitation is not complete. Copy all of it, or ask for a new one.'
    : session.value ? 'You opened an invitation. Leave this office to use it.' : ''
})
