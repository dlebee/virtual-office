import { useEffect, useLayoutEffect, useState } from 'preact/hooks'
import { ArrowDown, ArrowUp, Puzzle, X } from 'lucide-preact'
import { IconButton } from '../controls'
import { keyFor } from '../desktop'
import type { Scene } from '../scene'
import type { BoardConfig, Offset } from '../types'
import { boardAt } from './board'
import { drawingAt } from './drawing'
import { allZones, cityOf, type Clock, clocks } from './clock'
import { broker, draw, example, ours, render, review, worldClock, type Package } from './host'
import { changeColor, dollars, forget, lineColors, lines, type Move, moved, prices, search, signed, type Row } from './markets'

type Shared = BoardConfig & Offset
type Board = Omit<BoardConfig, 'place'> & Offset & { place?: BoardConfig['place']; id: string; pkg: Package; shared?: boolean }
type Props = { scene: Scene; office: string; shared: Shared[]; selected: string; open: (id: string) => void }
const SIZES = [['Small', 0.6], ['Normal', 1], ['Large', 1.5]] as const
const sharedId = (config: BoardConfig) => JSON.stringify([config.source, config.tokens, config.place])

function Tokens({ board, save }: { board: Board; save: (board: Board) => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Awaited<ReturnType<typeof search>>>([])
  const [status, setStatus] = useState('')
  useEffect(() => {
    setResults([])
    setStatus('')
    if (query.trim().length < 2) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setStatus('Searching…')
      try {
        const found = await search(broker(board.pkg, controller.signal), query.trim())
        if (controller.signal.aborted) return
        setResults(found)
        setStatus(found.length ? '' : 'No tokens found.')
      } catch (e) { if (!controller.signal.aborted) setStatus((e as Error).message) }
    }, 450)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, board.pkg])
  return <>
    <input type="search" aria-label="Search CoinGecko" placeholder="Search CoinGecko by token or symbol" value={query} onInput={e => setQuery(e.currentTarget.value)} />
    {status && <small role="status">{status}</small>}
    {results.map(coin => <button key={coin.id} disabled={board.tokens.includes(coin.id)} onClick={() => {
      save({ ...board, tokens: [...board.tokens, coin.id] })
      setQuery('')
      setResults([])
    }}>+ {coin.name} · {coin.symbol} ({coin.id})</button>)}
  </>
}

function Permissions({ pkg }: { pkg: Package }) {
  return <details><summary>Approved URLs · GET only</summary>{pkg.requests.map(p => <code key={p}>{p}</code>)}<small>SHA-256 {pkg.sha256}</small></details>
}

function Chart({ move, label }: { move: Move; label: string }) {
  const { cex, dex } = lines(move, 180, 40)
  return <svg viewBox="-3 -3 186 46" aria-label={label} fill="none" stroke-linejoin="round">
    <path d={dex} stroke={lineColors.dex} stroke-width="5" /><path d={cex} stroke={lineColors.cex} stroke-width="1.75" />
  </svg>
}

