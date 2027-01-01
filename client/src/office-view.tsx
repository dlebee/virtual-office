import { PersonStanding, Armchair, ArrowLeftRight, ArrowUpFromLine, CalendarPlus, Footprints, Ghost, ChevronDown, ChevronUp, DoorOpen, LayoutGrid, Link as LinkIcon, LogOut, Map as MapIcon, Maximize, MessageCircle, Mic, MicOff, Plus, Rotate3d, RotateCcw, RotateCw, SmilePlus, Undo2, UserPlus, Video as VideoIcon, VideoOff, Users, Volume2, X } from 'lucide-preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { looksOf } from './avatars'
import { Badge, badgePicture } from './badge'
import { directChannel, show, shown, unread, unreadCount } from './chat'
import { ChatPanel } from './chat-panel'
import { DeviceMenu, IconButton, Popup } from './controls'
import { DepartmentList } from './departments'
import { onScreen, sideBySide } from './desktop'
import type { Kind } from './devices'
import { profile, saveProfile } from './door'
import { Extensions } from './extensions/panel'
import { Face, LookPicker } from './face'
import { GuestList } from './guests'
import { Card, MeetingGrid } from './meeting'
import { belong, sitIn, offer, joinLiveKit, switchProvider, openMeet, useMeet, meetMissing, addMeet, googleMissing, addSpot, call, callChanges, camera, changePosture, giveUpDesk, isAtDesk, go, goBack, answered, asks, ghost, invite, leave, leaveGhost, react, rest, me, microphone, notice, myself, openShared, removeSpot, session as current, state, toggle, walked, watchGoing, watchWalks, wear } from './office'
import { areaAt, toOffset, areaName, fromOffset, layOut, type Plan, sizeName, spotName, standing } from './plan'
import { howTo, JUMP, keys, watchReactions } from './reactions'
import { Scene, type MapTarget, type Sign } from './scene'
import type { Session } from './server'
import { scrolled } from './side-by-side'
import { type Action, ReactionWheel, Wheel } from './wheel'
import { areaOf, type Config, type ExtraSpot, type Person } from './types'

const KEEP: [number, string][] = [[15, '15 minutes'], [60, '1 hour'], [480, '8 hours'], [1440, '1 day'], [10080, '1 week']]
const clock = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })

function AddMeeting({ config, areas, here, close }: { config: Config; areas: string[]; here: string; close: () => void }) {
  const [name, setName] = useState('')
  const [area, setArea] = useState(areas.includes(here) ? here : 'hall')
  const [size, setSize] = useState(2)
  const [minutes, setMinutes] = useState(60)
  return (
    <Popup label="Add a meeting" close={close}>
      <form onSubmit={(e) => { e.preventDefault(); addSpot(area, name, size, minutes); close() }}>
        <label>Name<input name="meeting" maxLength={24} placeholder="Optional" value={name} onInput={(e) => setName(e.currentTarget.value)} /></label>
        <label>Where
          <select aria-label="Where" value={area} onChange={(e) => setArea(e.currentTarget.value)}>
            {areas.map((id) => <option key={id} value={id}>{areaName(config, id)}</option>)}
          </select>
        </label>
        <label>For how many
          <select aria-label="For how many" value={size} onChange={(e) => setSize(Number(e.currentTarget.value))}>
            {[2, 3, 4, 5, 6, 7, 8, 10, 12].map((n) => <option key={n} value={n}>{sizeName(n)}</option>)}
          </select>
        </label>
        <label>When empty, keep it for
          <select aria-label="When empty, keep it for" value={minutes} onChange={(e) => setMinutes(Number(e.currentTarget.value))}>
            {KEEP.map(([n, text]) => <option key={n} value={n}>{text}</option>)}
          </select>
        </label>
        <button class="gold">Start it</button>
        <button type="button" onClick={close}>Cancel</button>
      </form>
    </Popup>
  )
}

