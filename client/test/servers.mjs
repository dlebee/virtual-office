// Several real LiveKit servers: each meeting is on one of them, the next one goes elsewhere, and a call goes on when its server is gone.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { enter, finish, goTo, launch, live, open, signIn, startOffice, until } from './setup.mjs'

const PORT = 8210
const SECRET = 'only-for-this-test-and-long-enough-for-LiveKit'
const servers = [1, 2].map((n) => {
  const port = PORT + 10 * n
  const program = spawn('livekit-server', [], { stdio: 'ignore', env: { ...process.env, LIVEKIT_CONFIG: `port: ${port}\nbind_addresses: [127.0.0.1]\nkeys: {office: ${SECRET}}\nlogging: {level: error}\nrtc: {tcp_port: ${port + 1}, udp_port: ${port + 2}}\n` } })
  return { url: `http://127.0.0.1:${port}`, media: port + 2, program }
})
process.on('exit', () => servers.forEach((s) => s.program.kill('SIGKILL')))

await finish(async () => {
  for (const { url } of servers) for (let i = 0; !await fetch(url).then((r) => r.ok, () => false); i++) {
    assert.ok(i < 100, 'LiveKit did not start')
    await new Promise((r) => setTimeout(r, 100))
  }
  const site = await startOffice(PORT, { env: { OFFICE_LIVEKITS: servers.map((s) => s.url).join(), OFFICE_LIVEKIT_KEY: 'office', OFFICE_LIVEKIT_SECRET: SECRET } })
  assert.equal(await fetch(`http://127.0.0.1:${PORT + 1}`).then(() => 'there', () => 'none'), 'none', 'it runs one of its own, too')
  const browser = await launch()
  const pages = await Promise.all(['Ana', 'Ben', 'Cleo', 'Dan'].map(async (name) => {
    const page = await open(browser, site)
    await signIn(page)
    await enter(page, name)
    return page
  }))
  const [ana, ben, cleo, dan] = pages
  // Which server a call is at: where the sound and the pictures go.
  const serverOf = async (page) => {
    const port = await page.evaluate(async () => {
      const stats = await window.office.call.room.engine.pcManager.publisher.getStats()
      const all = [...stats.values()]
      const pair = all.find((s) => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded')
      return all.find((s) => s.id === pair?.remoteCandidateId)?.port
    })
    return servers.find((s) => [s.media, s.media - 1].includes(port))
  }
  await goTo(ana, 'hall/spot-1'); await goTo(ben, 'hall/spot-1')
  await goTo(cleo, 'hall/spot-2'); await goTo(dan, 'hall/spot-2')
  await Promise.all([live(ana, 'Ben'), live(ben, 'Ana'), live(cleo, 'Dan'), live(dan, 'Cleo')])
  const [a, b, c, d] = await Promise.all(pages.map(serverOf))
  assert.ok(a && c, 'which servers?')
  assert.equal(a, b, 'one meeting on two servers'); assert.equal(c, d, 'one meeting on two servers')
  assert.notEqual(a, c, 'both meetings on the same server')

  // The one of Ana and Ben breaks down. They go on at the other one, and the others notice nothing.
  for (const page of [ana, ben]) page.leaving = true
  const before = await cleo.evaluate(() => { window.sameRoom = window.office.call.room; return window.sameRoom.name })
  for (const page of [ana, ben]) await page.evaluate(() => { window.oldRoom = window.office.call.room })
  const gone = once(a.program, 'exit')
  const at = Date.now()
  a.program.kill('SIGKILL'); await gone
  for (const page of [ana, ben]) await until(page, 'the call goes on', () => window.office.call.room !== window.oldRoom && window.office.call.room?.state === 'connected' && window.office.call.room.remoteParticipants.size === 1, null, 40000)
  console.log(`the call went on after ${((Date.now() - at) / 1000).toFixed(1)} s`)
  await Promise.all([live(ana, 'Ben'), live(ben, 'Ana'), live(cleo, 'Dan')])
  assert.equal(await serverOf(ana), c); assert.equal(await serverOf(ben), c)
  assert.ok(await cleo.evaluate(() => window.sameRoom === window.office.call.room), `the call in ${before} started again`)
}).finally(() => servers.forEach((s) => s.program.kill('SIGKILL'))) // it would wait for the people in its calls
