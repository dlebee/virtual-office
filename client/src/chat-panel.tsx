import { ArrowLeft, ImagePlay, MapPin, Search, Send, Smile, UserPlus, X } from 'lucide-preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { chats, show, shown, unread, writing } from './chat'
import { IconButton } from './controls'
import { gifIn, gifMessage } from './gifs'
import { invite, me, myself, say, state } from './office'
import { EmojiPicker, GifPicker } from './pickers'
import { areaName, type Plan, spotName } from './plan'
import type { Config } from './types'

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const day = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
const ONLY_EMOJI = /^(\p{Extended_Pictographic}|\p{Emoji_Component}|\s){1,12}$/u
const isLarge = (text: string) => ONLY_EMOJI.test(text) && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(text)

type Props = { config: Config; plan: Plan; close: () => void; find: (person: string) => void }

export function ChatPanel({ config, plan, close, find }: Props) {
  const [text, setText] = useState('')
  const [picker, setPicker] = useState<'emoji' | 'gif'>()
  const [wanted, setWanted] = useState<string>() // while searching
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const channel = shown.value
  const messages = chats.value[channel] ?? []
  useLayoutEffect(() => { setText(''); setPicker(undefined); setWanted(undefined) }, [channel])
  useEffect(() => { if (wanted === undefined) end.current?.scrollIntoView({ block: 'end' }) }, [channel, messages.length, wanted])
  useLayoutEffect(() => input.current?.focus(), [writing.value, wanted === undefined])

  const otherIn = (id: string) => (id.startsWith('dm/') ? id.split('/').slice(1).find((p) => p !== myself.value) : undefined)
  const nameOf = (id: string) => {
    const [kind, ...rest] = id.split('/')
    if (kind === 'area') return rest[0] === 'hall' ? 'Everyone' : areaName(config, rest[0])
    if (kind === 'spot') return spotName(plan.spots.find((s) => s.id === rest.join('/')) ?? { name: 'Meeting', size: 0 })
    if (kind === 'ghost') return '👻 Ghost meeting'
    const other = otherIn(id)
    return state.value?.people.find((p) => p.user === other)?.called ?? chats.value[id]?.find((m) => m.from === other)?.name ?? 'Somebody who left'
  }
  const channels = Object.keys(chats.value)
  if (channel && !channels.includes(channel)) channels.push(channel) // a chat nobody wrote in yet

  const submit = () => {
    if (!text.trim() || !channel) return
    void say(channel, text.trim())
    setText('')
    setPicker(undefined)
    input.current?.focus()
  }
  const insert = (emoji: string) => {
    const [from, to] = [input.current?.selectionStart ?? text.length, input.current?.selectionEnd ?? text.length]
    setText(text.slice(0, from) + emoji + text.slice(to))
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(from + emoji.length, from + emoji.length)
    })
  }
  const words = wanted?.trim().toLowerCase()
  const found = words ? Object.entries(chats.value)
    .flatMap(([id, list]) => list.filter((m) => !gifIn(m.text) && `${m.name} ${m.text}`.toLowerCase().includes(words)).map((m) => ({ ...m, id })))
    .sort((a, b) => b.at - a.at).slice(0, 100) : []

  const other = state.value?.people.find((p) => p.user === otherIn(channel))
  const mine = state.value?.people.find((p) => p.id === me.value)
  return (
    <aside class="chat" aria-label="Chat" onKeyDown={(e) => {
      if (e.key !== 'Escape') return
      if (picker) setPicker(undefined)
      else if (wanted !== undefined) setWanted(undefined)
      else close()
    }}>
      {wanted !== undefined ? (
        <header>
          <IconButton small label="Stop searching" icon={ArrowLeft} onClick={() => setWanted(undefined)} />
          <input type="search" autofocus aria-label="Search all chats" placeholder="Search all chats" value={wanted} onInput={(e) => setWanted(e.currentTarget.value)} />
        </header>
      ) : (
        <header>
          <h2>{nameOf(channel)}{other && <small> {other.away ? 'away' : 'online'}</small>}</h2>
          {other && mine?.spot && other.spot !== mine.spot && <IconButton small label={`Invite ${other.name} to this meeting`} icon={UserPlus} onClick={() => invite(other.id)} />}
          {other && <IconButton small label={`Show ${other.name} on the map`} icon={MapPin} onClick={() => find(other.id)} />}
          <IconButton small label="Search all chats" icon={Search} onClick={() => setWanted('')} />
          <IconButton small label="Close chat" icon={X} onClick={close} />
        </header>
      )}
      {wanted !== undefined ? (
        <div class="messages">
          {found.map((m, i) => (
            <button key={i} class="result" onClick={() => { setWanted(undefined); show(m.id) }}>
              <small>{m.name} · {nameOf(m.id)} · {day.format(m.at)}, {time.format(m.at)}</small>{m.text}
            </button>
          ))}
          {found.length === 0 && <p class="hint">{words ? 'Nothing found.' : 'Your messages are searched on this computer. The server cannot read them.'}</p>}
        </div>
      ) : <>
        <div class="tabs" role="tablist">
          {channels.map((id) => (
            <button key={id} role="tab" aria-selected={id === channel} onClick={() => show(id)}>
              {nameOf(id)}{unread.value[id] ? <b class="count">{unread.value[id]}</b> : null}
            </button>
          ))}
        </div>
        <div class="messages" aria-live="polite">
          {messages.length === 0 && (
            <p class="hint">{channel.startsWith('ghost/') ? 'Only the people in this ghost meeting can read this. It is gone when it ends.'
              : channel.startsWith('spot/') ? 'Only people at this spot can read this. It is gone when everyone leaves.'
              : channel.startsWith('dm/') ? `Only you and ${nameOf(channel)} see this chat.` : 'No messages yet.'}</p>
          )}
          {messages.map((m, i) => {
            const before = messages[i - 1]
            const newDay = !before || day.format(before.at) !== day.format(m.at)
            const gif = gifIn(m.text)
            return <>
              {newDay && <small class="day">{day.format(m.at)}</small>}
              <div key={i} class={`message ${m.from === myself.value ? 'mine' : ''}`}>
                {(newDay || before?.from !== m.from) && <small>{m.from === myself.value ? 'You' : m.name} · {time.format(m.at)}</small>}
                {gif ? <img src={gif} alt="GIF" referrerpolicy="no-referrer" onLoad={() => end.current?.scrollIntoView({ block: 'end' })} /> : <p class={isLarge(m.text) ? 'large' : ''}>{m.text}</p>}
              </div>
            </>
          })}
          <div ref={end} />
        </div>
        {picker === 'emoji' && <EmojiPicker picked={insert} />}
        {picker === 'gif' && <GifPicker gifs={config.gifs} picked={(gif) => { void say(channel, gifMessage(gif)); setPicker(undefined); input.current?.focus() }} />}
        <form onSubmit={(e) => { e.preventDefault(); submit() }}>
          <textarea ref={input} rows={2} maxLength={2000} aria-label={`Message to ${nameOf(channel)}`} placeholder={`Message ${nameOf(channel)}`} value={text}
            onInput={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit() } }} />
          <div class="tools">
            <IconButton small label="Emoji" icon={Smile} onClick={() => setPicker(picker === 'emoji' ? undefined : 'emoji')} />
            <IconButton small label="GIF" icon={ImagePlay} onClick={() => setPicker(picker === 'gif' ? undefined : 'gif')} />
            <span />
            <IconButton small label="Send" icon={Send} onClick={submit} />
          </div>
        </form>
      </>}
    </aside>
  )
}
