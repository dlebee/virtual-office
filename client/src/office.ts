import { effect, signal } from '@preact/signals'
import { Track } from 'livekit-client'
import { Call } from './call'
import * as chat from './chat'
import { desktop } from './desktop'
import { callSettings, useIn, volume, watchDevices } from './devices'
import { encrypt, savedMeet, saveInside } from './keys'
import { reacted } from './reactions'
import { Link, type Who } from './link'
import { areaName } from './plan'
import { watchPresence } from './presence'
import { allowMeet, type Session } from './server'
import type { CallInfo, Offset, Person, State } from './types'

// What is going on in the office we are in, and what we can do there.

export const session = signal<Session | undefined>(undefined)
/** Our character, and who we are: the same on all our computers. */
export const me = signal('')
export const myself = signal('')
export const state = signal<State | undefined>(undefined)
export const notice = signal('')
/** Connected to the office now. */
export const online = signal(false)
/** What somebody asks us. */
export type Ask = { kind: 'invite' | 'ask' | 'propose'; from: string; spot: string; person: string }
export const asks = signal<Ask[]>([])
export const answered = (ask: Ask) => { asks.value = asks.value.filter((a) => a !== ask) }
const asked = (ask: Ask) => { asks.value = [...asks.value.filter((a) => JSON.stringify(a) !== JSON.stringify(ask)), ask].slice(-3) }
export const offer = signal<CallInfo>()
export const switchProvider = (place: string, provider: 'livekit' | 'meet') => send({ type: 'provider', place, provider })
/** Moves the call of everybody at the spot to Google Meet. */
export async function useMeet(place: string) {
  const now = session.value
  // Who did not tick Google Meet when they signed in hears that first, and chooses to add it.
  if (now?.you.email && !state.value?.canMeet && !savedMeet(now.server, now.you.email)) { meetMissing.value = place; return }
  await moveToMeet(place)
}
async function moveToMeet(place: string) {
  if (!await googleIsReady()) return // no meeting that they cannot join
  if (!await connectMeet()) return
  switchProvider(place, 'meet')
}
/** Set while we ask somebody to sign in to Google in the browser of this office: call it with what they chose. */
export const googleMissing = signal<((signIn: boolean) => void) | undefined>(undefined)
/** Meet is in a browser of this office alone. Who is not signed in to Google there does that first. */
async function googleIsReady() {
  if (!desktop.googleReady || await desktop.googleReady()) return true
  const signIn = await new Promise<boolean>((resolve) => { googleMissing.value = resolve })
  googleMissing.value = undefined
  return signIn && !!await desktop.googleSignIn?.()
}
/** The spot where somebody wanted Google Meet, but has not allowed it yet. */
export const meetMissing = signal('')
/** Asks Google for it, and then moves the call as they wanted. */
export async function addMeet() {
  const place = meetMissing.value
  meetMissing.value = ''
  if (place) await moveToMeet(place)
}
/** The Meet that opened for us here, so it does so once, also if the office says it again. */
let opened = ''

/** Connects our Google account, for meetings that we start. Asks in the browser the first time. */
export async function connectMeet() {
  try {
    if (!state.value?.canMeet && session.value?.you.email) {
      await allowMeet(session.value, () => { notice.value = 'Allow Google Meet in your browser, then come back. Google gets the email addresses of those who join.' })
      notice.value = ''
    }
    return true
  } catch (error) {
    notice.value = `No Google Meet: ${error instanceof Error ? error.message : error}`
    return false
  }
}
export const joinLiveKit = (place: string) => send({ type: 'join-livekit', place })

export async function openMeet(code: string) {
  if (!/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(code)) {
    notice.value = 'Invalid Google Meet code.'
    return
  }
  try {
    if (desktop.openMeet && !await googleIsReady()) { notice.value = 'Sign in to Google first, then open Google Meet again.'; return }
    if (desktop.openMeet) await desktop.openMeet(code)
    else window.open('https://meet.google.com/' + code, '_blank', 'noopener,noreferrer')
  } catch {
    notice.value = 'Could not open Google Meet. Join with code ' + code
  }
}

