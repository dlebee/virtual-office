/** The places that a clock board can show. The browser knows when their summer time begins. */
const zones: Record<string, [name: string, zone: string]> = {
  eastern: ['Eastern', 'America/New_York'],
  central: ['Central', 'America/Chicago'],
  mountain: ['Mountain', 'America/Denver'],
  pacific: ['Pacific', 'America/Los_Angeles'],
  belgium: ['Belgium', 'Europe/Brussels'],
  georgia: ['Tbilisi, Georgia', 'Asia/Tbilisi'],
  korea: ['South Korea', 'Asia/Seoul'],
  utc: ['UTC', 'UTC'],
}
export type Clock = { id: string; name: string; time: string; day: string; minute: number; local: boolean }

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
export function clocks(ids: string[], mine: string[]): Clock[] {
  const now = new Date()
  const utc = Math.floor(now.getTime() / 60_000)
  const local = ahead(here, now)
  const shown = [...ids.map((id) => [id, ...(zones[id] ?? [id, id])]), ...mine.map((zone) => [zone, cityOf(zone), zone])].flatMap(([id, name, zone]) => {
    try { return [{ id, name, zone, ahead: ahead(zone, now), local: false }] } catch { return [] } // no such time zone
  })
  if (!shown.some((c) => c.ahead === local)) shown.push({ id: here, name: cityOf(here), zone: here, ahead: local, local: true })
  return shown.map(({ id, name, zone, ahead, local }) => {
    const minute = (((utc + ahead) % 1440) + 1440) % 1440
    const hour = Math.floor(minute / 60)
    return {
      id, name, minute, local, time: `${hour % 12 || 12}:${String(minute % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`,
      day: (local ? 'Your time, ' : '') + new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: local ? 'short' : 'long', month: 'short', day: 'numeric' }).format(now),
    }
  })
}
