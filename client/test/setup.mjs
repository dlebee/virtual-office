// Each test runs its own office on its own ports, so they can run at the same time.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

export const PASSWORD = 'correct horse battery'
export const problems = []
export const folder = mkdtempSync(join(tmpdir(), 'office-test-'))
let program = process.env.OFFICE_PROGRAM ?? join(folder, 'office') // all.mjs builds it once for every test
const name = basename(process.argv[1], '.mjs')
const browsers = []
let server, site, options

/** Only the client, without an office. */
export async function startSite(port) {
  site = await preview({ build: { outDir: process.env.OFFICE_CLIENT ?? 'dist' }, preview: { port, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' })
  return `http://127.0.0.1:${port}/`
}

/** Opens the office at this port, or opens it again. The client is a website of its own, on the port after the media ports. */
export async function startOffice(port, { tags = '', env = {} } = options ?? {}) {
  options = { tags, env }
  if (!site) {
    if (tags) program = join(folder, 'office') // a build of its own
    if (tags || !process.env.OFFICE_PROGRAM) execFileSync('go', ['build', '-tags', tags, '-o', program, '.'], { cwd: resolve('../server'), stdio: 'inherit' })
    copyFileSync('../server/office.yaml', join(folder, 'office.yaml'))
    execFileSync(program, ['password'], { cwd: folder, input: `${PASSWORD}\n`, stdio: ['pipe', 'ignore', 'inherit'] })
    await startSite(port + 4)
  }
  server = spawn(program, {
    cwd: folder, stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, ...env, OFFICE_STORE: 'file', OFFICE_ADDR: `127.0.0.1:${port}`, OFFICE_MEDIA_PORT: String(port + 1) },
  })
  const address = `http://127.0.0.1:${port}`
  for (let i = 0; ; i++) {
    if (await fetch(`${address}/api/door`).then((r) => r.ok, () => false)) break
    assert.ok(i < 100 && server.exitCode === null, 'the server did not start')
    await new Promise((r) => setTimeout(r, 100))
  }
  return `http://127.0.0.1:${port + 4}/?server=${encodeURIComponent(address)}`
}

export async function stopOffice() {
  if (!server || server.exitCode !== null) return
  const ended = once(server, 'exit')
  server.kill('SIGTERM')
  await ended
}
// Whoever stops this test stops its office too. That one stops its video server.
process.on('exit', () => server?.kill('SIGTERM'))
for (const signal of ['SIGTERM', 'SIGHUP']) process.on(signal, () => void Promise.allSettled(browsers.map((b) => b.close())).then(() => process.exit(1)))

export async function launch(...args) {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--use-angle=metal', ...args],
  })
  browsers.push(browser)
  return browser
}

/** Every page is a computer of its own, with its own storage. Set page.leaving while errors are expected. */
export async function open(browser, url, options = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 860 }, ...options })).newPage()
  page.received = [] // everything the server told this person
  page.sent = []
  await page.addInitScript(() => {
    // Sixteen people on one computer: each draws fewer pictures per second, or everything waits for the graphics.
    const [ask, cancel, waiting] = [requestAnimationFrame.bind(window), cancelAnimationFrame.bind(window), new Map()]
    window.requestAnimationFrame = (draw) => {
      const id = setTimeout(() => waiting.set(id, ask((time) => { waiting.delete(id); draw(time) })), 50)
      return id
    }
    window.cancelAnimationFrame = (id) => { clearTimeout(id); cancel(waiting.get(id)); waiting.delete(id) }
    window.WebSocket = class extends WebSocket { // to say things to the server that the buttons do not offer
      constructor(...args) { super(...args); if (String(args[0]).endsWith('/api/link')) window.officeLink = this }
    }
  })
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !page.leaving) problems.push(m.text()) })
  page.on('response', async (r) => { if (r.status() >= 400 && process.env.OFFICE_DEBUG) console.log(r.status(), r.url().slice(0, 60), await r.text().catch(() => '')) })
  page.on('websocket', (ws) => {
    if (!ws.url().endsWith('/api/link')) return
    ws.on('framereceived', (f) => page.received.push(String(f.payload)))
    ws.on('framesent', (f) => page.sent.push(String(f.payload)))
    ws.on('close', () => { if (!page.leaving) problems.push('lost the connection to the office') })
  })
  await page.goto(url)
  return page
}

