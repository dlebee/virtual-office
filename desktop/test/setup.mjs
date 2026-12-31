// Real apps with real offices, for the tests. They need bin/OfficeTest.app; see the Makefile.
// Cameras and microphones are made up here: macOS would ask the person at this computer for real ones.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const here = import.meta.dirname
export const temp = mkdtempSync(join(tmpdir(), 'office-desktop-'))
const children = new Set()
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export async function until(what, check, timeout = 20000) {
  for (const end = Date.now() + timeout; ; await wait(150)) {
    const value = await check()
    if (value) return value
    assert.ok(Date.now() < end, `never happened: ${what}`)
  }
}
export async function stop(child) {
  children.delete(child)
  if (child.exitCode !== null || child.signalCode !== null) return
  const ended = once(child, 'exit')
  child.kill('SIGTERM') // a server that is killed leaves its video server behind
  await ended
}
export async function finish(code) {
  await Promise.all([...children].map(stop))
  rmSync(temp, { recursive: true, force: true })
  process.exit(code)
}
const patience = (seconds) => setTimeout(() => { console.error('took too long'); void finish(1) }, seconds * 1000).unref()
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void finish(1))

const program = join(temp, 'office')
/** `google` is the address of a made-up Google, for people to sign in with. */
export async function startOffice(company, password, port, { google } = {}) {
  if (!existsSync(program)) execFileSync('go', ['build', '-tags', 'fakegoogle', '-o', program, '.'], { cwd: join(here, '../../server'), stdio: 'inherit' })
  const cwd = join(temp, company)
  mkdirSync(cwd)
  writeFileSync(join(cwd, 'office.yaml'), readFileSync(join(here, '../../server/office.yaml'), 'utf8').replace(/^company: .*/m, `company: ${company}`)
    + (google ? '\ngoogle:\n  allow: [example.com]\nadmins: [alex@example.com]\n' : ''))
  execFileSync(program, ['password'], { cwd, input: `${password}\n`, stdio: ['pipe', 'ignore', 'inherit'] })
  const child = spawn(program, { cwd, stdio: 'ignore', env: { ...process.env, ...(google && { OFFICE_AUTH: 'google', OFFICE_URL: `http://127.0.0.1:${port}`, OFFICE_FAKE_GOOGLE: google, OFFICE_GOOGLE_CLIENT_ID: 'client', OFFICE_GOOGLE_CLIENT_SECRET: 'hush' }), OFFICE_ADDR: `127.0.0.1:${port}`, OFFICE_MEDIA_PORT: String(port + 1) } })
  children.add(child)
  await until(`${company} is open`, () => fetch(`http://127.0.0.1:${port}/api/door`).then((r) => r.ok, () => false))
  return { company, password, address: `127.0.0.1:${port}` }
}

/** With a link, macOS starts it, as when somebody clicks one. */
export async function startApp(name, port, link) {
  const app = join(here, '../bin/OfficeTest.app')
  const env = { OFFICE_HOME: join(temp, name), OFFICE_DRIVE: `127.0.0.1:${port}` }
  const child = link
    ? spawn('open', ['-n', '-W', '-a', app, ...Object.entries(env).flatMap(([name, value]) => ['--env', `${name}=${value}`]), link], { stdio: 'inherit' })
    : spawn(join(app, 'Contents/MacOS/Office'), { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ...env } })
  children.add(child)
  if (link) child.kill = () => ask('quit').catch(() => {}) // the app is not our child
  async function ask(path, body) {
    const response = await fetch(`http://127.0.0.1:${port}/${path}`, { method: 'POST', body, signal: AbortSignal.timeout(20000) })
    return response.text()
  }
  /** Runs this function in the rail (office 0) or in the page of an office. */
  const run = async (office, act, ...values) => {
    const answer = JSON.parse(await ask(`run?office=${office || ''}`, `return (${act})(...${JSON.stringify(values)})`))
    assert.equal(answer.error, undefined, `${name}: ${answer.error}`)
    return answer.value
  }
  await until(`${name}'s app starts`, () => fetch(`http://127.0.0.1:${port}/notifications`).then(() => true, () => false))
  /** What the rail shows. */
  const rail = () => run(0, () => [...document.querySelectorAll('.office')].map((o) => ({
    name: o.dataset.office, active: o.classList.contains('active'), connected: !!o.querySelector('.dot'),
    unread: Number(o.querySelector('.badge')?.textContent ?? 0), inCall: !!o.querySelector('.live'),
  })))
  await until('the rail is there', async () => (await rail()).length)
  return {
    child, name, ask, run, rail,
    ids: () => run(0, () => [...document.querySelectorAll('iframe')].map((f) => Number(new URL(f.src).port))),
    show: (company) => run(0, (company) => document.querySelector(`[data-office="${company}"] .round`).click(), company),
    notifications: async () => JSON.parse(await ask('notifications')),
  }
}