/** Every place to meet, and who is there. */
function Places({ config, plan, mine, add, close }: { config: Config; plan: Plan; mine: Person; add: () => void; close: () => void }) {
  const now = state.value!
  return (
    <Popup label="Meetings" close={close}>
      <div class="places">
        {plan.areas.map((area) => {
          const spots = plan.spots.filter((s) => areaOf(s.id) === area.id)
          return spots.length > 0 && (
            <section key={area.id} aria-label={area.name}>
              <h2><i style={{ background: area.color }} />{area.name}</h2>
              {spots.map((spot) => {
                const there = now.people.filter((p) => p.spot === spot.id)
                const until = now.extra.find((s) => s.id === spot.id)?.until
                return (
                  <div class="row" key={spot.id} data-place={spot.id}>
                    <span>{spotName(spot)} <small>{there.length ? there.map((p) => p.name).join(', ') : until ? `stays until ${clock.format(until)}` : 'empty'}</small></span>
                    {!!until && <IconButton small label={`Remove ${spotName(spot)}`} icon={X} onClick={() => removeSpot(spot.id)} />}
                    {mine.spot === spot.id ? <small>you are here</small>
                      : <button disabled={there.length >= spot.size} onClick={() => { go(spot.id); close() }}>{there.length >= spot.size ? 'Full' : 'Join'}</button>}
                  </div>
                )
              })}
            </section>
          )
        })}
      </div>
      {config.extraSpots > 0 && <button class="gold" disabled={now.extra.length >= config.extraSpots} onClick={add}><Plus size={15} /> Add a meeting</button>}
      {config.sharedOffices.max > 0 && <button disabled={now.shared.length >= config.sharedOffices.max} onClick={() => { openShared(); close() }}><Plus size={15} /> Open a shared office</button>}
    </Popup>
  )
}

/** Above a meeting on the map, so everybody sees that people talk there. */
function Pin({ scene, id, text }: { scene: Scene; id: string; text: string }) {
  const element = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    scene.pins.set(id, element.current!)
    return () => { scene.pins.delete(id) }
  }, [scene, id])
  return <button ref={element} class="pin" title="Join this meeting" onClick={() => go(id)}>💬 {text}</button>
}

/** Me: how I look, and my main department. */
function Me({ config, plan, looks, mine, change, belong }: { config: Config; plan: Plan; looks: ReturnType<typeof looksOf>; mine: Person; change: () => void; belong: () => void }) {
  const main = (config.teams ?? []).find((t) => t.id === mine.team)
  return (
    <div class="me" role="group" aria-label="You">
      <button data-person={mine.name} aria-label="Change your avatar" title="Change your avatar" onClick={change}><Face {...looks.get(mine.id)!} away={mine.away} /></button>
      <div>
        {!!config.teams?.length && <button class="department" aria-label={main ? `Your main department: ${main.name}` : 'Choose your departments'} title="Switch, add or change your departments" onClick={belong}>
          {main && <Badge config={config} team={main} server={current.value!.server} />}<span>{main?.name ?? 'Choose department'}</span><ChevronDown size={13} />
        </button>}
        <small>{whereIs(config, plan, mine)}</small>
      </div>
    </div>
  )
}

function whereIs(config: Config, plan: Plan, person: Person) {
  const spot = plan.spots.find((s) => s.id === person.spot)
  return spot ? `💬 ${spotName(spot)}` : areaName(config, person.area)
}