function Active({ board, office, scene, visible, save, move, remove, placing, draft }: {
  board: Board; office: string; scene: Scene; placing: boolean; draft: boolean; visible: boolean; save: (board: Board) => void; move: () => void; remove: () => void
}) {
  const custom = board.pkg.api === 'board/1'
  const drawn = board.pkg.api === 'drawing/1'
  const clock = board.source === worldClock
  const [drawing, setDrawing] = useState('')
  const [times, setTimes] = useState<Clock[]>([])
  const sizeKey = keyFor('office.boardSize.' + office + '.' + (board.shared ? board.source + '.' + board.place : board.id))
  const [size, setSize] = useState(() => SIZES.find(([, s]) => s === Number(localStorage.getItem(sizeKey)))?.[1] ?? 1)
  const zonesKey = keyFor('office.clocks.' + office)
  const [mine, setMine] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(zonesKey) ?? '[]') } catch { return [] } })
  const keep = (zones: string[]) => { localStorage.setItem(zonesKey, JSON.stringify(zones)); setMine(zones) }
  const [lines, setLines] = useState<string[]>(['Loading…'])
  const tokens = custom || drawn ? board.tokens : [...board.tokens].sort()
  const items = JSON.stringify(tokens)
  const [rows, setRows] = useState<Row[]>([])
  const [refresh, setRefresh] = useState(0)
  const [asOf, setAsOf] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    if (draft) return
    if (drawn) {
      let timer = 0
      const tick = async () => {
        timer = window.setTimeout(tick, 60_050 - (Date.now() % 60_000)) // right after the next minute begins
        const now = clocks(clock ? board.tokens : [], clock ? mine : [])
        setTimes(now)
        const told = [...board.tokens.map((id) => ['item', id]), ...now.map((c) => ['clock', c.name, c.minute, c.day, Number(c.local)])]
        const next = await draw(board.pkg, told, controller.signal).catch((e) => { if (!controller.signal.aborted) console.warn(board.pkg.name, 'does not draw:', e) })
        if (next && !controller.signal.aborted) setDrawing(next)
      }
      void tick()
      return () => { clearTimeout(timer); controller.abort() }
    }
    const load = async () => {
      if (custom) {
        try {
          const next = await render(board.pkg, board.tokens, controller.signal)
          if (!controller.signal.aborted) setLines(next)
        } catch (e) {
          if (!controller.signal.aborted) setLines([(e as Error).message])
        }
      } else {
        const next = await Promise.all(board.tokens.map(id => prices(board.pkg, id, controller.signal)))
        if (!controller.signal.aborted) setRows(next)
      }
      if (!controller.signal.aborted) {
        setAsOf(new Date().toLocaleTimeString())
      }
    }
    void load()
    const timer = setInterval(load, custom ? 15 * 60_000 : 60_000)
    return () => { clearInterval(timer); controller.abort() }
  }, [items, mine, board.pkg, refresh, draft])
  useLayoutEffect(() => {
    const ordered = board.tokens.flatMap(id => rows.filter(row => row.id === id))
    const model = drawn ? drawingAt(board.id, board, drawing, placing) : boardAt(board.id, board, board.pkg.name, ordered, custom ? lines : undefined, placing)
    model.scale.setScalar(size)
    if (draft) model.visible = false
    return scene.addBoard(model, placing ? (p: Offset) => save({ ...board, ...p }) : undefined)
  }, [scene, board, size, rows, lines, drawing, custom, placing, draft])
  function shift(index: number, by: number) {
    const tokens = [...board.tokens]
    const [id] = tokens.splice(index, 1)
    tokens.splice(index + by, 0, id)
    save({ ...board, tokens })
  }
  if (!visible) return null
  return <>
    <b>{clock ? '🕐' : '🦎'} {board.pkg.name}</b>
    <small>{board.shared ? 'Managed by this office' : 'Only on this device'} · {board.source} · ({board.x.toFixed(1)}, {board.z.toFixed(1)})</small>
    {custom && <section>{lines.map((line, i) => <p key={i}>{line}</p>)}</section>}
    {board.tokens.map((id, index) => {
      const row = rows.find(r => r.id === id)
      const there = times.find(t => t.id === id)
      return <section key={id}>
        <div><b>{there?.name ?? row?.symbol ?? id} {there?.time} {row && dollars(row.price)}</b>
          {!board.shared && <span>
            {index > 0 && <IconButton small icon={ArrowUp} label={'Move ' + id + ' up'} onClick={() => shift(index, -1)} />}
            {index < board.tokens.length - 1 && <IconButton small icon={ArrowDown} label={'Move ' + id + ' down'} onClick={() => shift(index, 1)} />}
            <IconButton small icon={X} label={'Remove ' + id} onClick={() => save({ ...board, tokens: board.tokens.filter(t => t !== id) })} /></span>}</div>
        {clock ? <small>{there?.day}</small> : custom || drawn ? null : !row ? 'Loading…' : row.error ? <small>{row.error}</small> :
          <>
            <div class="moves">{([['24h', row.day], ['7d', row.week]] as const).map(([period, move]) => <figure key={period}>
              <figcaption>{period} <b style={{ color: changeColor(move?.change) }}>{moved(move?.change)}</b></figcaption>
              {move && <Chart move={move} label={period === '24h' ? '24 hour chart' : '7 day chart'} />}
              {move && <small>{dollars(move.low)} – {dollars(move.high)}</small>}
            </figure>)}</div>
            <small><i style={{ background: lineColors.cex }} />{row.cex ?? 'No exchange'} {row.cex && dollars(row.price)}</small>
            <small><i style={{ background: lineColors.dex }} />{row.dex ? `${row.dex.name} ${dollars(row.dex.price)}${row.dex.gap == null ? '' : ` (${signed(row.dex.gap)})`}` : 'No DEX pool'}</small>
          </>}
      </section>
    })}
    {!board.shared && !clock && board.tokens.length < 4 && (custom || drawn ? <form onSubmit={e => {
      e.preventDefault()
      const value = String(new FormData(e.currentTarget).get('value'))
      if (!board.tokens.includes(value)) save({ ...board, tokens: [...board.tokens, value] })
      e.currentTarget.reset()
    }}><input name="value" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={100} aria-label="Board item" placeholder="Item ID" /><button>Add item</button></form> : <Tokens board={board} save={save} />)}
    {clock && <>
      {times.filter(t => t.local || mine.includes(t.id)).map(t => <section key={t.id}>
        <div><b>{t.name} {t.time}</b>{!t.local && <span><IconButton small icon={X} label={'Remove ' + t.name} onClick={() => keep(mine.filter(z => z !== t.id))} /></span>}</div>
        <small>{t.day}</small>
      </section>)}
      {mine.length < 4 && <select aria-label="Add a time zone" value="" onChange={e => { const zone = e.currentTarget.value; e.currentTarget.value = ''; if (zone) keep([...mine, zone]) }}>
        <option value="">+ Add a time zone for yourself</option>
        {allZones.map(([part, zones]) => <optgroup key={part} label={part}>{zones.filter(z => !mine.includes(z)).map(z => <option key={z} value={z}>{cityOf(z)}</option>)}</optgroup>)}
      </select>}
      <small>Only you see the ones that you add. Your own time is there by itself, if no other clock shows it.</small>
    </>}
    <div class="sizes" role="group" aria-label="Size"><small>Size, only for you</small>
      {SIZES.map(([name, s]) => <button key={name} aria-pressed={size === s} onClick={() => { localStorage.setItem(sizeKey, String(s)); setSize(s) }}>{name}</button>)}</div>
    <small>{!custom && !drawn && 'The percentages are of the exchange. DEX says how far the pool is from it.'} {asOf && 'Checked ' + asOf}</small>
    {!drawn && <Permissions pkg={board.pkg} />}
    <div>{!drawn && <button onClick={() => { forget(); setRefresh(refresh + 1) }}>Refresh</button>}
      {!board.shared && <button onClick={move}>Move</button>}
      <button onClick={remove}>{board.shared ? 'Disable' : 'Uninstall'}</button></div>
  </>
}

