import { desktop } from './desktop'

/** Every version of the protocol from the oldest to the newest. What a new one means is in server/protocol.go. */
export type Protocol = { oldest: number; newest: number }

const OURS: Protocol = { oldest: 2, newest: 2 }
const UNSAID: Protocol = { oldest: 2, newest: 2 } // of servers from before they said it

/** Empty in the tests, which run without the desktop app. */
export const version = desktop.version ?? ''
/** What we say about ourselves when we sign in and when we connect. */
export const app = { protocol: OURS, version }

/** An app and a server that do not get along. */
export class WrongVersion extends Error {}

export function checkVersions(door: { protocol?: Protocol; version?: string }) {
  const theirs = door.protocol ?? UNSAID
  const us = `Your app${version && ` (${version})`}`
  if (OURS.newest < theirs.oldest) throw new WrongVersion(`${us} is too old for this office. Get the new one.`)
  if (OURS.oldest > theirs.newest) throw new WrongVersion(`${us} is too new for this office. Its server${door.version ? ` (${door.version})` : ''} needs an update.`)
}
