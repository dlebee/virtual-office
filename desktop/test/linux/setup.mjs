// For the tests in the container: offices, and people on this computer who each have the app in a real Chromium.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export async function until(what, check, timeout = 40000) {
  for (const end = Date.now() + timeout; ; await wait(200)) {
    const value = await check()
    if (value) return value
    assert.ok(Date.now() < end, `never happened: ${what}`)
  }
}
export const step = (text) => console.log(`ok  ${text}`)
const say = (name, stream) => stream.on('data', (data) => { if (process.env.DEBUG) process.stderr.write(`${name}: ${data}`) })

/** Opens an office. Its media ports are the two after this one. */
export async function openOffice(company, port, image = '') {
  const cwd = `/srv/${company}`
  mkdirSync(cwd)
  writeFileSync(`${cwd}/office.yaml`, readFileSync('/office/office.yaml', 'utf8').replace(/^company: .*/m, `company: ${company}${image && `\nimage: ${image}`}`))
  if (image) writeFileSync(`${cwd}/${image}`, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path fill="#08f" d="M2 2h6v6H2z"/></svg>')
  execFileSync('/office/server', ['password'], { cwd, input: 'the office password\n', stdio: ['pipe', 'ignore', 'inherit'] })
  say(company, spawn('/office/server', { cwd, env: { ...process.env, OFFICE_ADDR: `127.0.0.1:${port}`, OFFICE_MEDIA_PORT: String(port + 1) } }).stderr)
  await until(`${company} opens`, () => fetch(`http://127.0.0.1:${port}/api/door`).then((r) => r.ok, () => false))
}

// The app finds this one first. It only adds what a container and a test need, and does not answer for the person.
writeFileSync('/usr/local/bin/google-chrome-stable', `#!/bin/sh
exec chromium "$@" --no-sandbox --enable-unsafe-swiftshader --mute-audio --use-fake-device-for-media-stream --remote-debugging-port=$CDP
`)
chmodSync('/usr/local/bin/google-chrome-stable', 0o755)

export async function start(name, port, ...args) {
  const child = spawn('su', [name, '-c', `cd ~ && CDP=${port} exec dbus-run-session -- xvfb-run -a -s '-screen 0 1500x900x24' /office/app ${args.map((a) => `'${a}'`).join(' ')}`])
  say(name, child.stderr)
  const browser = await until(`${name}'s window opens`, () => chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null))
  const page = await until('its page', () => browser.contexts()[0].pages().find((p) => p.url().startsWith('http://office.localhost')))
  const frames = () => page.frames().filter((f) => f !== page.mainFrame())
  await until('an office', () => frames().length)
  const app = { name, child, browser, page, frames, rail: () => page.locator('.office').evaluateAll((all) => all.map((o) => ({ name: o.dataset.office, active: o.classList.contains('active'), connected: !!o.querySelector('.dot'), unread: Number(o.querySelector('.badge')?.textContent ?? 0) }))) }
  return app
}
export async function walkIn(app, frame, name, port = 8090) {
  await frame.locator('[name=server]').fill(`127.0.0.1:${port}`)
  await frame.getByRole('button', { name: 'Continue' }).click()
  await frame.locator('[name=password]').fill('the office password')
  await frame.getByRole('button', { name: 'Continue' }).click()
  await frame.locator('[name=name]').fill(name)
  await frame.getByRole('button', { name: 'Walk in' }).click()
  await until(`${name} is in`, async () => (await app.rail()).some((o) => o.connected && o.active))
}
export const as = (name, command) => execFileSync('su', [name, '-c', command], { encoding: 'utf8' })

/** Runs a test, and says what the pages of these apps showed if it fails. */
export async function test(seconds, act) {
  const apps = []
  setTimeout(() => { console.error('took too long'); process.exit(1) }, seconds * 1000).unref()
  try {
    await act(apps)
    console.log('PASS')
    process.exit(0)
  } catch (error) {
    console.error(error)
    for (const f of apps.at(-1)?.page.frames() ?? []) console.error(f.url().replace(/ticket=.*/, ''), await f.evaluate(() => [document.readyState, document.body.innerText.slice(0, 300)]).catch(String))
    process.exit(1)
  }
}
