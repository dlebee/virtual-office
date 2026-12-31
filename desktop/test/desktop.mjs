// Ana and Ben each have the desktop app, with one or two offices in it.
// LONG=180 keeps the call going for that many seconds, with Ana's window hidden.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { go, has, hears, inCall, join_, live, measure, media, press, startApp, startOffice, step, stop, temp, test, type, until, wait } from './setup.mjs'

const LONG = Number(process.env.LONG ?? 0)

await test(240 + LONG, async () => {
  const [north, south] = [await startOffice('North', 'the north password', 8400), await startOffice('South', 'the south password', 8410)]
  let ana = await startApp('Ana', 8430)
  const ben = await startApp('Ben', 8431)
  const anaNorth = await join_(ana, north, 'Ana')
  const benNorth = await join_(ben, north, 'Ben')
  await ana.run(0, () => document.getElementById('add').click())
  await until('a second page', async () => (await ana.ids()).length === 2)
  const anaSouth = await join_(ana, south, 'Ana')
  assert.deepEqual((await ana.rail()).map((o) => [o.name, o.active, o.connected]), [['North', false, true], ['South', true, true]])
  step('two offices with different passwords, both connected')

  assert.equal(await ana.run(anaNorth, () => fetch('/wails/runtime.js').then((r) => r.status)), 404)
  assert.equal(await ana.run(anaNorth, (other) => fetch(`wails://office:${other}/`).then((r) => r.text(), () => 'refused'), anaSouth), 'refused')
  await ana.run(anaNorth, (other) => fetch('wails://office/shell/remove', { method: 'POST', headers: { 'X-Office': 'yes' }, body: other }).then(() => {}, () => {}), anaSouth)
  assert.equal((await ana.rail()).length, 2)
  step('an office reaches neither Wails, nor the rail, nor the other office')

  await press(ben, benNorth, 'Chat')
  await has(ben, benNorth, '.chat textarea')
  await type(ben, benNorth, '.chat textarea', 'lunch?')
  await ben.run(benNorth, () => document.querySelector('.chat textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
  const [news] = await until('Ana hears about the message', async () => { const n = await ana.notifications(); return n.length && n })
  assert.equal(news.office, anaNorth)
  assert.match(news.title, /^North: Ben/)
  assert.equal(news.body, 'lunch?')
  assert.equal((await ana.rail())[0].unread, 1)
  await ana.ask(`click?office=${news.office}&channel=${encodeURIComponent(news.channel)}`)
  await until('the click opens North', async () => (await ana.rail())[0].active)
  await until('and its chat', () => ana.run(anaNorth, () => !!document.querySelector('.chat')?.innerText.includes('lunch?')))
  await ana.ask('focus?on=yes')
  await until('the message is read', async () => (await ana.rail())[0].unread === 0)
  step(`a message to the office behind: "${news.title}", a badge, and a click that opens it`)

  await go(ana, anaNorth, 'hall/spot-1')
  await go(ben, benNorth, 'hall/spot-1')
  await Promise.all([hears(ana, anaNorth), hears(ben, benNorth)])
  step(`an encrypted call between two of these apps: ${(await Promise.all([measure(ana, anaNorth, 8), measure(ben, benNorth, 8)])).join(', ')}`)
  assert.deepEqual(await inCall(ana), ['North'])
  if (LONG) {
    await ana.ask('hide')
    for (let left = LONG; left > 0; left -= 30) {
      step(`with Ana's window hidden: ${(await Promise.all([measure(ana, anaNorth, 29), measure(ben, benNorth, 29)])).join(', ')}`)
    }
    await ana.ask('show')
  }

  await go(ana, anaSouth, 'hall/spot-1')
  await until('the call moves to South', async () => (await inCall(ana)).join() === 'South')
  await until('Ana left the call in North', async () => !(await media(ben, benNorth)).length)
  await until('South has the microphone', async () => (await live(ana, anaSouth)).length >= 2)
  const [before, after] = [await live(ana, anaNorth), await live(ana, anaSouth)]
  assert.ok(before.length >= 2 && before.every((l) => l.to && l.state === 'ended'), JSON.stringify(before))
  const between = Math.min(...after.map((l) => l.from)) - Math.max(...before.map((l) => l.to))
  assert.ok(between >= 0, JSON.stringify({ before, after }))
  step(`the camera and microphone were off in North ${between} ms before they went on in South`)

  await ana.ask('close')
  await until('closing the window ends the call', async () => !(await inCall(ana)).length)
  assert.ok((await live(ana, anaSouth)).every((l) => l.state === 'ended'))
  assert.ok((await ana.rail()).every((o) => o.connected))
  step('without its window the app has no call, and stays connected')

  await stop(ana.child)
  for (const file of ['offices', anaNorth, anaSouth]) assert.equal(statSync(join(temp, 'Ana', `${file}.json`)).mode & 0o777, 0o600)
  ana = await startApp('Ana', 8430)
  await until('both offices are back without signing in', async () => (await ana.rail()).filter((o) => o.connected).length === 2)
  step('a restart walks into both offices again')

  const press = async (text) => {
    await ana.run(anaSouth, (text) => [...document.querySelectorAll('button')].find((b) => (b.ariaLabel ?? b.textContent).trim() === text).click(), text)
    await wait(200)
  }
  await press('Office settings')
  await press('Remove this office…')
  await press('Keep it')
  await wait(500)
  assert.equal((await ana.rail()).length, 2)
  await press('Remove this office…')
  await press('Remove')
  await until('South is gone', async () => (await ana.rail()).map((o) => o.name).join() === 'North')
  assert.throws(() => statSync(join(temp, 'Ana', `${anaSouth}.json`)))
  step('removing an office asks first, and forgets its sign-in')
  assert.throws(() => execFileSync('security', ['find-generic-password', '-l', 'OfficeTest WebCrypto Master Key'], { stdio: 'ignore' }))
  step('WebKit made no key in the keychain, so macOS has nothing to ask')
})
