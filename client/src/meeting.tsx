import { type Participant, Track } from 'livekit-client'
import { MicOff } from 'lucide-preact'
import { useEffect, useRef } from 'preact/hooks'
import type { looksOf } from './avatars'
import { directChannel, show } from './chat'
import { Face } from './face'
import { offer, call, callChanges, me, myself } from './office'
import { showing } from './reactions'
import type { Scene } from './scene'
import type { Person } from './types'

function Video({ participant, mirrored }: { participant: Participant; mirrored: boolean }) {
  const element = useRef<HTMLVideoElement>(null)
  const publication = participant.getTrackPublication(Track.Source.Camera)
  const track = publication?.isMuted ? undefined : publication?.track
  useEffect(() => {
    const video = element.current
    if (!video || !track) return
    track.attach(video)
    return () => { track.detach(video) }
  }, [track])
  return track ? <video ref={element} class={mirrored ? 'mirrored' : ''} muted playsInline autoplay /> : null
}

/** The people of a meeting next to each other, as large as fits. */
export function MeetingGrid({ people, looks, small }: { small?: boolean; people: Person[]; looks: ReturnType<typeof looksOf> }) {
  void callChanges.value
  const columns = Math.ceil(Math.sqrt(people.length))
  const rows = Math.ceil(people.length / columns)
  return (
    <div class={`grid ${small ? 'small' : ''}`} style={{ '--columns': columns, '--rows': rows }}>
      {people.map((person) => {
        const mine = person.id === me.value
        const participant = mine ? call.room?.localParticipant : call.room?.remoteParticipants.get(person.id)
        return (
          <figure key={person.id} class={participant?.isSpeaking ? 'speaking' : ''}>
            <Face {...looks.get(person.id)!} />
            {participant && <Video participant={participant} mirrored={mine} />}
            {showing.value[person.id] && <span class="reaction">{showing.value[person.id].emoji}</span>}
            <figcaption>
              {participant && !participant.isMicrophoneEnabled && <MicOff size={14} aria-label="Muted" />}
              {mine || person.user === myself.value ? `${person.name} (you)` : <button class="plain" title={`Chat with ${person.name}`} onClick={() => show(directChannel(myself.value, person.user))}>{person.name}</button>}{!participant && offer.value?.provider !== 'meet' && ' · joining…'}
            </figcaption>
          </figure>
        )
      })}
    </div>
  )
}

/** Above somebody on the map. */
export function Card({ scene, person, video }: { scene: Scene; person: Person; video: boolean }) {
  const element = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scene.cards.set(person.id, element.current!)
    return () => { scene.cards.delete(person.id) }
  }, [scene, person.id])
  void callChanges.value
  const mine = person.id === me.value
  const participant = mine ? call.room?.localParticipant : call.room?.remoteParticipants.get(person.id)
  return (
    <div ref={element} class={`card ${participant?.isSpeaking ? 'speaking' : ''} ${person.away ? 'away' : ''}`}>
      {showing.value[person.id] && <em class="reaction">{showing.value[person.id].emoji}</em>}
      {video && participant && <Video participant={participant} mirrored={mine} />}
      {mine || person.user === myself.value
        ? <span>{person.name} (you){participant && !participant.isMicrophoneEnabled && ' 🔇'}</span>
        : <button title={`Chat with ${person.name}`} onClick={() => show(directChannel(myself.value, person.user))}>{person.name}{participant && !participant.isMicrophoneEnabled && ' 🔇'}</button>}
    </div>
  )
}

