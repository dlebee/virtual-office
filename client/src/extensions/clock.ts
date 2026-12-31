import { calculate, type Package } from './host'

/** The places that a clock board can show. The browser knows when their summer time begins. */
const zones: Record<string, [name: string, zone: string]> = {
  eastern: ['Eastern', 'America/New_York'],
  central: ['Central', 'America/Chicago'],
  mountain: ['Mountain', 'America/Denver'],
  pacific: ['Pacific', 'America/Los_Angeles'],
  utc: ['UTC', 'UTC'],
}
export type Clock = { id: string; name: string; time: string; day: string; minute?: number; local?: boolean }

/** The time zone of this computer. */
const here = Intl.DateTimeFormat().resolvedOptions().timeZone
/** Every time zone that somebody can add for themselves, by the part of the world. */
export const allZones: [part: string, zones: string[]][] = []
for (const zone of Intl.supportedValuesOf('timeZone')) { // sorted by name already
  const [part, city] = zone.split('/')
  if (!city) continue
  if (allZones.at(-1)?.[0] !== part) allZones.push([part, []])
  allZones.at(-1)![1].push(zone)
}
/** Africa/Casablanca is Casablanca. */
export const cityOf = (zone: string) => zone.split('/').at(-1)!.replaceAll('_', ' ')

/** How many minutes a time zone is ahead of UTC now. */
function ahead(timeZone: string, now: Date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    .formatToParts(now).map(({ type, value }) => [type, Number(value)]))
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) / 60_000 - Math.floor(now.getTime() / 60_000)
}

/** The clocks of the board, then the ones that somebody added for themselves, and the time here if none of them has it. */
export async function clocks(pkg: Package, ids: string[], mine: string[], signal: AbortSignal): Promise<Clock[]> {
  const now = new Date()
  const shown: { id: string; name: string; zone?: string; ahead: number; local?: boolean }[] = []
  for (const id of [...ids, ...mine]) {
    const [name, zone] = zones[id] ?? [cityOf(id), id]
    try { shown.push({ id, name, zone, ahead: ahead(zone, now) }) } catch { shown.push({ id, name: id, ahead: 0 }) } // no such time zone
  }
  const local = ahead(here, now)
  if (!shown.some((c) => c.zone && c.ahead === local)) shown.push({ id: here, name: cityOf(here), zone: here, ahead: local, local: true })
  const minutes = await calculate(pkg, shown.map((c) => [Math.floor(now.getTime() / 60_000), c.ahead]), signal)
  return shown.map(({ id, name, zone, local }, i) => {
    if (!zone) return { id, name, time: 'Unknown', day: `Use ${Object.keys(zones).join(', ')}` }
    const minute = minutes[i]
    const hour = Math.floor(minute / 60)
    return {
      id, name, minute, local, time: `${hour % 12 || 12}:${String(minute % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`,
      day: (local ? 'Your time, ' : '') + new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: local ? 'short' : 'long', month: 'short', day: 'numeric' }).format(now),
    }
  })
}