export const microphone = signal(true)
export const camera = signal(true)
/** Goes up when something in the call changed. */
export const callChanges = signal(0)

let link: Link | undefined
let onWalk: ((person: string, area: string, at: Offset, running: boolean) => void) | undefined
export const watchWalks = (watch: typeof onWalk) => { onWalk = watch }

export const call = new Call({
  session: () => session.value!,
  settings: callSettings,
  prepare: (room) => {
    room.on('trackSubscribed', (track) => {
      if (track.kind !== Track.Kind.Audio) return
      const element = track.attach()
      element.volume = volume.value
      document.body.append(element)
    })
    room.on('trackUnsubscribed', (track) => {
      if (track.kind === Track.Kind.Audio) track.detach().forEach((element) => element.remove())
    })
    room.on('disconnected', () => {
      document.querySelectorAll('body > audio').forEach((element) => element.remove())
      desktop.callEnded()
    })
    room.on('encryptionError', () => { notice.value = 'Something in this call could not be decrypted.' })
  },
  publish: async (room) => {
    await onlyCall()
    await room.localParticipant.setMicrophoneEnabled(microphone.value)
    await room.localParticipant.setCameraEnabled(camera.value)
    await useIn(room).catch(deviceFailed)
  },
  changed: () => { callChanges.value++ },
  failed: (message) => { notice.value = `Call: ${message}` },
})

const deviceFailed = (error: Error) => { notice.value = `Could not switch: ${error.message}` }
watchDevices(() => { if (call.room?.localParticipant.isMicrophoneEnabled || call.room?.localParticipant.isCameraEnabled) void useIn(call.room).catch(deviceFailed) })
effect(() => {
  const loud = volume.value // read here, also while nobody is to be heard
  for (const element of document.querySelectorAll<HTMLAudioElement>('body > audio')) element.volume = loud
})

/** The desktop app has other offices too, but there is one microphone and one camera. */
async function onlyCall() {
  const ended = await desktop.startCall()
  if (ended.length) notice.value = `You left the meeting in ${ended.join(' and ')}.`
}

/** Out of the meeting, because of something outside this office. */
export async function leaveCall(because: string) {
  if (state.value?.ghost) leaveGhost()
  else goBack()
  await call.end()
  desktop.callEnded()
  notice.value = `You left the meeting: ${because}.`
}

let away = false
let stopWatching: (() => void) | undefined

export function enter(into: Session, who: Who) {
  session.value = into
  saveInside(true)
  notice.value = ''
  link = new Link(into, who, {
    welcome: (id, user) => {
      me.value = id
      myself.value = user
      online.value = true
      if (away) link?.send({ type: 'away', away })
    },
    state: (next) => {
      state.value = next
      if (notice.value.startsWith('Connection lost')) notice.value = ''
      if (moving && next.people.find((p) => p.id === me.value)?.desk.startsWith(moving + '/')) {
        tell(`✓ You moved to ${areaName(into.config, moving)}. This is your desk now.`)
        moving = ''
      }
    },
    call: (info) => {
      offer.value = info
      void call.go(info)
      // Whoever is at the spot goes along to its Meet, as with the calls of the office. The microphone is off here by then.
      const meet = info.provider === 'meet' && info.meet ? `${info.place} ${info.meet}` : ''
      if (meet && meet !== opened) void openMeet(info.meet!)
      if (opened && !meet && !info.starting) desktop.closeMeet?.()
      if (meet || !info.starting) opened = meet
    },
    walk: (id, area, at, running) => {
      // Not a new state: this comes ten times a second, and only a robot moves.
      const person = state.value?.people.find((p) => p.id === id)
      if (person) Object.assign(person, { area, at })
      onWalk?.(id, area, at, running)
    },
    invite: (from, spot) => asked({ kind: 'invite', from, spot, person: '' }),
    ghost: (kind, from, person) => asked({ kind, from, person, spot: '' }),
    react: reacted,
    chat: (channel, messages, all) => chat.received(into, myself.value, channel, messages, all),
    chatClosed: chat.closed,
    error: (message) => {
      moving = ''
      notice.value = message
      if (message.startsWith('Connection lost')) online.value = false
    },
    end: (reason) => { leave(); notice.value = reason },
  })
  stopWatching = watchPresence(() => !!call.room, (now) => {
    away = now
    link?.send({ type: 'away', away })
  })
}

