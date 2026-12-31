import { useState } from 'preact/hooks'
import { X } from 'lucide-preact'
import { Badge } from './badge'
import { IconButton } from './controls'
import type { Config } from './types'

export type Mine = { team: string; also: string[] }

/** Of these, the ones that this office has. */
export function departments(config: Config, { team, also }: Mine): Mine {
  const there = (id: string) => (config.teams ?? []).some((t) => t.id === id)
  return { team: there(team) ? team : '', also: also.filter((id) => id !== team && there(id)) }
}

/** At the door: only the main department. The others are added inside. */
export function DepartmentPicker({ config, mine, picked }: { config: Config; mine: Mine; picked: (mine: Mine) => void }) {
  const [before] = useState(mine)
  return (
    <label>Your main department
      <select name="team" value={mine.team} onChange={(e) => {
        const team = e.currentTarget.value
        picked({ team, also: team ? [before.team, ...before.also].filter((id) => id && id !== team) : [] }) // the one before stays theirs
      }}>
        <option value="">None</option>
        {(config.teams ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <small>You get a desk there. You can add more departments later.</small>
    </label>
  )
}

/** Inside: which departments somebody is in, which one is the main one, and where their desk is. */
export function DepartmentList({ config, server, mine, desk, picked, sit }: { config: Config; server: string; mine: Mine; desk: string; picked: (mine: Mine) => void; sit: (team: string) => void }) {
  const teams = config.teams ?? []
  const [{ team, also }, setMine] = useState(departments(config, mine)) // what was clicked shows at once, before the office knows
  const pick = (next: Mine) => { setMine(next); picked(next) }
  const named = (ids: string[]) => ids.flatMap((id) => teams.filter((t) => t.id === id))
  const others = teams.filter((t) => t.id !== team && !also.includes(t.id))
  return <div class="department-list">
    {named([team, ...also]).map((t) => (
      <div key={t.id} class="row" role="group" aria-label={t.name}>
        <Badge config={config} team={t} server={server} />
        <span><b>{t.name}</b>{t.id === team && <em>main</em>}{t.id === desk && <small>Your desk is here</small>}</span>
        {t.id !== desk && <button onClick={() => sit(t.id)}>Sit here</button>}
        {t.id !== team && <button onClick={() => pick({ team: t.id, also: [team, ...also.filter((id) => id !== t.id)] })}>Make main</button>}
        {(t.id !== team || !also.length) && <IconButton small icon={X} label={`Leave ${t.name}`} onClick={() => pick(t.id === team ? { team: '', also: [] } : { team, also: also.filter((id) => id !== t.id) })} />}
      </div>
    ))}
    {!!others.length && <>
      <small>{team ? 'Add another' : 'Choose your main department'}</small>
      <div class="others">
        {others.map((t) => <button key={t.id} aria-label={`Add ${t.name}`} onClick={() => pick(team ? { team, also: [...also, t.id] } : { team: t.id, also })}><Badge config={config} team={t} server={server} />{t.name}</button>)}
      </div>
    </>}
  </div>
}
