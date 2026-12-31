import { Copy, X } from 'lucide-preact'
import { useEffect, useState } from 'preact/hooks'
import { IconButton, Popup } from './controls'
import { newInvitation } from './keys'
import { callRobot, robot, state } from './office'
import { type Guest, guests, invitationLink, openTo, type Session } from './server'

const TIMES: [number, string][] = [[1, '1 day'], [7, '1 week'], [30, '1 month'], [0, 'until removed']]
const HOUR = 3_600_000

function left(until: number) {
  if (!until) return 'until removed'
  const hours = Math.max(0, until - Date.now()) / HOUR
  return hours < 1 ? 'less than an hour left' : hours < 48 ? `${Math.round(hours)} hours left` : `${Math.round(hours / 24)} days left`
}
const about = (guest: Guest) => guest.state === 'locked' ? 'locked after too many wrong codes; remove it and make a new one'
  : guest.state === 'invited' ? `did not join yet · ${left(guest.until && guest.until < guest.open ? guest.until : guest.open)} to join` : left(guest.until)

/** Guests, for admins: who there is, and new invitations. */
export function GuestList({ session, close }: { session: Session; close: () => void }) {
  const [list, setList] = useState<Guest[]>()
  const [name, setName] = useState('')
  const [days, setDays] = useState(7)
  const [made, setMade] = useState<{ name: string; link: string; code: string }>()
  const [copied, setCopied] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  const ask = async (what: Parameters<typeof guests>[1]) => {
    setProblem('')
    try { setList(await guests(session, what)); return true } catch (error) { setProblem(error instanceof Error ? error.message : String(error)) }
  }
  useEffect(() => { void ask({ do: 'list' }) }, [])

  const invite = async () => {
    setBusy(true)
    const { id, secret, code, link, proof } = await newInvitation()
    if (await ask({ do: 'add', id, name: name.trim(), days, link, proof })) {
      setMade({ name: name.trim(), link: invitationLink(session, id, secret), code })
      setCopied('')
      setName('')
    }
    setBusy(false)
  }
  const copy = (what: string, text: string) => navigator.clipboard.writeText(text).then(() => setCopied(what), () => setProblem('Could not copy it.'))

  return (
    <Popup label="Guests" wide close={close}>
      <h2>Guests</h2>
      <div class="places">
        {list?.map((guest) => (
          <div class="row" key={guest.id} data-guest={guest.name}>
            <span>{guest.name}{guest.full && guest.full !== guest.name && ` · joined as ${guest.full}`} <small>{about(guest)}</small><small>invited by {guest.by}</small></span>
            <select aria-label={`More time for ${guest.name}`} value="" onChange={(e) => { const more = Number(e.currentTarget.value); e.currentTarget.value = ''; void ask({ do: 'extend', id: guest.id, days: more }) }}>
              <option value="" disabled>More time</option>
              {TIMES.map(([n, text]) => <option key={n} value={n}>{n ? `+ ${text}` : text}</option>)}
            </select>
            <IconButton small label={guest.state === 'joined' ? `Remove ${guest.name}` : `Cancel the invitation of ${guest.name}`} icon={X} onClick={() => void ask({ do: 'remove', id: guest.id })} />
          </div>
        ))}
        {list?.length === 0 && <p class="hint">Nobody is invited.</p>}
      </div>
      {made ? (
        <div class="once" role="status">
          <b>Send {made.name} both, best in two ways. You only see them now.</b>
          <code>{made.link}</code>
          <button type="button" onClick={() => void copy('link', made.link)}><Copy size={14} /> {copied === 'link' ? 'Copied' : 'Copy the link'}</button>
          <code class="code">{made.code}</code>
          <button type="button" onClick={() => void copy('code', made.code)}><Copy size={14} /> {copied === 'code' ? 'Copied' : 'Copy the code'}</button>
          {openTo(session.server) === 'computer' && <small>This link only works on this computer, as you are connected to {session.server}.</small>}
          <button type="button" class="gold" onClick={() => setMade(undefined)}>Done</button>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void invite() }}>
          <label>Name<input name="guest" required maxLength={40} value={name} onInput={(e) => setName(e.currentTarget.value)} autocomplete="off" /></label>
          <label>For how long
            <select aria-label="For how long" value={days} onChange={(e) => setDays(Number(e.currentTarget.value))}>
              {TIMES.map(([n, text]) => <option key={n} value={n}>{text}</option>)}
            </select>
          </label>
          <button class="gold" disabled={busy}>{busy ? 'Making it…' : 'Invite'}</button>
        </form>
      )}
      {problem && <p class="problem" role="alert">{problem}</p>}
      <div class="row robot">
        <span><b>Test robot</b><small>Nobody around? It walks in, comes to your meeting spot and copies your moves. If somebody answers for it, you can write to it.</small></span>
        <button type="button" onClick={callRobot}>{state.value?.people.some((p) => p.id === robot) ? 'Send away' : 'Call it'}</button>
      </div>
      <small>An invitation works once, on one computer. Removing a guest ends their visit at once.</small>
      <button type="button" onClick={close}>Close</button>
    </Popup>
  )
}