export async function signIn(page, password = PASSWORD) {
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Continue' }).click()
}

export async function enter(page, name, team = '', ...also) {
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Your main department').selectOption(team)
  await page.getByRole('button', { name: 'Walk in' }).click()
  await page.getByRole('button', { name: 'Leave the office' }).waitFor()
  if (!also.length) return
  await page.getByRole('button', { name: /^Your main department/ }).click()
  for (const name of also) await page.getByRole('button', { name: `Add ${name}` }).click()
  await page.getByRole('button', { name: 'Done' }).click()
}

/** What this page knows about somebody. */
export const person = (page, name) => page.evaluate((name) => window.office.state.value?.people.find((p) => p.name === name), name)

export const until = (page, what, check, arg, timeout = 15000) =>
  page.waitForFunction(check, arg, { timeout }).catch((e) => assert.fail(`never happened: ${what}${/Timeout/.test(e.message) ? '' : ` (${e.message})`}`))

/** Out of the grid of the meeting, so the keys walk again. */
export async function showMap(page) {
  const toggle = page.getByRole('button', { name: 'Show the map' })
  await toggle.or(page.getByRole('button', { name: 'Show the meeting' })).waitFor()
  if (await toggle.isVisible()) await toggle.click()
  await until(page, 'the map shows', () => !window.office.scene.covered)
}
/** Goes to a desk, or to a meeting spot and into its call: whoever leaves before that gets an error from the browser. */
export async function goTo(page, id) {
  await page.evaluate((id) => window.office.go(id), id)
  if (id.includes('/spot-')) await until(page, `the call at ${id}`, (id) => window.office.call.room?.name.endsWith('/' + id) && window.office.call.room.state === 'connected', id)
}
export const at = (page, name, id) => until(page, `${name} is at ${id || 'no spot'}`, ([name, id]) => window.office.state.value.people.find((p) => p.name === name)?.spot === id, [name, id])
/** Tells the server something, whatever the buttons allow. */
export const tell = (page, request) => page.evaluate((request) => window.officeLink.send(JSON.stringify(request)), request)

/** Their robot is where it should be, and stands still. */
export const arrived = (page, name) => until(page, `${name} gets there`, (name) => {
  const { scene, state, plan } = window.office
  const { id, spot, area, at } = state.value.people.find((p) => p.name === name)
  const robot = scene.robots.get(id)
  const anchor = plan.areas.find((a) => a.id === area)?.anchor
  if (!anchor) return false // it only just opened
  const figure = at ? { x: anchor.x + at.x, z: anchor.z + at.z, place: spot || area } : scene.figures.find((f) => f.id === id)
  return robot && figure?.place === (spot || area) && !robot.path.length && Math.hypot(robot.root.position.x - figure.x, robot.root.position.z - figure.z) < 0.5
}, name, 20000)

/** The view does not move anymore. */
export const steady = (page) => until(page, 'the view stands still', () => {
  const { camera, renderer, goal, following } = window.office.scene
  const { frame } = renderer.info.render
  if (frame < window.lastFrame + 2) return false // a busy computer draws less often than we look
  window.lastFrame = frame
  const now = [...camera.position.toArray(), innerWidth].map((n) => n.toFixed(2)).join()
  const same = window.lastView === now
  window.lastView = now
  return same && !goal && !following
})

