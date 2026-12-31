import { useEffect, useState } from 'preact/hooks'
import { AVATARS, COLORS, faces } from './avatars'
import { portrait } from './portrait'

type Look = { avatar: string; color: string }

/** Somebody as a circle. */
export function Face({ avatar, color, away }: Look & { away?: boolean }) {
  const [picture, setPicture] = useState(faces[avatar]) // in no particular color, until ours is made
  useEffect(() => {
    let there = true
    void portrait(avatar, color).then((made) => { if (there) setPicture(made) }, () => {})
    return () => { there = false }
  }, [avatar, color])
  return (
    <span class="face" style={{ '--color': `#${color}` }}>
      <img src={picture} alt="" />
      {away !== undefined && <i class={away ? 'away' : ''} />}
    </span>
  )
}

/** `shown` is what they look like now, also if they did not choose a color. */
export function LookPicker({ look, shown, picked }: { look: Look; shown: Look; picked: (look: Look) => void }) {
  return (
    <div class="look">
      <div class="avatars" role="group" aria-label="Your avatar">
        {AVATARS.map((avatar) => (
          <button type="button" key={avatar} title={avatar} aria-label={avatar} aria-pressed={avatar === shown.avatar} onClick={() => picked({ ...look, avatar })}>
            {avatar === shown.avatar ? <Face {...shown} /> : <span class="face"><img src={faces[avatar]} alt="" /></span>}
          </button>
        ))}
      </div>
      <div class="colors" role="group" aria-label="Your color">
        {COLORS.map((color) => (
          <button type="button" key={color} aria-label={`Color ${color}`} aria-pressed={color === shown.color} style={{ background: `#${color}` }} onClick={() => picked({ avatar: shown.avatar, color })} />
        ))}
      </div>
    </div>
  )
}
