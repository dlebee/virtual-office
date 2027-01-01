import { useEffect, useRef, useState } from 'preact/hooks'
import { AVATARS, looksOf } from './avatars'
import { DepartmentPicker, departments } from './departments'
import { desktop, isAlone, keyFor } from './desktop'
import { LookPicker } from './face'
import { forgetLogin, savedLogin, wasInside } from './keys'
import type { Who } from './link'
import { enter, notice } from './office'
import { version, WrongVersion } from './protocol'
import { account, address, askGoogle, company, connect, find, finishGoogle, type Found, invitation, join, NoAnswer, openTo, readInvitation, type Session, signedOutOf, suggestedServer } from './server'

const PROFILE = keyFor('office.profile')
export const profile = (): Who => ({ name: '', team: '', also: [], computer: '', avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)], color: '', ...JSON.parse(localStorage.getItem(PROFILE) ?? localStorage.getItem('office.profile') ?? '{}') })
export const saveProfile = (who: Who) => localStorage.setItem(PROFILE, JSON.stringify(who))

const THIS_COMPUTER = /Mac/.test(navigator.userAgent) ? 'Mac' : /Windows/.test(navigator.userAgent) ? 'Windows' : 'Linux'

/** First the server and its password, or Google, or an invitation; then who you are. */
export function Door() {
  const [found, setFound] = useState<Session>()
  const [server, setServer] = useState(suggestedServer)
  const [accepted, setAccepted] = useState('') // a server without encryption, that they were told about
  const [password, setPassword] = useState('')
  const [there, setThere] = useState<Found>() // an office that needs more than a password
  const [waiting, setWaiting] = useState(false) // for the browser
  const [hinted, setHinted] = useState(false) // they read what to tick at Google
  const [understood, setUnderstood] = useState(false)
  const visit = useRef(0) // the last time that we went to Google
  const [code, setCode] = useState('')
  const [known] = useState(profile)
  const [name, setName] = useState(known.name)
  const [computer, setComputer] = useState(known.computer || THIS_COMPUTER)
  const [picked, setMine] = useState({ team: known.team, also: known.also ?? [] })
  const [look, setLook] = useState({ avatar: known.avatar, color: known.color })
  const [busy, setBusy] = useState(false)

  const remembering = useRef(true)
  const came = (session?: Session) => {
    setFound(session)
    if (!known.name && session?.you.name) setName(session.you.name)
  }
  const trying = async (what: () => Promise<void>) => {
    remembering.current = false
    setBusy(true)
    notice.value = ''
    try { await what() } catch (error) { notice.value = error instanceof Error ? error.message : String(error) }
    setBusy(false)
  }
  const restart = () => {
    invitation.value = undefined
    notice.value = ''
    setThere(undefined)
    setWaiting(false)
    visit.current++
    setCode('')
  }
  const attempt = async (server: string) => {
    remembering.current = false
    setBusy(true)
    notice.value = ''
    try {
      const there = await find(server)
      setServer(there.server)
      if (openTo(there.server) === 'network' && accepted !== there.server) {
        setAccepted(there.server) // nothing is sent before they agree
      } else {
        setPassword('')
        setThere(there)
      }
    } catch (error) {
      notice.value = error instanceof Error ? error.message : String(error)
    }
    setBusy(false)
  }

  // This computer may remember the password. The desktop app starts with the computer, maybe before the network.
  useEffect(() => {
    if (!savedLogin()) return
    setBusy(true)
    const remember = async () => {
      if (!remembering.current) return
      const { server, guest } = savedLogin()!
      let there: Found | undefined
      try {
        there = await find(server)
        const session = await connect(there)
        if (!remembering.current) return
        if (!isAlone && session && wasInside() && (session.you.guest || (known.name && (!session.you.email || known.computer)))) {
          return enter(session, { ...known, ...departments(session.config, picked) })
        }
        came(session)
        if (!session) setThere(there)
      } catch (error) {
        if (!remembering.current) return
        if (error instanceof WrongVersion) notice.value = error.message
        if (there?.door.auth.mode === 'google' && !(error instanceof NoAnswer)) {
          notice.value = error instanceof Error ? error.message : String(error)
          if (!guest) setThere(there)
        }
        if (!isAlone && error instanceof NoAnswer) {
          notice.value = 'That server does not answer. Trying again…'
          setTimeout(remember, 5000)
        }
      }
      setBusy(false)
    }
    void remember()
    return () => { remembering.current = false }
  }, [])

  const out = signedOutOf.value
  useEffect(() => {
    if (!out) return
    signedOutOf.value = ''
    setFound(undefined)
    setServer(out)
    void attempt(out)
  }, [out])

  const invited = invitation.value
  useEffect(() => { // only looks who is there; the rest waits for the code
    if (!invited) return
    setFound(undefined)
    setThere(undefined)
    setCode('')
    setServer(invited.server)
    void attempt(invited.server)
  }, [invited])

  if (!found && there && invited) {
    return (
      <form class="door" onSubmit={(e) => { e.preventDefault(); void trying(async () => { came(await join(there, invited, code, name)); restart() }) }}>
        <h1>You are invited to {there.door.company}</h1>
        <p>The office is at <b>{there.server}</b>. Only go on if you know who invited you.</p>
        <label>Code<input name="code" required value={code} placeholder="XXXX-XXXX" onInput={(e) => setCode(e.currentTarget.value)} autocomplete="one-time-code" autocapitalize="characters" spellcheck={false} /></label>
        <label>Your full name<input name="name" required maxLength={40} pattern=".*\S\s+\S.*" title="First and last name" value={name} placeholder="First and last name" onInput={(e) => setName(e.currentTarget.value)} autocomplete="name" />
          <small>Everybody in the office sees it, with “guest” next to it.</small></label>
        <small>The invitation works once, for this computer.</small>
        <button class="gold" disabled={busy}>{busy ? 'Checking…' : 'Join'}</button>
        <button type="button" class="plain" onClick={restart}>Not now</button>
        <p class="problem" role="status">{notice}</p>
      </form>
    )
  }
  if (!found && there?.door.auth.mode === 'password') {
    const signIn = async () => { try { came(await connect(there, password)); restart() } finally { setPassword('') } }
    return (
      <form class="door" onSubmit={(e) => { e.preventDefault(); void trying(signIn) }}>
        <h1>{there.door.company}</h1>
        <label>Password<input name="password" type="password" required autofocus value={password} onInput={(e) => setPassword(e.currentTarget.value)} autocomplete="current-password" /></label>
        <button class="gold" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
        <button type="button" class="plain" onClick={restart}>Another office</button>
        <p class="problem" role="status">{notice}</p>
      </form>
    )
  }
  if (!found && there) {
    const toGoogle = async () => {
      const mine = ++visit.current
      remembering.current = false
      notice.value = ''
      setWaiting(true)
      try {
        const google = await askGoogle(there)
        if (mine !== visit.current) return
        came(await finishGoogle(there, google))
        return restart()
      } catch (error) {
        if (mine !== visit.current) return
        notice.value = error instanceof Error ? error.message : String(error)
      }
      setWaiting(false)
    }
    return (
      <form class="door" onSubmit={(e) => { e.preventDefault(); void toGoogle() }}>
        <h1>{there.door.company}</h1>
        <p>{waiting ? 'Go on in your browser, then come back.' : 'This opens your browser.'}</p>
        {there.door.meet && <Typed text="This office uses Google Meet. On the next page, Google shows a box for Google Meet. Tick it, so you can start meetings here." done={() => setHinted(true)} />}
        {there.door.meet && hinted && <label class="understood"><input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.currentTarget.checked)} /> I understand: on Google's page I need to tick the permission to create Google meetings</label>}
        <button class="gold" disabled={!!there.door.meet && !understood}>{waiting ? 'Open the browser again' : 'Sign in with Google'}</button>
        <small>Guests need no Google account: open the link of your invitation, or go back and paste it.</small>
        <button type="button" class="plain" onClick={restart}>Another office</button>
        <p class="problem" role="status">{notice}</p>
      </form>
    )
  }

  if (!found) {
    const warn = accepted !== '' && accepted === server
    return (
      <form class="door" onSubmit={(e) => { e.preventDefault(); void attempt(server) }}>
        <h1>Join an office</h1>
        <label>Server<input name="server" required value={server} placeholder="office.example.com or 192.168.1.20:8090"
          onInput={(e) => {
            const text = e.currentTarget.value
            const read = readInvitation(text)
            if (read) invitation.value = read
            else { invitation.value = undefined; setServer(text) }
          }} autocomplete="url" autocapitalize="off" spellcheck={false} /></label>
        <small>Then you sign in. Have an invitation? Paste its link here.</small>
        {warn && <p class="open" role="alert"><b>This connection is not encrypted (http).</b> Others on the network could see who is there and get into the office. Only go on if you trust the network.</p>}
        <button class="gold" disabled={busy}>{busy ? 'Checking…' : warn ? 'Go on without encryption' : 'Continue'}</button>
        <p class="problem" role="status">{notice}</p>
        {version && <small class="version">3D Virtual Office {version}</small>}
      </form>
    )
  }

  const mine = departments(found.config, picked)
  const open = openTo(found.server)
  return (
    <form class="door" onSubmit={(e) => {
      e.preventDefault()
      const who = { name: name.trim(), ...mine, computer: found.you.email ? computer.trim() : known.computer, ...look }
      saveProfile(who)
      enter(found, who)
    }}>
      <h1>{found.config.company}</h1>
      {open && <p class="open">{open === 'computer' ? 'This connection is not encrypted (http), but it does not leave this computer.' : 'This connection is not encrypted (http). Others on the network could see who is there.'}</p>}
      {found.you.email && <p>You are {found.you.email}.</p>}
      {found.you.guest ? <p>You are here as <b>{found.you.name} (guest)</b>.</p>
        : <label>Your name<input name="name" required maxLength={40} value={name} onInput={(e) => setName(e.currentTarget.value)} autocomplete="name" /></label>}
      {found.you.email && <label>This computer<input name="computer" required maxLength={24} value={computer} onInput={(e) => setComputer(e.currentTarget.value)} />
        <small>Others see it when you are here with several.</small></label>}
      {!!found.config.teams?.length && <DepartmentPicker config={found.config} mine={mine} picked={setMine} />}
      <LookPicker look={look} shown={looksOf([{ id: '', ...look }]).get('')!} picked={setLook} />
      <button class="gold">Walk in</button>
      <button type="button" class="plain" onClick={() => {
        if (desktop.signOut && !found.you.guest) return desktop.signOut() // everything of this person here, also at Google
        forgetLogin()
        notice.value = company.value = address.value = account.value = ''
        setFound(undefined)
      }}>{found.you.guest ? 'End my visit (coming back needs a new invitation)' : 'Sign out'}</button>
      <p class="problem" role="status">{notice}</p>
    </form>
  )
}

/** Writes a message letter by letter, as somebody would, so people read it before they go on. */
function Typed({ text, done }: { text: string; done: () => void }) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const [shown, setShown] = useState(still ? text.length : 0)
  useEffect(() => {
    if (shown >= text.length) return done()
    const timer = setTimeout(() => setShown(shown + 1), '.,'.includes(text[shown - 1]) ? 260 : 24)
    return () => clearTimeout(timer)
  }, [shown])
  return <p class="open typed" aria-label={text}>{text.slice(0, shown)}{shown < text.length && <span class="caret" />}</p>
}