export function Extensions({ scene, office, shared, selected, open }: Props) {
  const key = keyFor('office.boards.' + office)
  const [boards, setBoards] = useState<Board[]>(() => {
    try {
      const saved: Board[] = JSON.parse(localStorage.getItem(key) ?? '[]')
      return saved.flatMap(old => {
        if (old.source === worldClock && old.pkg.sha256 !== ours[worldClock].sha256) return [] // the office puts the new one there
        const b = ours[old.source] ? { ...old, pkg: { ...old.pkg, ...ours[old.source] } } : old // it is as new as the app
        if (!b.shared) return [b]
        const config = shared.find(c => sharedId(c) === b.id)
        return config ? [{ ...b, ...config }] : []
      })
    } catch { return [] }
  })
  const [source, setSource] = useState('')
  const [candidate, setCandidate] = useState<{ pkg: Package; config?: Shared }>()
  const [moving, setMoving] = useState<Board>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [controller] = useState(() => new AbortController())
  useEffect(() => () => controller.abort(), [controller])
  // The boards that come with the app are no code of others, so they are simply there when the office has them. Who does not
  // want one can turn it off, and that stays.
  useEffect(() => {
    const off: string[] = JSON.parse(localStorage.getItem(key + '.off') ?? '[]')
    const wanted = shared.filter((c) => ours[c.source] && !off.includes(sharedId(c)) && !boards.some((b) => b.id === sharedId(c)))
    for (const source of new Set(wanted.map((c) => c.source))) review(source, controller.signal).then((pkg) => {
      setBoards((now) => [...now, ...wanted.filter((c) => c.source === source && !now.some((b) => b.id === sharedId(c))).map((c) => ({ ...c, id: sharedId(c), pkg, shared: true }))])
    }, (e) => { if (!controller.signal.aborted) console.warn('The board of this office does not work:', e) })
  }, [])
  function turnOff(board: Board) {
    if (board.shared) localStorage.setItem(key + '.off', JSON.stringify(shared.map(sharedId).filter((id) => id === board.id || !boards.some((b) => b.id === id))))
    change(boards.filter((b) => b !== board), 'list')
  }
  function change(next: Board[], id: string) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setBoards(next)
      setCandidate(undefined)
      setMoving(undefined)
      setError('')
      open(id)
    } catch { setError('Could not save boards on this device.') }
  }
  function save(board: Board) {
    change([...boards.filter(b => b.id !== board.id), board], board.id)
  }
  const draft = moving && !boards.some(b => b.id === moving.id) ? moving : undefined
  useEffect(() => {
    if (!moving) return
    const cancel = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoving(undefined) }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [moving])
  async function preview(name: string, config?: Shared) {
    setBusy(true)
    setError('')
    try { setCandidate({ pkg: await review(name, controller.signal), config }) }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  function approve() {
    if (!candidate) return
    const { pkg, config } = candidate
    if (config) {
      const off: string[] = JSON.parse(localStorage.getItem(key + '.off') ?? '[]')
      localStorage.setItem(key + '.off', JSON.stringify(off.filter((id) => id !== sharedId(config))))
      return save({ ...config, id: sharedId(config), pkg, shared: true })
    }
    setMoving({ id: crypto.randomUUID(), source: pkg.source, pkg, x: 0, z: 0, tokens: pkg.source === worldClock ? ['central', 'pacific'] : [] })
    setCandidate(undefined)
  }
  const close = () => { setMoving(undefined); setCandidate(undefined); setError(''); open('') }
  const list = selected === 'list'
  return <div class="extensions" onKeyDown={e => { if (e.key === 'Escape') close() }}>
    {!selected && <IconButton label="Extensions" icon={Puzzle} onClick={() => open('list')} />}
    <aside hidden={!selected} aria-label="Extensions">
      <div><button class="plain" onClick={() => { close(); open('list') }}><b>Extensions</b></button><IconButton small label="Close extensions" icon={X} onClick={close} /></div>
      {error && <p class="problem" role="alert">{error}</p>}
      {moving ? <p>Move the pointer to preview {moving.pkg.name}. Click to place or press Esc to cancel.</p>
        : list && (candidate ? <>
          <b>{candidate.pkg.name} · {candidate.pkg.source}</b>
          {candidate.pkg.api === 'drawing/1' ? <small>It draws itself in the office and asks nothing from the internet.</small> : <small>Allow requests directly from this device? {candidate.pkg.api === 'board/1' ? 'The plugin can send configured token IDs to the listed URLs.' : 'Searches, token IDs and market pairs go to the listed URLs.'} {candidate.pkg.api === 'board/1' ? 'Refreshes every 15 minutes' : 'Refreshes every minute'} while in the office.</small>}
          {candidate.pkg.requests.map(p => <code key={p}>{p}</code>)}
          <small>SHA-256 {candidate.pkg.sha256}</small>
          <button class="gold" onClick={approve}>{candidate.config ? 'Approve and enable' : 'Approve and place'}</button>
          <button onClick={() => setCandidate(undefined)}>Cancel</button>
        </> : <>
          {boards.map(b => <button key={b.id} onClick={() => open(b.id)}>{b.shared ? 'Office' : 'Personal'} · {b.pkg.name} · {b.tokens.join(', ')}</button>)}
          {shared.filter(c => !boards.some(b => b.id === sharedId(c))).map(c =>
            <button key={sharedId(c)} disabled={busy} onClick={() => preview(c.source, c)}>Review office board · {c.source} · {c.tokens.join(', ')} · {c.place}</button>)}
          <b>Personal boards</b>
          <button class="gold" disabled={busy} onClick={() => preview(example)}>🦎 Add Pocket Gecko</button>
          <small>Prices on an exchange and on a DEX in one chart, over 24 hours and 7 days. Pick up to four tokens.</small>
          <button class="gold" disabled={busy} onClick={() => preview(worldClock)}>🕐 Add World Clock</button>
          <small>The time in Central, Pacific, where you are, and where you like.</small>
          <input aria-label="GitHub source" value={source} placeholder="owner/repo@tag" onInput={e => setSource(e.currentTarget.value)} />
          <button disabled={busy || !source.trim()} onClick={() => preview(source.trim())}>Review from GitHub</button>
          <small>Reviewing a GitHub board downloads office.json and plugin.wasm from raw.githubusercontent.com.</small>
        </>)}
      {(draft ? [...boards, draft] : boards).map(board => <Active placing={moving?.id === board.id} draft={board === draft} key={board.id} board={board} office={office} scene={scene} visible={!moving && selected === board.id} save={save}
        move={() => setMoving(board)} remove={() => turnOff(board)} />)}
    </aside>
  </div>
}