export const has = (app, office, selector) => until(`${app.name} has ${selector}`, () => app.run(office, (s) => !!document.querySelector(s), selector))
export const type = async (app, office, selector, value) => app.run(office, (selector, value) => {
  const field = document.querySelector(selector)
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
}, selector, value)
export const press = (app, office, text) => until(`${app.name} can press ${text}`, () => app.run(office, (text) => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent.includes(text) || b.ariaLabel?.startsWith(text))
  button?.click()
  return !!button
}, text))

/** A picture and a tone in the place of the camera and microphone, and when they were live. */
export const pretend = (app, office) => app.run(office, () => {
  window.live = []
  const { play } = HTMLMediaElement.prototype
  HTMLMediaElement.prototype.play = function () { this.muted = true; return play.call(this) } // the person at this computer should not hear it
  const clock = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 66)']))) // hidden pages have slow timers, workers do not
  MediaDevices.prototype.getUserMedia = async ({ audio, video }) => {
    const tracks = []
    if (video) {
      const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 })
      const pen = canvas.getContext('2d')
      let hue = 0
      clock.addEventListener('message', () => { pen.fillStyle = `hsl(${hue += 7}, 80%, 50%)`; pen.fillRect(0, 0, 640, 480) })
      tracks.push(...canvas.captureStream(15).getTracks())
    }
    if (audio) {
      const context = new AudioContext()
      const [tone, out] = [context.createOscillator(), context.createMediaStreamDestination()]
      tone.connect(out)
      tone.start()
      tracks.push(...out.stream.getTracks())
    }
    for (const track of tracks) window.live.push({ track, from: Date.now() })
    return new MediaStream(tracks)
  }
  const end = MediaStreamTrack.prototype.stop
  MediaStreamTrack.prototype.stop = function () {
    const entry = window.live.find((l) => l.track === this)
    if (entry) entry.to ??= Date.now()
    end.call(this)
  }
})
export const live = (app, office) => app.run(office, () => window.live.map(({ track, from, to }) => ({ kind: track.kind, from, to, state: track.readyState })))

export async function join_(app, office, name) {
  const id = (await app.ids()).at(-1)
  await has(app, id, '[name=server]')
  await type(app, id, '[name=server]', office.address)
  await press(app, id, 'Continue')
  await has(app, id, '[name=password]')
  await type(app, id, '[name=password]', office.password)
  await press(app, id, 'Continue')
  await has(app, id, '[name=name]')
  await type(app, id, '[name=name]', name)
  await pretend(app, id)
  await press(app, id, 'Walk in')
  await until(`${name} is in ${office.company}`, async () => (await app.rail()).some((o) => o.name === office.company && o.connected))
  return id
}

export const go = (app, office, place) => app.run(office, (place) => window.office.go(place), place)
export const media = (app, office) => app.run(office, async () => {
  const people = []
  for (const p of window.office.call.room?.remoteParticipants.values() ?? []) {
    const one = { tracks: p.trackPublications.size, encrypted: true, frames: 0, energy: 0, at: performance.now() / 1000 }
    for (const pub of p.trackPublications.values()) {
      one.encrypted &&= pub.isEncrypted && !!pub.track?.receiver?.transform
      const stats = [...((await pub.track?.receiver?.getStats())?.values() ?? [])].find((r) => r.type === 'inbound-rtp')
      one.frames += stats?.framesDecoded ?? 0
      one.energy += stats?.totalAudioEnergy ?? 0
    }
    people.push(one)
  }
  return people
})
/** The other one is in the call of this page: encrypted, and both picture and sound keep coming. */
export const hears = (app, office) => {
  let first
  return until(`${app.name} sees and hears the other one`, async () => {
    const [other] = await media(app, office)
    if (other?.tracks !== 2 || !other.encrypted) return
    first ??= other
    return other.frames > first.frames && other.energy > first.energy
  }, 40000)
}
/** Pictures per second, and how much sound, over some seconds. */
export async function measure(app, office, seconds) {
  const [from] = await media(app, office)
  await wait(seconds * 1000)
  const [to] = await media(app, office)
  assert.ok(to?.encrypted && to.energy > from.energy && to.frames > from.frames, `${app.name}: ${JSON.stringify({ from, to })}`)
  return `${app.name} decoded ${to.frames - from.frames} frames in ${(to.at - from.at).toFixed(0)} s`
}
export const inCall = async (app) => (await app.rail()).filter((o) => o.inCall).map((o) => o.name)
export const step = (text) => console.log(`ok  ${text}`)

/** Runs a test, and stops everything it started. */
export async function test(seconds, act) {
  patience(seconds)
  try {
    await act()
    console.log('PASS')
    await finish(0)
  } catch (error) {
    console.error(error)
    await finish(1)
  }
}
