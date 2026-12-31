import { calculate, type Package } from './host'

/** The places that a clock board can show. The browser knows when their summer time begins. */
const zones: Record<string, [name: string, zone: string]> = {
  eastern: ['Eastern', 'America/New_York'],
  central: ['Central', 'America/Chicago'],
  mountain: ['Mountain', 'America/Denver'],
  pacific: ['Pacific', 'America/Los_Angeles'],
  utc: ['UTC', 'UTC'],
}
export const zoneIds = Object.keys(zones)
export type Clock = { id: string; name: string; time: string; day: string; minute?: number }

/** How many minutes a time zone is ahead of UTC now. */
function ahead(timeZone: string, now: Date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    .formatToParts(now).map(({ type, value }) => [type, Number(value)]))
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) / 60_000 - Math.floor(now.getTime() / 60_000)
}

export async function clocks(pkg: Package, ids: string[], signal: AbortSignal): Promise<Clock[]> {
  const now = new Date()
  const known = ids.filter((id) => zones[id])
  const minutes = await calculate(pkg, known.map((id) => [Math.floor(now.getTime() / 60_000), ahead(zones[id][1], now)]), signal)
  return ids.map((id) => {
    if (!zones[id]) return { id, name: id, time: 'Unknown', day: `Use ${zoneIds.join(', ')}` }
    const minute = minutes[known.indexOf(id)]
    const hour = Math.floor(minute / 60)
    return {
      id, name: zones[id][0], minute, time: `${hour % 12 || 12}:${String(minute % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`,
      day: new Intl.DateTimeFormat('en-US', { timeZone: zones[id][1], weekday: 'long', month: 'short', day: 'numeric' }).format(now),
    }
  })
}