/** Clicks in the 3D view, on a point of the building. */
export async function clickAt(page, x, y, z, button = 'left') {
  const point = await page.evaluate(([x, y, z]) => {
    const { camera, renderer } = window.office.scene
    const box = renderer.domElement.getBoundingClientRect()
    const at = camera.position.clone().set(x, y, z).project(camera)
    return { x: box.left + ((at.x + 1) / 2) * box.width, y: box.top + ((1 - at.y) / 2) * box.height }
  }, [x, y, z])
  await page.mouse.click(point.x, point.y, { button })
}
export async function clickPerson(page, name) {
  const { x, z } = await page.evaluate((name) => {
    const { id } = window.office.state.value.people.find((p) => p.name === name)
    return window.office.scene.robots.get(id).root.position
  }, name)
  await clickAt(page, x, 0.8, z)
}
export const wheel = (page, name) => page.getByRole('menu', { name, exact: true })
export const circle = (page, name) => page.locator(`[data-person="${name}"]`)
/** Picks something in the wheel of somebody. */
export async function choose(page, name, action) {
  await circle(page, name).click()
  await wheel(page, name).getByRole('menuitem', { name: new RegExp(`^${action}\\b`) }).click()
}

const media = (page) => page.evaluate(async () => {
  const out = {}
  const names = Object.fromEntries(window.office.state.value.people.map((p) => [p.id, p.name]))
  for (const p of window.office.call.room?.remoteParticipants.values() ?? []) {
    const one = out[names[p.identity]] = { encrypted: p.trackPublications.size === 2, frames: 0, energy: 0 }
    for (const pub of p.trackPublications.values()) {
      one.encrypted &&= pub.isEncrypted
      const s = [...((await pub.track?.receiver?.getStats())?.values() ?? [])].find((r) => r.type === 'inbound-rtp')
      one.frames += s?.framesDecoded ?? 0
      one.energy += s?.totalAudioEnergy ?? 0
    }
  }
  return out
})
/** Exactly these people are in the call of this page: encrypted, and both picture and sound keep coming. */
export async function live(page, ...names) {
  names.sort()
  const isComplete = (m) => assert.deepEqual(Object.keys(m).sort(), names, 'only the people in this meeting are in the call')
  await until(page, `media of ${names}`, (n) => [...(window.office.call.room?.remoteParticipants.values() ?? [])].filter((p) => p.trackPublications.size === 2).length === n, names.length, 20000)
  const first = await media(page)
  isComplete(first)
  let last
  for (const end = Date.now() + 15000; Date.now() < end;) {
    await new Promise((r) => setTimeout(r, 250))
    last = await media(page)
    isComplete(last)
    if (names.every((n) => last[n].encrypted && last[n].frames > first[n].frames && last[n].energy > first[n].energy)) return
  }
  assert.fail(`no live encrypted picture and sound: ${JSON.stringify({ first, last })}`)
}
export async function silent(page, who) {
  await until(page, `${who} is in no call`, () => !window.office.call.room)
  assert.equal(await page.locator('.card video, .grid video').count(), 0, `${who} sees a camera away from a meeting spot`)
  assert.equal(await page.getByRole('button', { name: /^(Mute|Turn camera off)$/ }).count(), 0)
}
export async function write(page, text) {
  await page.locator('.chat textarea').fill(text)
  await page.locator('.chat textarea').press('Enter')
}
export const reads = (page, text) => page.locator('.message', { hasText: text }).waitFor({ timeout: 5000 })

export async function finish(test) {
  try {
    await test()
    assert.deepEqual(problems, [])
    console.log('PASS')
  } catch (error) {
    let n = 0 // what everybody saw
    for (const b of browsers) for (const c of b.contexts()) for (const p of c.pages()) await p.screenshot({ path: `test/failed-${name}-${++n}.png` }).catch(() => {})
    throw error
  } finally {
    if (problems.length) console.log('page errors:', [...new Set(problems)].slice(0, 8))
    await Promise.all(browsers.map((b) => b.close()))
    await site?.close()
    await stopOffice()
    rmSync(folder, { recursive: true, force: true })
  }
}