export function leave() {
  saveInside(false)
  online.value = false
  stopWatching?.()
  away = false
  link?.close()
  link = undefined
  offer.value = undefined
  call.end()
  chat.closeAll()
  asks.value = []
  session.value = state.value = undefined
  me.value = myself.value = notice.value = ''
}

const GOING = ['desk', 'department', 'spot', 'back', 'hallway', 'open-shared', 'add-spot']
let onGo: (() => void) | undefined
export const watchGoing = (watch: typeof onGo) => { onGo = watch }

const send: Link['send'] = (request) => {
  if (GOING.includes(request.type)) onGo?.()
  notice.value = ''
  link?.send(request)
}

export const rest = (area: string, at: Offset) => send({ type: 'rest', area, at })
export function go(place: string, seat?: number) {
  send({ type: place.includes('/desk-') ? 'desk' : 'spot', place, seat })
}
/** For admins: somebody to try the office with. Calls it, or sends it away. */
export const robot = 'test-robot'
export const callRobot = () => send({ type: 'robot' })
export const goBack = () => send({ type: 'back' })
/** Moves us to a free desk in another of our departments. The one we had is free then. */
export function sitIn(team: string) {
  send({ type: 'department', team })
  moving = team
}
let moving = '' // until the office says that we are there
export function belong(team: string, also: string[]) {
  const main = state.value?.people.find((p) => p.id === me.value)?.team
  link?.belong(team, also)
  tell(!team ? 'Saved. You have no main department.' : team !== main ? `Saved. ${areaName(session.value!.config, team)} is your main department now.` : 'Saved.')
}

/** Says that something worked, for a moment. */
function tell(text: string) {
  notice.value = text
  setTimeout(() => { if (notice.value === text) notice.value = '' }, 5000)
}
export const giveUpDesk = () => send({ type: 'hallway' })
/** At their own desk, and not somewhere around it. */
export const isAtDesk = (person?: Person) => !!person?.desk && !person.spot && !person.at
/** Stands up at our desk, or sits down. */
export function changePosture() {
  const person = state.value?.people.find((p) => p.id === me.value)
  if (person && isAtDesk(person)) send({ type: 'posture', standing: !state.value!.desks[person.desk]?.standing })
}
export const openShared = () => send({ type: 'open-shared' })
export const addSpot = (area: string, name: string, size: number, minutes: number) => send({ type: 'add-spot', area, name, size, minutes })
export const removeSpot = (place: string) => send({ type: 'remove-spot', place })
export const wear = (look: { avatar: string; color: string }) => send({ type: 'avatar', ...look })
export const react = (reaction: string) => link?.send({ type: 'react', reaction })
export const ghost = (what: 'ask' | 'agree' | 'accept', person: string) => send({ type: `ghost-${what}`, person })
export const leaveGhost = () => send({ type: 'ghost-leave' })
export const invite = (person: string) => send({ type: 'invite', person })

export function walked(area: string, at: Offset, spot: string, running: boolean) {
  const person = state.value?.people.find((p) => p.id === me.value)
  if (person) Object.assign(person, { area, at })
  link?.send({ type: 'walk', area, at, spot, running })
}

export async function say(channel: string, text: string) {
  send({ type: 'chat', channel, body: await encrypt(session.value!.login, channel, myself.value, text) })
}

export async function toggle(what: typeof microphone) {
  what.value = !what.value
  const local = call.room?.localParticipant
  try {
    if (local && what.value) await onlyCall()
    await (what === microphone ? local?.setMicrophoneEnabled(what.value) : local?.setCameraEnabled(what.value))
  } catch (error) {
    notice.value = error instanceof Error ? error.message : String(error)
  }
}

Object.assign(window, { office: { state, call, me, chats: chat.chats, go } }) // for the test, and to look around in the console
