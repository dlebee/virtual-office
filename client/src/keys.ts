import { keyFor } from './desktop'

const ROUNDS = 600_000 // the same as in server/auth.go
const LOGIN = keyFor('office.login')
const INSIDE = keyFor('office.inside')

/**
 * Two things come out of the password. The proof goes to the server once, which answers with an access token (JWT)
 * that says who we are. The secret never leaves this computer: calls and chats are encrypted with keys made from it,
 * so the server cannot read them.
 */
export type Login = {
  server: string; salt: string; token: string; secret: string
  /** With Google the passphrase is asked for only once, so the next sign-in needs its proof from here. */
  proof?: string
  guest?: boolean
}

const encoder = new TextEncoder()
const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('')

async function derive(key: Uint8Array<ArrayBuffer>, purpose: string) {
  const hmac = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.sign('HMAC', hmac, encoder.encode(purpose))
}

export async function fromPassword(salt: string, password: string) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password.trim()), 'PBKDF2', false, ['deriveBits'])
  const master = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: ROUNDS }, material, 256))
  return { proof: hex(await derive(master, 'proof')), secret: hex(await derive(master, 'secret')) }
}

/** A code can come from somebody's writing, so it has nothing that looks like something else. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size))
const base64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))

/**
 * What Google puts in our ID token. The address that we are connected to is in it, so the token is no use for another
 * office. The value stays here until we sign in. The server makes the same in server/google.go.
 */
export async function newNonce(challenge: string, address: string) {
  if (!/^[A-Z2-7]{26}$/.test(challenge)) throw new Error('That server does not ask for Google in the right way.')
  const value = hex(random(32).buffer)
  return { value, nonce: hex(await crypto.subtle.digest('SHA-256', encoder.encode(`${challenge}\n${address}\n${value}`))) }
}

/**
 * From the two halves of an invitation: proofs for the server that we have the link, and that we have the code as
 * well, and what the key of the office is encrypted with. The server gets none of the halves.
 */
export async function fromInvitation(id: string, secret: string, code: string) {
  const link = hex(await derive(encoder.encode(secret), 'link'))
  const made = await fromPassword(id, `${secret}.${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`)
  const wrap = await crypto.subtle.importKey('raw', await derive(encoder.encode(made.secret), 'wrap'), 'AES-GCM', false, ['encrypt', 'decrypt'])
  return { link, proof: made.proof, wrap }
}

/** Everything for an invitation is made here. `link`, `proof` and `key` go to the server, `secret` and `code` to the guest. */
export async function newInvitation(login: Login) {
  const id = `guest-${hex(random(16).buffer)}`
  const secret = base64(random(32)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
  let code = ''
  while (code.length < 8) code += [...random(16)].filter((n) => n < 248).map((n) => LETTERS[n % 31]).join('')
  code = `${code.slice(0, 4)}-${code.slice(4, 8)}`
  const { link, proof, wrap } = await fromInvitation(id, secret, code)
  const iv = random(12)
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(id) }, wrap, encoder.encode(login.secret))
  return { id, secret, code, link, proof, key: base64(new Uint8Array([...iv, ...new Uint8Array(sealed)])) }
}

export async function openKey(id: string, wrap: CryptoKey, key: string) {
  const bytes = Uint8Array.from(atob(key), (c) => c.charCodeAt(0))
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: encoder.encode(id) }, wrap, bytes.slice(12))
    .catch(() => { throw new Error('The key in this invitation cannot be read. Ask for a new one.') }))
}

export function savedLogin(): Login | undefined {
  const text = localStorage.getItem(LOGIN)
  return text ? JSON.parse(text) : undefined
}
export const saveLogin = (login: Login) => localStorage.setItem(LOGIN, JSON.stringify(login))
export const forgetLogin = () => localStorage.removeItem(LOGIN)

/** Whether we were in the office when the app stopped; the desktop app then walks in again by itself. */
export const wasInside = () => localStorage.getItem(INSIDE) !== null
export const saveInside = (inside: boolean) => (inside ? localStorage.setItem(INSIDE, 'yes') : localStorage.removeItem(INSIDE))

/** Every meeting spot has its own key. */
export const callKey = async (login: Login, room: string) => hex(await derive(encoder.encode(login.secret), `call:${room}`))

const chatKey = async (login: Login, channel: string) =>
  crypto.subtle.importKey('raw', await derive(encoder.encode(login.secret), `chat:${channel}`), 'AES-GCM', false, ['encrypt', 'decrypt'])

// Who wrote it is part of what is protected, so the server cannot put words in somebody else's mouth.
const about = (channel: string, from: string) => encoder.encode(`${channel}|${from}`)

export async function encrypt(login: Login, channel: string, from: string, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: about(channel, from) }, await chatKey(login, channel), encoder.encode(text))
  return base64(new Uint8Array([...iv, ...new Uint8Array(data)]))
}

export async function decrypt(login: Login, channel: string, from: string, body: string) {
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
  const data = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: about(channel, from) }, await chatKey(login, channel), bytes.slice(12))
  return new TextDecoder().decode(data)
}
