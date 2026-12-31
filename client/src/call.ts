import { BaseKeyProvider, isE2EESupported, Room, RoomEvent, type RoomOptions } from 'livekit-client'
import CallWorker from './call-worker?worker'
import { callKey } from './keys'
import type { Session } from './server'
import type { CallInfo } from './types'

type Options = {
  session: () => Session
  /** Which microphone and so on to use. */
  settings: () => Promise<RoomOptions>
  /** Set listeners on a new room, before connecting. */
  prepare: (room: Room) => void
  /** Turn on the camera and microphone, once connected. */
  publish: (room: Room) => Promise<unknown>
  changed: () => void
  failed: (message: string) => void
}

/** One key for everybody in the call, like LiveKit's ExternalE2EEKeyProvider, but it goes to the worker as bytes. */
class SharedKey extends BaseKeyProvider {
  constructor(key: string) {
    super({ sharedKey: true, ratchetWindowSize: 0, failureTolerance: -1 })
    this.onSetEncryptionKey(new TextEncoder().encode(key) as unknown as CryptoKey) // see call-worker-key.ts
  }
}

/** The encrypted call of the meeting spot we are at. Going elsewhere ends it and starts another. */
export class Call {
  room?: Room
  private wanted?: CallInfo
  private worker?: Worker
  private queue = Promise.resolve()
  private readonly options: Options

  constructor(options: Options) {
    this.options = options
  }

  go(info: CallInfo) {
    this.wanted = info
    this.queue = this.queue.then(() => this.change(info)).catch((error) => {
      if (info === this.wanted) this.options.failed(String(error?.message ?? error)) // else they left while it started
    })
    return this.queue
  }

  private async change(info: CallInfo) {
    if (info !== this.wanted) return // they moved on already
    await this.hangUp()
    if (!info.room) return
    // Never fall back to an unencrypted call.
    if (!isE2EESupported()) throw new Error('This browser cannot encrypt calls end to end, so the call was not started.')
    const keyProvider = new SharedKey(await callKey(this.options.session().login, info.room))
    this.worker = new CallWorker()
    const room = new Room({
      ...(await this.options.settings()),
      adaptiveStream: true, // get everybody's picture only as large as it shows here, and none that does not show
      dynacast: true, // and do not send a size that nobody looks at
      publishDefaults: { videoEncoding: { maxBitrate: 1_200_000, maxFramerate: 30 } }, // of the largest size; LiveKit would take 1.7 Mbit/s
      encryption: { keyProvider, worker: this.worker },
    })
    this.room = room
    for (const event of [
      RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ParticipantEncryptionStatusChanged,
      RoomEvent.ActiveSpeakersChanged,
    ] as const) room.on(event, this.options.changed)
    this.options.prepare(room)
    await room.setE2EEEnabled(true)
    await room.connect(`${this.options.session().server}/media`, info.token)
    this.options.changed()
    await this.options.publish(room)
    this.options.changed()
  }

  private async hangUp() {
    const { room, worker } = this
    this.room = this.worker = undefined
    this.options.changed()
    await room?.disconnect()
    worker?.terminate()
  }

  end() {
    return this.go({ room: '', token: '' })
  }
}
