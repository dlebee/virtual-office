// Ana and Ben are two people on this computer, each with the app in a real Chromium.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(what, check, timeout = 40000) {
  for (const end = Date.now() + timeout; ; await wait(200)) {
    const value = await check()
    if (value) return value
    assert.ok(Date.now() < end, `never happened: ${what}`)
  }
}
const step = (text) => console.log(`ok  ${text}`)
const say = (name, stream) => stream.on('data', (data) => { if (process.env.DEBUG) process.stderr.write(`${name}: ${data}`) })

mkdirSync('/srv/office')
copyFileSync('/office/office.yaml', '/srv/office/office.yaml')
execFileSync('/office/server', ['password'], { cwd: '/srv/office', input: 'the office password\n', stdio: ['pipe', 'ignore', 'inherit'] })
const server = spawn('/office/server', { cwd: '/srv/office', env: { ...process.env, OFFICE_ADDR: '127.0.0.1:8090' } })
say('server', server.stderr)
await until('the office opens', () => fetch('http://127.0.0.1:8090/api/door').then((r) => r.ok, () => false))

// The app finds this one first. It only adds what a container and a test need, and does not answer for the person.
writeFileSync('/usr/local/bin/google-chrome-stable', `#!/bin/sh
exec chromium "$@" --no-sandbox --mute-audio --use-fake-device-for-media-stream --remote-debugging-port=$CDP
`)
chmodSync('/usr/local/bin/google-chrome-stable', 0o755)

async function start(name, port, ...args) {
  const child = spawn('su', [name, '-c', `cd ~ && CDP=${port} exec dbus-run-session -- xvfb-run -a -s '-screen 0 1500x900x24' /office/app ${args.map((a) => `'${a}'`).join(' ')}`])
  say(name, child.stderr)
  const browser = await until(`${name}'s window opens`, () => chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null))
  const page = await until('its page', () => browser.contexts()[0].pages().find((p) => p.url().startsWith('http://office.localhost')))
  const frames = () => page.frames().filter((f) => f !== page.mainFrame())
  await until('an office', () => frames().length)
  const app = { name, child, browser, page, frames, rail: () => page.locator('.office').evaluateAll((all) => all.map((o) => ({ name: o.dataset.office, active: o.classList.contains('active'), connected: !!o.querySelector('.dot'), unread: Number(o.querySelector('.badge')?.textContent ?? 0) }))) }
  return app
}
async function walkIn(app, frame, name) {
  await frame.locator('[name=server]').fill('127.0.0.1:8090')
  await frame.locator('[name=password]').fill('the office password')
  await frame.getByRole('button', { name: 'Continue' }).click()
  await frame.locator('[name=name]').fill(name)
  await frame.getByRole('button', { name: 'Walk in' }).click()
  await until(`${name} is in`, async () => (await app.rail()).some((o) => o.connected))
}
const as = (name, command) => execFileSync('su', [name, '-c', command], { encoding: 'utf8' })

