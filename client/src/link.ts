import { app } from './protocol'
import type { Session } from './server'
import type { CallInfo, Offset, State } from './types'

export type SealedMessage = { from: string; name: string; at: number; body: string }

type Request =
  | { type: 'robot' }
  | { type: 'provider'; place: string; provider: 'livekit' | 'meet' }
  | { type: 'join-livekit'; place: string }
  | { type: 'desk' | 'spot'; place: string; seat?: number }
  | { type: 'rest'; area: string; at: Offset }
  | { type: 'department'; team: string }
  | { type: 'departments'; team: string; also: string[] }
  | { type: 'back' | 'hallway' | 'open-shared' }
  | { type: 'add-spot'; area: string; name: string; size: number; minutes: number }
  | { type: 'remove-spot'; place: string }
  | { type: 'invite' | 'ghost-ask' | 'ghost-agree' | 'ghost-accept'; person: string }
  | { type: 'ghost-leave' }
  | { type: 'react'; reaction: string }
  | { type: 'walk'; area: string; at: Offset; spot: string; running: boolean }
  | { type: 'avatar'; avatar: string; color: string }
  | { type: 'away'; away: boolean }
  | { type: 'posture'; standing: boolean }
  | { type: 'chat'; channel: string; body: string }

export type Who = { name: string; team: string; also: string[]; avatar: string; color: string; computer: string }

type Handlers = {
  /** `user` is who we are, `id` is our character on this computer. */
  welcome: (id: string, user: string) => void
  state: (state: State) => void
  call: (call: CallInfo) => void
  invite: (from: string, spot: string) => void
  ghost: (kind: 'ask' | 'propose', from: string, person: string) => void
  react: (person: string, reaction: string) => void
  /** Somebody walks around without going anywhere else. */
  walk: (person: string, area: string, at: Offset, running: boolean) => void
  /** `all` replaces what was there; otherwise these are new. */
  chat: (channel: string, messages: SealedMessage[], all: boolean) => void
  chatClosed: (channel: string) => void
  error: (message: string) => void
  /** The connection ended for good, and why. */
  end: (reason: string) => void
}

const OPENED_ELSEWHERE = 4000
const REFUSED = 1008

/** The connection to the office. It reconnects by itself. */
export class Link {
  private socket?: WebSocket
  private closed = false
  private readonly session: Session
  private who: Who
  private readonly on: Handlers

  constructor(session: Session, who: Who, on: Handlers) {
    this.session = session
    this.who = who
    this.on = on
    this.connect()
  }

  private connect() {
    const { server, login } = this.session
    const socket = new WebSocket(`${server.replace(/^http/, 'ws')}/api/link`)
    this.socket = socket
    socket.onopen = () => socket.send(JSON.stringify({ type: 'hello', ...app, token: login.token, ...this.who }))
    socket.onmessage = ({ data }) => {
      const m = JSON.parse(data)
      switch (m.type) {
        case 'welcome': return this.on.welcome(m.id, m.user)
        case 'state': return this.on.state(m)
        case 'call': return this.on.call(m)
        case 'invite': return this.on.invite(m.from, m.spot)
        case 'ghost': return this.on.ghost(m.kind, m.from, m.person)
        case 'react': return this.on.react(m.person, m.reaction)
        case 'walk': return this.on.walk(m.person, m.area, m.at, !!m.running)
        case 'chat': return this.on.chat(m.channel, m.messages, false)
        case 'chat-open': return this.on.chat(m.channel, m.messages, true)
        case 'chat-close': return this.on.chatClosed(m.channel)
        case 'error': return this.on.error(m.message)
      }
    }
    socket.onclose = ({ code, reason }) => {
      if (this.closed) return
      if (code === OPENED_ELSEWHERE || code === REFUSED) {
        this.closed = true
        this.on.end(reason)
        return
      }
      this.on.error('Connection lost. Trying again…')
      setTimeout(() => { if (!this.closed) this.connect() }, 1500)
    }
  }

  send(request: Request) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(request))
  }

  /** Says it again after a lost connection, too. */
  belong(team: string, also: string[]) {
    this.who = { ...this.who, team, also }
    this.send({ type: 'departments', team, also })
  }

  close() {
    this.closed = true
    this.socket?.close()
  }
}
