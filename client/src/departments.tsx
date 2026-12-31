import { useState } from 'preact/hooks'
import { Badge } from './badge'
import type { Config } from './types'

export type Mine = { team: string; also: string[] }

/** Of these, the ones that this office has. */
export function departments(config: Config, { team, also }: Mine): Mine {
  const there = (id: string) => (config.teams ?? []).some((t) => t.id === id)
  return { team: there(team) ? team : '', also: also.filter((id) => id !== team && there(id)) }
}

/** Somebody's main department, and the others they are in. */
export function DepartmentPicker({ config, server, mine, picked }: { config: Config; server: string; mine: Mine; picked: (mine: Mine) => void }) {
  const teams = config.teams ?? []
  const [{ team, also }, setMine] = useState(departments(config, mine)) // what was clicked shows at once, before the office knows
  const pick = (next: Mine) => { setMine(next); picked(next) }
  return <>
    <label>Your main department
      <select name="team" aria-label="Your main department" value={team} onChange={(e) => {
        const next = e.currentTarget.value
        pick({ team: next, also: [...(team && next ? [team] : []), ...also].filter((id) => id !== next) }) // the one before stays theirs
      }}>
        <option value="">None</option>
        {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <small>You get a desk there first.</small>
    </label>
    {team && teams.length > 1 && <fieldset class="also">
      <legend>Also in</legend>
      {teams.filter((t) => t.id !== team).map((t) => (
        <label key={t.id}><input type="checkbox" checked={also.includes(t.id)}
          onChange={(e) => pick({ team, also: e.currentTarget.checked ? [...also, t.id] : also.filter((id) => id !== t.id) })} /><Badge config={config} team={t} server={server} />{t.name}</label>
      ))}
    </fieldset>}
  </>
}