/** The others: who wrote to us first, then our departments. */
function othersFor(mine: Person) {
  const ours = [mine.team, ...(mine.also ?? [])].filter(Boolean)
  const rank = (p: Person) => (unread.value[directChannel(myself.value, p.user)] ? 0 : ours.includes(p.team) ? 1 : 2)
  return state.value!.people.filter((p) => p.id !== mine.id).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

type OthersProps = { config: Config; plan: Plan; looks: ReturnType<typeof looksOf>; mine: Person; choose: (person: string) => void }
function PersonButton({ config, plan, looks, person: p, choose, full }: Omit<OthersProps, 'mine'> & { person: Person; full?: boolean }) {
  const count = unread.value[directChannel(myself.value, p.user)]
  const where = whereIs(config, plan, p)
  return (
    <button data-person={p.name} aria-label={`${p.name}, ${p.away ? 'away' : 'online'}, ${where}${count ? `, ${count} new` : ''}`} title={full ? undefined : `${p.name}\n${where}`} onClick={() => choose(p.id)}>
      <Face {...looks.get(p.id)!} away={p.away} />
      {full && <span><b>{p.name}</b><small>{where}</small></span>}
      {!!count && <b class="count">{count}</b>}
    </button>
  )
}

const CIRCLE = 40 // as wide as one is in the bar
const MOST = 14

/** Everybody else as small circles, as many as fit. The rest is behind the number. */
function People({ all, ...props }: OthersProps & { all: () => void }) {
  const element = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(MOST)
  const others = othersFor(props.mine)
  const some = others.length > 0
  useEffect(() => {
    const room = element.current?.parentElement
    if (!room) return
    const watch = new ResizeObserver(() => setFits(Math.max(2, Math.min(MOST, Math.floor((room.clientWidth - 360) / CIRCLE))))) // the name of the office is on the left, plugins are on the right
    watch.observe(room)
    return () => watch.disconnect()
  }, [some])
  if (!some) return null
  const shown = others.length <= fits ? others : others.slice(0, fits - 1)
  return (
    <div ref={element} class="people" role="group" aria-label="People">
      {shown.map((p) => <PersonButton key={p.id} {...props} person={p} />)}
      {shown.length < others.length && <button class="more" aria-label={`Everybody, ${others.length - shown.length} more`} title="Everybody" onClick={all}>+{others.length - shown.length}</button>}
    </div>
  )
}

function Everybody({ close, choose, ...props }: OthersProps & { close: () => void }) {
  const [find, setFind] = useState('')
  const others = othersFor(props.mine)
  const found = others.filter((p) => `${p.name} ${whereIs(props.config, props.plan, p)}`.toLowerCase().includes(find.trim().toLowerCase()))
  return (
    <Popup label="Everybody" close={close}>
      <input type="search" autofocus placeholder={`Find one of ${others.length} people`} aria-label="Find somebody" value={find} onInput={(e) => setFind(e.currentTarget.value)} />
      <div class="everybody">
        {found.map((p) => <PersonButton key={p.id} full {...props} person={p} choose={(id) => { close(); choose(id) }} />)}
        {!found.length && <small>Nobody by that name is here.</small>}
      </div>
      <button onClick={close}>Close</button>
    </Popup>
  )
}

const meetingView = 'office.meetingView'
const prefersMap = () => localStorage.getItem(meetingView) === 'map'

export function OfficeView({ session }: { session: Session }) {
  const { config } = session
  const host = useRef<HTMLDivElement>(null)
  const [scene, setScene] = useState<Scene>()
  const [target, setTarget] = useState<MapTarget>()
  const [board, setBoard] = useState('')
  const [chosen, setChosen] = useState('') // whom to do something with
  const [following, setFollowing] = useState('')
  const [reacting, setReacting] = useState(false)
  const [popup, setPopup] = useState<Kind | 'places' | 'meeting' | 'avatar' | 'guests' | 'departments' | 'everybody'>()
  const now = state.value
  const layout = JSON.stringify([now?.shared ?? [], (now?.extra ?? []).map((s) => ({ ...s, until: 0 }))]) // only when it looks different
  const plan = useMemo(() => layOut(config, ...(JSON.parse(layout) as [string[], ExtraSpot[]])), [config, layout])
  const mine = now?.people.find((p) => p.id === me.value)
  const looks = useMemo(() => looksOf(now?.people ?? []), [now])
  const spotNow = mine?.spot ?? ''
  const ghostNow = now?.ghost?.id ?? ''
  const meeting = ghostNow || spotNow
  const inMeeting = now?.people.filter((p) => (now.ghost ? now.ghost.members.includes(p.id) : p.spot === spotNow)) ?? []
  const [temporaryMap, setTemporaryMap] = useState<string>()
  const [mapPreference, setMapPreference] = useState(prefersMap)
  const onMap = mapPreference || temporaryMap === meeting
  const toggleMeetingView = () => {
    setTemporaryMap(undefined)
    setMapPreference(!onMap)
    localStorage.setItem(meetingView, onMap ? 'grid' : 'map')
  }
  const current = meeting && offer.value?.place === meeting ? offer.value : undefined
  const usingMeet = current?.provider === 'meet'
  const meetCode = current?.meet
  const waiting = current && !current.room
  const canSwitch = (config.callProviders?.length ?? 0) > 1 && (session.you.email || usingMeet)
  const inGrid = meeting !== '' && !onMap

  useEffect(() => {
    const made = new Scene(host.current!, (place) => {
      const [kind, id] = place.split('/')
      if (kind === 'board') setBoard(place.slice(6))
      else if (kind !== 'person') go(place)
      else if (id !== me.value) setChosen(id)
    })
    made.options = setTarget
    made.jumped = () => react(JUMP)
    made.scrolled = scrolled
    setScene(made)
    return () => made.end()
  }, [])
  useEffect(() => {
    if (!scene) return
    setTarget(undefined)
    scene.badgeOf = (id) => { const team = config.teams?.find((t) => t.id === id); return team && badgePicture(config, team, session.server) }
    scene.showPlan(plan)
    scene.drive({
      id: me.value,
      desk: () => state.value?.people.find((p) => p.id === me.value)?.desk ?? '',
      back: goBack,
      rest,
      hasRoom: (id) => !state.value?.ghost && (state.value?.people.filter((p) => p.spot === id && p.id !== me.value).length ?? 0) < (plan.spots.find((s) => s.id === id)?.size ?? 0),
      walked,
      sit: go,
      heading: () => setFollowing(''),
    })
    watchWalks((id, area, at, running) => { const { x, z } = fromOffset(plan, area, at); scene.walkTo(id, x, z, running) })
    Object.assign((window as unknown as { office: object }).office, { plan, scene })
    return () => watchWalks(undefined)
  }, [scene, plan, me.value])
  useEffect(() => {
    if (!scene || !now) return
    const signs = new Map<string, Sign>()
    for (const { id } of plan.desks) {
      const owner = now.desks[id]
      if (owner) signs.set(id, { text: now.people.some((p) => p.user === owner.id) ? owner.name : `${owner.name} (away)`, free: false })
      else signs.set(id, { text: 'free', free: true })
    }
    for (const spot of plan.spots) {
      const there = now.people.filter((p) => p.spot === spot.id)
      signs.set(spot.id, { text: `${spotName(spot)} · ${there.length ? there.map((p) => p.name).join(', ') : 'empty'}`, free: there.length < spot.size })
    }
    for (const area of plan.areas) {
      const inside = now.people.filter((p) => p.area === area.id).map((p) => p.name)
      if (area.kind !== 'hall') signs.set(area.id, { text: inside.length ? inside.join(', ') : 'nobody inside', free: true })
    }
    scene.showSigns(signs)
    scene.showDesks((desk) => !!now.desks[desk]?.standing)
    scene.showPeople(now.people.map((p) => {
      const upright = isAtDesk(p) && !!now.desks[p.desk]?.standing
      const atDesk = upright ? (p.away ? 'Idle' : 'Work') : p.away ? 'Sit' : 'SitWork'
      const at = standing(plan, p)
      // One desk for all their computers: only one of them sits at it, the others stand next to it.
      const beside = isAtDesk(p) ? now.people.filter((o) => o.user === p.user && o.id < p.id && isAtDesk(o)).length : 0
      return {
        ...at, x: at.x + beside * 1.7, id: p.id, ...looks.get(p.id)!, place: p.spot || p.area, walked: p.at !== null,
        pose: beside ? 'Idle' : isAtDesk(p) ? atDesk : p.spot && !p.at ? 'Sit' : 'Idle',
      }
    }))
  }, [scene, now, plan])
  useEffect(() => setTemporaryMap(undefined), [meeting])
  useEffect(() => { if (ghostNow) notice.value = '' }, [ghostNow]) // they answered
  useEffect(() => { scene?.showCenterpiece(session.server, config.centerpiece) }, [scene, session])
  useEffect(() => { if (mine) scene?.follow(mine.id, spotNow) }, [scene, spotNow, mine?.id, mine?.desk])
  useEffect(() => { if (scene) scene.covered = inGrid || !onScreen.value }, [scene, inGrid, onScreen.value])
  const wasSideBySide = useRef(false)
  useEffect(() => {
    if (sideBySide.value) scene?.focus() // the whole map
    else if (wasSideBySide.current && !onScreen.value && mine) scene?.follow(mine.id, spotNow) // back to us, for when this office shows again
    wasSideBySide.current = sideBySide.value
  }, [scene, sideBySide.value])

  useEffect(() => {
    if (!scene) return
    watchReactions((id, move) => scene.react(id, move))
    return () => watchReactions(undefined)
  }, [scene])
  useEffect(() => { if (scene) scene.followee = following }, [scene, following])
  useEffect(() => {
    watchGoing(() => { setFollowing(''); scene?.letGo() })
    return () => watchGoing(undefined)
  }, [scene])
  useEffect(() => {
    if (following && !now?.people.some((p) => p.id === following)) setFollowing('')
  }, [now, following])
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest?.('input, select, textarea, emoji-picker')) return
      const reaction = Object.entries(keys.value).find(([, code]) => code === e.code)
      if (/^(Key[WASD]|Arrow|Escape)/.test(e.code)) setFollowing('')
      else if (e.code === 'KeyR') setReacting(true)
      else if (e.code === 'KeyF') setChosen(scene?.nearest() ?? '')
      else if (e.code === 'KeyE') changePosture()
      else if (e.code === 'KeyZ') scene?.turn(-1)
      else if (e.code === 'KeyX') scene?.turn(1)
      else if (e.code === 'KeyV') scene?.tilt()
      else if (e.code === 'Space') {
        if (scene?.covered || (e.target as Element).closest?.('button, a, [role=menu], [role=dialog]')) return
        scene?.jump()
      }
      else if (reaction) react(reaction[0])
      else return
      if (!/^(Key[WASD]|Arrow)/.test(e.code)) e.preventDefault()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [scene])

  const pickReaction = (id: string, clicked: boolean) => {
    react(id)
    const told = clicked && howTo(id)
    if (!told) return
    notice.value = told
    setTimeout(() => { if (notice.value === told) notice.value = '' }, 4000)
  }
  // Meets at the closest free 1:1 and invites them, or invites them to where we are.
  const meet = (id: string) => {
    if (mine?.spot) return invite(id)
    const from = mine && standing(plan, mine)
    const free = plan.spots.filter((s) => s.size === 2 && !now?.people.some((p) => p.spot === s.id))
      .sort((a, b) => Math.hypot(a.x - from!.x, a.z - from!.z) - Math.hypot(b.x - from!.x, b.z - from!.z))[0]
    if (!free) { notice.value = 'No 1:1 is free. Add a meeting first.'; return }
    go(free.id)
    invite(id)
  }
  const other = now?.people.find((p) => p.id === chosen)
  const actions: Action[] = !other ? [] : [
    ...(other.user === myself.value ? [] : [{ name: 'Message', icon: <MessageCircle />, key: 'Digit1', run: () => show(directChannel(myself.value, other.user)) }]),
    { name: mine?.spot ? 'Invite here' : 'Meet', icon: <VideoIcon />, key: 'Digit2', run: () => meet(other.id) },
    { name: ghostNow ? 'Add to ghost' : 'Ghost meeting', icon: <Ghost />, key: 'Digit3', run: () => { ghost('ask', other.id); notice.value = ghostNow ? `Somebody else in the meeting has to agree to ${other.name}.` : `Asked ${other.name}. Only you two will know.` } },
    { name: 'Follow', icon: <Footprints />, key: 'Digit4', run: () => { setTemporaryMap(meeting); setFollowing(other.id) } },
    { name: 'Wave', icon: '👋', key: 'Digit5', run: () => react('wave') },
    ...(other.spot && other.spot !== mine?.spot ? [{ name: 'Join them', icon: <Users />, key: 'Digit6', run: () => go(other.spot) }] : []),
  ]

  const choices: Action[] = []
  if (target && scene) {
    const { place, ground, seat, publicSeat } = target
    const option = (name: string, icon: Action['icon'], run: () => void) =>
      choices.push({ name, icon, key: 'Digit' + (choices.length + 1), run })
    option('Walk here', <Footprints />, () => scene.headFor(ground, false))
    option('Run here', <PersonStanding />, () => scene.headFor(ground, true))
    if (publicSeat) {
      const area = areaAt(plan, publicSeat)
      option('Sit here', <Armchair />, () => { scene.letGo(); rest(area, toOffset(plan, area, publicSeat)) })
    } else if (place?.startsWith('board/')) {
      option('Open board', <LayoutGrid />, () => setBoard(place.slice(6)))
    } else if (place?.startsWith('person/')) {
      if (place.slice(7) !== me.value) option('Person actions', <Users />, () => setChosen(place.slice(7)))
    } else if (place && plan.desks.some((d) => d.id === place)) {
      const owner = now?.desks[place]
      if (mine?.desk === place) option('Back to desk', <Armchair />, goBack)
      else if (!owner) option('Take desk', <Armchair />, () => go(place))
    } else if (place && plan.spots.some((s) => s.id === place)) {
      if (seat !== undefined && !now?.people.some((p) => p.spot === place && p.seat === seat && p.id !== me.value)) {
        option('Sit here', <Armchair />, () => go(place, seat))
      }
      option('Join meeting', <VideoIcon />, () => go(place))
    }
  }

  void callChanges.value
  const tracks = [call.room?.localParticipant, ...(call.room?.remoteParticipants.values() ?? [])].flatMap((p) => [...(p?.trackPublications.values() ?? [])])
  const nameOf = (id: string) => now?.people.find((p) => p.id === id)?.name ?? 'Somebody'
  const spotAt = (id: string) => {
    const spot = plan.spots.find((s) => s.id === id)
    return spot ? `${spotName(spot)} in ${areaName(config, areaOf(id))}` : 'a meeting'
  }
  const away = mine && (mine.spot !== '' || (mine.desk !== '' && !isAtDesk(mine)))
  const upright = !!mine && !!now?.desks[mine.desk]?.standing
  const close = () => setPopup(undefined)
  const open = (which: typeof popup) => () => setPopup(popup === which ? undefined : which)

  return (
    <div class={`office ${shown.value ? 'chatting' : ''}`}>
      <main>
        <div ref={host} class="scene" />
        {scene && myself.value && <Extensions key={myself.value} scene={scene} office={JSON.stringify([session.server, myself.value])}
          selected={board} open={setBoard} shared={plan.boards} />}
        {!inGrid && <div class="cards">{scene && now?.people.map((p) => <Card key={p.id} scene={scene} person={p} video={!inGrid && inMeeting.includes(p)} />)}
          {scene && plan.spots.map((spot) => {
            const there = now?.people.filter((p) => p.spot === spot.id).length ?? 0
            return there > 1 && spot.id !== spotNow && <Pin key={spot.id} scene={scene} id={spot.id} text={`${spotName(spot)} ${there}/${spot.size}`} />
          })}</div>}
        {ghostNow && onMap && <MeetingGrid small looks={looks} people={inMeeting} />}
        {!inGrid && <div class="view" role="group" aria-label="View">
          <IconButton label="Turn the view left (Z)" icon={RotateCw} onClick={() => scene?.turn(-1)} />
          <IconButton label="Turn the view right (X)" icon={RotateCcw} onClick={() => scene?.turn(1)} />
          <IconButton label="From above, or from low (V)" icon={Rotate3d} onClick={() => scene?.tilt()} />
          <IconButton label="Whole map" icon={Maximize} onClick={() => scene?.focus()} />
        </div>}
        {inGrid && now && <MeetingGrid looks={looks} people={inMeeting} />}
        <div class="top">
          <h1>{config.company}</h1>
          {mine && <Me config={config} plan={plan} looks={looks} mine={mine} change={open('avatar')} belong={open('departments')} />}
          {mine && <People config={config} plan={plan} looks={looks} mine={mine} choose={setChosen} all={open('everybody')} />}
          {popup === 'everybody' && mine && <Everybody config={config} plan={plan} looks={looks} mine={mine} choose={setChosen} close={close} />}
          {popup === 'avatar' && mine && (
            <Popup label="Your avatar" side close={close}>
              <LookPicker look={mine} shown={looks.get(mine.id)!} picked={({ avatar, color }) => { saveProfile({ ...profile(), avatar, color }); wear({ avatar, color }) }} />
              <button onClick={close}>Done</button>
            </Popup>
          )}
          {popup === 'departments' && mine && (
            <Popup label="Your departments" wide side close={close}>
              <DepartmentList config={config} server={session.server} mine={{ team: mine.team, also: mine.also ?? [] }} desk={areaOf(mine.desk)} picked={({ team, also }) => { saveProfile({ ...profile(), team, also }); belong(team, also) }}
                sit={(team) => { close(); sitIn(team) }} />
              <small>You have one desk at a time. The one you leave is free for others.</small>
              <button onClick={close}>Done</button>
            </Popup>
          )}
          {asks.value.map((ask) => {
            const from = nameOf(ask.from)
            return (
              <div key={JSON.stringify(ask)} class="invitation" role="alert">
                <span>{ask.kind === 'invite' ? <><b>{from}</b> invites you to {spotAt(ask.spot)}</>
                  : ask.kind === 'ask' ? <>👻 <b>{from}</b> asks for a ghost meeting. Nobody else will see it.</>
                  : <>👻 <b>{from}</b> wants to add <b>{nameOf(ask.person)}</b>. Is that fine?</>}</span>
                <button class="gold" onClick={() => {
                  answered(ask)
                  if (ask.kind === 'invite') go(ask.spot)
                  else ghost(ask.kind === 'ask' ? 'accept' : 'agree', ask.kind === 'ask' ? ask.from : ask.person)
                }}>{ask.kind === 'propose' ? 'Yes' : 'Join'}</button>
                <button onClick={() => answered(ask)}>{ask.kind === 'propose' ? 'No' : 'Not now'}</button>
              </div>
            )
          })}
        </div>
        {target && !inGrid && <Wheel label="Map actions" actions={choices} close={() => setTarget(undefined)}>
          <button onClick={() => setTarget(undefined)}>Cancel</button>
        </Wheel>}
        {reacting && <ReactionWheel pick={pickReaction} close={() => setReacting(false)} />}
        {other && <Wheel label={other.name} actions={actions} close={() => setChosen('')} />}
        <footer>
          {(popup === 'audioinput' || popup === 'audiooutput' || popup === 'videoinput') && <DeviceMenu kind={popup} close={close} />}
          {popup === 'places' && mine && <Places config={config} plan={plan} mine={mine} add={open('meeting')} close={close} />}
          {popup === 'meeting' && mine && <AddMeeting config={config} here={mine.area} close={close} areas={plan.areas.map((a) => a.id)} />}
          {popup === 'guests' && <GuestList session={session} close={close} />}
          {googleMissing.value && <Popup label="Sign in to Google" close={() => googleMissing.value?.(false)}>
            <p>You are <b>not signed in to Google</b> in the browser of this office yet. Sign in there first, then your meeting opens.</p>
            <p><small>It is a browser of this office alone, apart from your usual one. You do this once.</small></p>
            <button class="gold" onClick={() => googleMissing.value?.(true)}>Sign in to Google</button>
            <button class="plain" onClick={() => googleMissing.value?.(false)}>Not now</button>
          </Popup>}
          {meetMissing.value && <Popup label="Google Meet" close={() => { meetMissing.value = '' }}>
            <p>You have not granted the <b>Google Meet</b> permission when you signed in, so this office cannot create a meeting for you yet.</p>
            <button class="gold" onClick={() => void addMeet()}>Add the Google Meet permission</button>
            <button class="plain" onClick={() => { meetMissing.value = '' }}>Not now</button>
          </Popup>}
          {(notice.value || !mine) && <p class="notice" role="status">{notice.value || 'Walking in…'}</p>}
          {mine && <p class="where">
            {current?.provider && <strong class="call-provider" data-provider={current.provider} aria-live="polite">
              {usingMeet ? 'Google Meet' : 'LiveKit'}
            </strong>}
            {waiting ? <>{ghostNow ? '👻 Ghost meeting' : spotAt(meeting)}. {meetCode
              ? `Google Meet ${meetCode} is open.`
              : usingMeet ? current.starting ? 'Starting Google Meet…' : session.you.email && !now?.canMeet ? 'Connect Google Meet to start a call here.' : 'Waiting for someone who has connected Google Meet.'
              : 'Leave any open Meet call before joining LiveKit.'}</>
              : ghostNow ? `👻 Ghost meeting. Only the people in it know. ${tracks.every((t) => t.isEncrypted) ? '🔒' : '⚠️ Something here is not encrypted.'}` : mine.spot ? `${spotAt(mine.spot)}. ${tracks.every((t) => t.isEncrypted) ? '🔒 Only people at this spot see and hear you.' : '⚠️ Something here is not encrypted.'}`
              : `${areaName(config, mine.area)}. Your camera and microphone are off until you join a meeting spot.`}
          </p>}
          {mine && <nav>
            {current && canSwitch && <span class="pair">
              <button class="switch" title="For everyone at this spot" onClick={() => (usingMeet ? switchProvider(meeting, 'livekit') : void useMeet(meeting))}>
                <ArrowLeftRight size={17} /> Switch to {usingMeet ? 'LiveKit' : 'Google Meet'}
              </button>
            </span>}
            {meetCode ? <button class="gold" onClick={() => void openMeet(meetCode)}>Open Google Meet again</button>
              : usingMeet ? session.you.email && !now?.canMeet && <button class="gold" onClick={() => void useMeet(meeting)}>Connect Google Meet</button>
              : waiting ? <button class="gold" onClick={() => joinLiveKit(meeting)}>Join LiveKit</button>
              : meeting ? <>
              <span class="pair">
                <IconButton label={microphone.value ? 'Mute' : 'Unmute'} icon={microphone.value ? Mic : MicOff} off={!microphone.value} onClick={() => void toggle(microphone)} />
                <IconButton small label="Choose microphone" icon={ChevronUp} onClick={open('audioinput')} />
              </span>
              <span class="pair">
                <IconButton label={camera.value ? 'Turn camera off' : 'Turn camera on'} icon={camera.value ? VideoIcon : VideoOff} off={!camera.value} onClick={() => void toggle(camera)} />
                <IconButton small label="Choose camera" icon={ChevronUp} onClick={open('videoinput')} />
              </span>
            </> : <>
              <IconButton label="Choose microphone" icon={Mic} onClick={open('audioinput')} />
              <IconButton label="Choose camera" icon={VideoIcon} onClick={open('videoinput')} />
            </>}
            {!waiting && <IconButton label="Sound" icon={Volume2} onClick={open('audiooutput')} />}
            {ghostNow && <button class="gold" onClick={leaveGhost}><Undo2 size={18} /> Leave the ghost meeting</button>}
            {following && <button class="gold" onClick={() => setFollowing('')}>Stop following {nameOf(following)}</button>}
            {away && !ghostNow && <button class="gold" onClick={goBack}><Undo2 size={18} /> {mine.desk ? 'Back to my desk' : 'Leave the meeting'}</button>}
            <hr />
            <IconButton label="Reactions (R)" icon={SmilePlus} onClick={() => setReacting(true)} />
            <IconButton label="Meetings" icon={CalendarPlus} onClick={open('places')} />
            <IconButton label="Chat" icon={MessageCircle} count={unreadCount.value}
              onClick={() => show(shown.value ? '' : Object.keys(unread.value)[0] ?? (ghostNow || (mine.spot ? `spot/${mine.spot}` : 'area/hall')))} />
            {meeting && <IconButton label={onMap ? 'Show the meeting' : 'Show the map'} icon={onMap ? LayoutGrid : MapIcon} onClick={toggleMeetingView} />}
            {isAtDesk(mine) && <IconButton label={upright ? 'Sit down (E)' : 'Stand up (E)'} icon={upright ? Armchair : ArrowUpFromLine} onClick={changePosture} />}
            {mine.desk && !away && <IconButton label="Give up my desk" icon={DoorOpen} onClick={giveUpDesk} />}
            {session.you.admin && <IconButton label="Guests" icon={UserPlus} onClick={open('guests')} />}
            <IconButton label="Copy invitation" icon={LinkIcon} onClick={() => navigator.clipboard.writeText(session.server).then(
              () => { notice.value = session.you.email ? 'Copied. They sign in with Google.' : session.you.guest ? 'Copied.' : 'Copied. Tell them the password separately.' },
              () => { notice.value = `Could not copy. The address is ${session.server}` })} />
            <IconButton label="Leave the office" icon={LogOut} onClick={leave} />
          </nav>}
        </footer>
      </main>
      {shown.value && <ChatPanel config={config} plan={plan} close={() => show('')} find={(id) => { setTemporaryMap(meeting); scene?.find(id) }} />}
    </div>
  )
}
