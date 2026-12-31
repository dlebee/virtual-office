// How much video everybody gets and sends in a meeting. Not one of the tests: node test/measure-video.mjs PLACE PEOPLE
import { enter, finish, goTo, launch, open, showMap, signIn, startOffice, until } from './setup.mjs'
const [place = 'common-1/spot-1', count = '6', port = '8300'] = process.argv.slice(2)
const bytes = (page) => page.evaluate(async () => {
  const room = window.office.call.room, sum = { in: 0, out: 0, sizes: [] }
  for (const p of room.remoteParticipants.values()) for (const pub of p.videoTrackPublications.values())
    for (const r of (await pub.track?.receiver?.getStats())?.values() ?? []) if (r.type === 'inbound-rtp') { sum.in += r.bytesReceived; sum.sizes.push(r.frameHeight) }
  for (const pub of room.localParticipant.videoTrackPublications.values())
    for (const r of (await pub.track?.sender?.getStats())?.values() ?? []) if (r.type === 'outbound-rtp') sum.out += r.bytesSent
  return sum
})
await finish(async () => {
  const site = await startOffice(+port)
  const browser = await launch()
  const pages = []
  for (let i = 0; i < +count; i++) { const p = await open(browser, site); await signIn(p); await enter(p, `P${i}`); pages.push(p) }
  await Promise.all(pages.map((p) => goTo(p, place)))
  await until(pages[0], 'all are in', (n) => window.office.call.room.remoteParticipants.size === n - 1, +count)
  const measure = async (what) => {
    await new Promise((r) => setTimeout(r, 12000))
    const a = await Promise.all(pages.map(bytes)); const t = Date.now()
    await new Promise((r) => setTimeout(r, 8000))
    const b = await Promise.all(pages.map(bytes)); const s = (Date.now() - t) / 1000
    const rate = (k) => (b.reduce((n, x, i) => n + x[k] - a[i][k], 0) * 8 / s / 1e6 / pages.length).toFixed(2)
    console.log(`${what}: each gets ${rate('in')} Mbit/s, sends ${rate('out')} Mbit/s, heights ${b[0].sizes}`)
  }
  await measure('grid')
  await Promise.all(pages.map(showMap))
  await measure('map')
})
