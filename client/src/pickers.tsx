import emojiData from 'emoji-picker-element-data/en/emojibase/data.json?url'
import { useEffect, useRef, useState } from 'preact/hooks'
import { findGifs, type Gif, type Source, SOURCES } from './gifs'
import type { Config } from './types'

export function EmojiPicker({ picked }: { picked: (emoji: string) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef(picked)
  latest.current = picked
  useEffect(() => {
    let there = true
    void import('emoji-picker-element').then(({ Picker }) => {
      if (!there) return
      const picker = new Picker({ dataSource: emojiData })
      picker.className = 'light'
      picker.addEventListener('emoji-click', ({ detail }) => { if (detail.unicode) latest.current(detail.unicode) })
      host.current?.replaceChildren(picker)
    })
    return () => { there = false }
  }, [])
  return <div ref={host} class="emoji" />
}

export function GifPicker({ gifs, picked }: { gifs: Config['gifs']; picked: (gif: Gif) => void }) {
  const sources = (Object.keys(SOURCES) as Source[]).filter((s) => gifs[s])
  const [source, setSource] = useState(sources[0])
  const [words, setWords] = useState('')
  const [found, setFound] = useState<Gif[]>([])
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (!source) return
    const asking = new AbortController()
    const timer = setTimeout(() => {
      findGifs(source, gifs[source]!, words, asking.signal)
        .then((list) => { setFound(list); setProblem(list.length ? '' : 'Nothing found.') })
        .catch((error) => { if (!asking.signal.aborted) { setFound([]); setProblem(String(error?.message ?? error)) } })
    }, words ? 350 : 0)
    return () => { clearTimeout(timer); asking.abort() }
  }, [source, words])
  if (!source) return <p class="hint">GIFs need a free key from GIPHY or KLIPY. Whoever runs this office can add one on the server.</p>
  return (
    <div class="gifs">
      {sources.length > 1 && <div class="tabs">{sources.map((s) => <button type="button" key={s} aria-pressed={s === source} onClick={() => { setFound([]); setSource(s) }}>{SOURCES[s].name}</button>)}</div>}
      <input type="search" autofocus aria-label={SOURCES[source].hint} placeholder={SOURCES[source].hint} value={words} onInput={(e) => setWords(e.currentTarget.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
      <div class="found">{found.map((gif) => <button type="button" key={gif.url} title={gif.about} onClick={() => picked(gif)}><img src={gif.preview} alt={gif.about} loading="lazy" /></button>)}</div>
      {problem && <p class="hint">{problem}</p>}
      <small>Powered by {SOURCES[source].name}. It sees what you search for, and loads GIFs for everyone who reads them.</small>
    </div>
  )
}
