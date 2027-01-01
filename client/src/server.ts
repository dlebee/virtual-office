import { signal } from '@preact/signals'
import { desktop } from './desktop'
import { forgetLogin, forgetMeet, fromInvitation, fromPassword, type Login, newNonce, savedLogin, savedMeet, keptMeet, saveLogin, saveMeet } from './keys'
import { app, checkVersions, type Protocol } from './protocol'
import type { Config } from './types'

export type Session = { server: string; login: Login; config: Config; you: You }
/** What the server knows about us. `name` is from Google, or the one of a guest. */
export type You = { name?: string; email?: string; admin: boolean; guest: boolean }
type Door = { company: string; protocol?: Protocol; version?: string; auth: { mode: string; salt: string }; meet?: boolean }
/** An office that answered. */
export type Found = { server: string; door: Door }

/** The office we are signed in to: undefined while we do not know, empty if there is none. */
export const company = signal<string | undefined>(undefined)
export const address = signal<string | undefined>(undefined)

/** The tests give theirs as ?server= */
export const suggestedServer = () =>
  new URLSearchParams(location.search).get('server') ?? savedLogin()?.server ?? ''

/** Nobody is there, which may be different later. */
export class NoAnswer extends Error {}
/** The server is there, and does not let us in. */
export class Refused extends Error {}

const LOCAL = /^(localhost|.+\.localhost|127\.\d+\.\d+\.\d+|\[::1\])$/
const PRIVATE = /^(10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|.+\.local|\[f[cd][0-9a-f]{2}:.*\]|\[fe[89ab][0-9a-f]:.*\])$/

/** Not encrypted on its way: `computer` if it does not leave this one, `network` if others could see it. */
export function openTo(server: string) {
  const { protocol, hostname } = new URL(server)
  return protocol === 'https:' ? undefined : LOCAL.test(hostname) ? 'computer' : 'network'
}