let ana
setTimeout(() => { console.error('took too long'); process.exit(1) }, 240_000).unref()
try {
  ana = await start('ana', 9301)
  const ben = await start('ben', 9302)
  const [anaIn, benIn] = [ana.frames()[0], ben.frames()[0]]
  await walkIn(ana, anaIn, 'Ana')
  await walkIn(ben, benIn, 'Ben')
  step('both walk in')

  const address = new URL(ana.page.url())
  const status = (host, path = '/') => as('ben', `curl -s -o /dev/null -w '%{http_code}' -H 'Host: ${host}' 'http://127.0.0.1:${address.port}${path}'`)
  const command = as('ben', 'ps -eo args').split('\n').find((line) => line.includes(`${address.host}/?ticket=`))
  assert.ok(command)
  assert.deepEqual([
    status(address.host), status(`20001.${address.host}`), status(`evil.example:${address.port}`), status(address.host, new URL(/http\S+ticket=\w+/.exec(command)[0]).search),
  ], ['403', '403', '404', '403'])
  assert.equal(await anaIn.evaluate((rail) => fetch(rail).then((r) => r.text(), () => 'refused'), address.origin), 'refused')
  step('nobody else on this computer gets the pages, also not with the used ticket')

  for (const frame of [anaIn, benIn]) await frame.evaluate(() => window.office.go('hall/spot-1'))
  const media = (frame) => frame.evaluate(async () => {
    const out = { frames: 0, energy: 0, encrypted: true }
    for (const p of window.office.call.room?.remoteParticipants.values() ?? []) for (const t of p.trackPublications.values()) {
      out.encrypted &&= t.isEncrypted
      for (const s of (await t.track?.receiver?.getStats())?.values() ?? []) if (s.type === 'inbound-rtp') { out.frames += s.framesDecoded ?? 0; out.energy += s.totalAudioEnergy ?? 0 }
    }
    return out
  })
  for (const frame of [anaIn, benIn]) await until('picture and sound', async () => { const m = await media(frame); return m.frames > 10 && m.energy > 0 && m.encrypted })
  const [from, to] = [await media(benIn), await wait(5000).then(() => media(benIn))]
  assert.ok(to.frames > from.frames)
  step(`an encrypted call both ways, without a question from the browser: ${to.frames - from.frames} frames in 5 s`)

  await ana.page.evaluate(() => { window.shown = []; window.Notification = class { constructor(title, { body }) { window.shown.push({ title, body, it: this }) } close() {} } })
  assert.equal(await anaIn.evaluate(() => Notification.permission), 'denied')
  await ana.page.evaluate(() => { document.hasFocus = () => false })
  await ana.page.getByRole('button', { name: 'Add an office' }).click()
  await until('a second page', () => ana.frames().length === 2)
  await wait(1000)
  await benIn.getByRole('button', { name: /^Chat/ }).click()
  await benIn.locator('.chat textarea').fill('lunch?')
  await benIn.locator('.chat textarea').press('Enter')
  await until('a notification', () => ana.page.evaluate(() => window.shown.some((n) => n.body === 'lunch?')))
  assert.equal((await ana.rail())[0].unread, 1)
  await ana.page.evaluate(() => window.shown.find((n) => n.body === 'lunch?').it.onclick())
  await until('the click opens the office', async () => (await ana.rail())[0].active)
  await anaIn.locator('.chat', { hasText: 'lunch?' }).waitFor()
  step('a message notifies, and a click on it opens the chat')

  await ana.page.keyboard.press('Control+2')
  await until('Ctrl+2 shows the second office', async () => (await ana.rail())[1].active)
  await ana.frames()[1].locator('[name=server]').press('Control+1')
  await until('Ctrl+1 shows the first', async () => (await ana.rail())[0].active)
  step('the keys change between offices')

  const link = `office://join/guest-${'0a'.repeat(16)}?server=${encodeURIComponent('http://127.0.0.1:8090')}#${'secret'.repeat(6)}`
  as('ana', `/office/app '${link}'`)
  await ana.frames()[1].locator('[name=code]').waitFor()
  assert.equal(as('ana', 'grep -rl secretsecret ~/.config/Office --include=*.json || true'), '')
  step('a second start passes its invitation on')

  await ana.browser.close().catch(() => {})
  await as('ana', 'pkill -TERM -u ana -x app || true')
  await until('the app ends', () => ana.child.exitCode !== null || ana.child.signalCode)
  assert.equal(as('ana', 'pgrep -u ana chromium || true'), '')
  ana = await start('ana', 9303, link)
  await until('Ana is back without signing in', async () => (await ana.rail())[0].connected)
  await ana.frames()[1].locator('[name=code]').waitFor()
  assert.match(as('ana', 'stat -c %a ~/.config/Office/20001.json'), /^600/)
  step('a restart, with an invitation, walks in again')

  await ana.page.close()
  await until('closing the window ends the app', () => ana.child.exitCode !== null)
  step('closing the window ends the app')
  console.log('PASS')
  process.exit(0)
} catch (error) {
  console.error(error)
  for (const f of ana?.page.frames() ?? []) console.error(f.url().replace(/ticket=.*/, ''), await f.evaluate(() => [document.readyState, document.body.innerText.slice(0, 300)]).catch(String))
  process.exit(1)
}
