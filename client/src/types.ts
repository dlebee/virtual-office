import type { CenterpieceConfig } from './centerpiece'

export type CommonArea = { id: string; name: string; spots: number[] | null; center?: number }
/** The higher `center` is, the closer it is to the courtyard. */
/** `image` is where its logo is on the server, if it has one. */
export type Team = { id: string; name: string; desks: number; spots: number[] | null; center?: number; image?: string }
export type BoardConfig = { source: string; tokens: string[]; place: 'square-nw' | 'square-ne' | 'square-sw' | 'square-se' }
export type Config = {
  boards?: BoardConfig[]
  callProviders?: ('meet' | 'livekit')[]
  company: string
  /** Where its picture is on the server, if it has one. */
  image?: string
  hallwaySpots: number[] | null
  extraSpots: number
  /** Keys, by service. */
  gifs: { giphy?: string; klipy?: string }
  sharedOffices: { max: number; desks: number; spots: number[] | null }
  commonAreas: CommonArea[] | null
  teams: Team[] | null
  /** Missing in most offices, and on older servers. */
  centerpiece?: CenterpieceConfig | null
}

export type Offset = { x: number; z: number }
/** Someone in the building. Their desk stays theirs, wherever they are. */
export type Person = {
  /** One character. Somebody has one on each of their computers. */
  id: string
  /** Who it is: has the desk, and gets the direct messages. */
  user: string
  /** With the computer, if they are here with several. */
  name: string
  /** Without it. */
  called: string
  /** Their main department, and the others they are in. */
  team: string
  also: string[]
  avatar: string
  /** Of their clothes, like 5b9bd0. Empty if they did not choose. */
  color: string
  /** Not at their computer. */
  away: boolean
  desk: string
  spot: string
  seat: number
  /** Where they are now. */
  area: string
  /** Where in the area, once they walked away from their seat. */
  at: Offset | null
}
/** `until` is when it goes away if nobody comes, in ms; 0 while somebody is there. */
/** `place` is which of the places for added spots it has. */
export type ExtraSpot = { id: string; name: string; size: number; place: number; until: number }
export type State = {
  people: Person[]
  /** Which user has a desk, and whether they work standing up. */
  desks: Record<string, { id: string; name: string; standing?: boolean }>
  shared: string[]
  extra: ExtraSpot[]
  /** The hidden call we are in. Nobody else is told. */
  ghost: { id: string; members: string[] } | null
  /** Whether we have allowed Google Meet. */
  canMeet?: boolean
}
export type CallInfo = { place?: string; provider?: 'meet' | 'livekit'; starting?: boolean; meet?: string; room: string; token: string }

export const areaOf = (place: string) => place.split('/')[0]

export type DeviceKind = 'audioinput' | 'audiooutput' | 'videoinput'
/** What the settings of the desktop app say about calls. */
export type Devices = { picked: Partial<Record<DeviceKind, string>>; known: Partial<Record<DeviceKind, string[]>>; volume: number }