/** Where an address may lead, best first: a URL, a host, or an IP address, each with or without a port. */
export function candidates(typed: string): string[] {
  let text = typed.trim()
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(text)?.[1].toLowerCase()
  if (!scheme && /^[0-9a-f]*:[0-9a-f]*:[0-9a-f:.]*$/i.test(text)) text = `[${text}]` // a bare IPv6 address
  let url: URL
  try { url = new URL(scheme ? text : `https://${text}`) } catch { throw new Error('That is not an address. Try office.example.com or 192.168.1.20:8090.') }
  if (!/^https?:$/.test(url.protocol)) throw new Error('An address starts with https:// or http://, or with neither.')
  const at = (protocol: string) => `${protocol}//${url.host}${url.pathname}`.replace(/\/+$/, '')
  if (scheme) return [at(url.protocol)]
  // Only at home. Elsewhere somebody in between could block https to make us use http.
  if (!LOCAL.test(url.hostname) && !PRIVATE.test(url.hostname)) return [at('https:')]
  const port = /:(\d+)(?:[/?#]|$)/.exec(text.replace(/^\[.*?\]/, ''))?.[1] // new URL() drops :443
  const http = new URL(`http://${url.hostname}${port ? `:${port}` : ''}${url.pathname}`).href.replace(/\/+$/, '')
  return [at('https:'), http]
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init).catch(() => { throw new NoAnswer('That server does not answer. Check the address.') })
  if (response.status > 500) throw new NoAnswer('That server does not work at the moment. Try again later.') // or what is in front of it
  if (response.status === 401) throw new Refused((await response.text()).trim())
  if (!response.ok) throw new Error((await response.text()).trim() || response.statusText)
  return response.json().catch(() => { throw new Error('There is no office at that address.') })
}

export async function find(typed: string): Promise<Found> {
  const servers = candidates(typed)
  for (const [i, server] of servers.entries()) {
    try {
      const door = await request<Door>(`${server}/api/door`, { signal: AbortSignal.timeout(i < servers.length - 1 ? 4000 : 15000) })
      if (!door.auth) throw new Error('There is no office at that address.')
      checkVersions(door)
      if (!['password', 'google'].includes(door.auth.mode)) throw new Error('This server signs people in another way. Update the app.')
      return { server, door }
    } catch (error) {
      if (!(error instanceof NoAnswer) || i === servers.length - 1) throw error
    }
  }
  throw new NoAnswer()
}

const post = <T,>(server: string, path: string, body: object) => request<T>(`${server}/api/${path}`, { method: 'POST', body: JSON.stringify({ ...app, ...body }) })
type Answer = { token: string; config: Config; you: You; key: string; grant?: string }

const savedFor = (server: string) => {
  const known = savedLogin()
  return known?.server === server ? known : undefined
}

/** Who is signed in here; undefined until we know. */
export const account = signal<string | undefined>(savedLogin() ? undefined : '')
/** The office where somebody signed out, to sign in again. */
export const signedOutOf = signal('')

function signedIn(login: Login, { config, you }: Answer): Session {
  saveLogin(login)
  address.value = login.server
  company.value = config.company
  account.value = you?.email || (you?.guest ? `${you.name} (guest)` : config.company && 'the office password')
  return { server: login.server, login, config, you: you ?? { admin: false, guest: false } }
}

/** Without a password, uses what this computer remembers, if it still works. */
export async function connect({ server, door }: Found, password?: string): Promise<Session | undefined> {
  const saved = savedFor(server)
  const { salt } = door.auth
  if (password !== undefined) {
    const { proof, secret } = await fromPassword(salt, password)
    const answer = await post<Answer>(server, 'login', { proof, token: saved?.token }) // with the old token we stay the same person
    return signedIn({ server, salt, token: answer.token, secret }, answer)
  }
  if (saved?.salt !== salt) return undefined
  const answer = await post<Answer>(server, 'renew', { token: saved.token }).catch((error) => {
    if (error instanceof Refused && saved.guest) forgetLogin() // the visit is over
    throw error
  })
  return signedIn({ ...saved, token: answer.token }, answer)
}

export type GoogleSignIn = { challenge: string; value: string; code: string; verifier: string; redirect: string; meet?: boolean }

/**
 * Lets the person sign in with Google, in the browser. In an office with Google Meet the same page asks for that, too, so
 * nobody goes to Google twice. Who says no to it there still gets in.
 */
export async function askGoogle({ server }: { server: string }, meet = false): Promise<GoogleSignIn> {
  if (!desktop.signInWithGoogle) throw new Error('Signing in with Google needs the desktop app.')
  const said = await post<{ challenge: string; client: string; public?: string; meet?: string; meets?: boolean; inApp?: boolean }>(server, 'google/challenge', {})
  const { challenge, client } = said
  meet ||= !!said.meets
  const open = meet ? said.meet : said.public // Google Meet needs a client of the office itself
  const link = !!open && !!desktop.googleByLink // the client without a secret sends people back with a link to the app
  const { value, nonce } = await newNonce(challenge, server)
  return { challenge, value, ...await desktop.signInWithGoogle({ nonce, client: link ? open : client, ...(link && { link }), ...(meet && { meet }), ...(said.inApp && { inApp: true }) }), ...(meet && { meet }) }
}

/** Lets the person connect Google Meet, once: this computer remembers it. Only for who wants it: signing in never asks. */
export async function allowMeet({ server, login, you: { email = '' } }: Session, asks: () => void) {
  const { token } = login
  const kept = savedMeet(server, email)
  if (kept) {
    try {
      await post(server, 'meet', { token, grant: kept })
      return
    } catch (error) {
      if (error instanceof NoAnswer || error instanceof Refused) throw error
      forgetMeet() // it is over
    }
  }
  asks()
  const { grant } = await post<{ grant?: string }>(server, 'meet', { ...await askGoogle({ server }, true), token })
  if (grant) saveMeet({ server, email, grant })
}

/**
 * Signing out of the office ends its Google Meet, too: it is one session. Google forgets the permission as well. Also for
 * who did not walk in yet. Without an answer, what this computer kept is gone anyway.
 */
export function endMeetToo() {
  const login = savedLogin()
  if (!login || login.guest) return
  const kept = keptMeet()
  void post(login.server, 'meet', { token: login.token, grant: kept?.server === login.server ? kept.grant : undefined, forget: true }).catch(() => {})
}

export async function finishGoogle({ server, door }: Found, google: GoogleSignIn) {
  const answer = await post<Answer>(server, 'login', { ...google, token: savedFor(server)?.token })
  if (answer.grant && answer.you.email) saveMeet({ server, email: answer.you.email, grant: answer.grant })
  return signedIn({ server, salt: door.auth.salt, token: answer.token, secret: answer.key }, answer)
}

/** Half of an invitation: the link. The code comes separately. */
export type Invitation = { server: string; id: string; secret: string }
/** An invitation that somebody opened. Nothing happens with it before they type the code. */
export const invitation = signal<Invitation | undefined>(undefined)

/** Reads the link of an invitation: the one for the browser, or the one that opens this app, whatever its scheme is called. */
export function readInvitation(link: string): Invitation | undefined {
  const text = link.trim()
  if (text.length > 2000) return
  const web = /^(https?:\/\/[^?#\s]+)\/join\/(guest-[0-9a-f]{32})#([\w-]{20,})$/i.exec(text)
  if (web) return { server: web[1], id: web[2], secret: web[3] }
  const app = /^([a-z][a-z0-9+.-]*):\/\/join\/(guest-[0-9a-f]{32})\?server=([^&#\s]+)#([\w-]{20,})$/i.exec(text)
  if (!app || /^https?$/i.test(app[1])) return
  try { return { server: decodeURIComponent(app[3]), id: app[2], secret: app[4] } } catch { return }
}

export async function join({ server, door }: Found, { id, secret }: Invitation, code: string, name: string) {
  const { link, proof } = await fromInvitation(id, secret, code)
  const answer = await post<Answer>(server, 'login', { invitation: id, link, proof, name, token: savedFor(server)?.token })
  return signedIn({ server, salt: door.auth.salt, token: answer.token, secret: answer.key, guest: true }, answer)
}

/** What admins do with guests. The answer is always who there is now. */
export type Guest = { id: string; name: string; full: string; by: string; until: number; open: number; state: 'invited' | 'locked' | 'joined' }
type GuestRequest =
  | { do: 'list' }
  | { do: 'add'; id: string; name: string; days: number; link: string; proof: string }
  | { do: 'extend'; id: string; days: number }
  | { do: 'remove'; id: string }
export const guests = ({ server, login }: Session, what: GuestRequest) => post<Guest[]>(server, 'guests', { token: login.token, ...what })
export const invitationLink = ({ server }: Session, id: string, secret: string) => `${server}/join/${id}#${secret}`
