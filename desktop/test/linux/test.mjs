// Ana and Ben are two people on this computer.
import assert from 'node:assert/strict'
import { as, openOffice, start, step, test, until, wait, walkIn } from './setup.mjs'

await test(240, async (apps) => {
  await openOffice('Office', 8090)
  let ana = await start('ana', 9301)
  apps.push(ana)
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

  const inCall = () => anaIn.evaluate(async () => {
    const { room } = window.office.call
    const now = room.getActiveDevice('audioinput')
    const devices = await navigator.mediaDevices.enumerateDevices()
    const used = room.localParticipant.getTrackPublication('microphone').track.mediaStreamTrack.label
    return { used, now: devices.find((d) => d.kind === 'audioinput' && d.deviceId === now)?.label, loud: [...document.querySelectorAll('body > audio')].map((a) => a.volume) }
  })
  await ana.page.getByRole('button', { name: 'Settings', exact: true }).click()
  assert.ok(await ana.page.locator('#try').isDisabled()) // the call has them
  const names = () => ana.page.locator('#audioinput option').allTextContents()
  await until('the settings know the names from the call', async () => (await names()).length > 2)
  const other = (await names()).slice(1).find((n) => !n.includes('Default')) 
  const before = (await inCall()).used
  const next = (await names()).slice(1).find((n) => n !== before && !n.includes('Default')) ?? other
  await ana.page.locator('#audioinput').selectOption(next)
  await until('the call uses the other microphone', async () => (await inCall()).used === next)
  await ana.page.locator('#volume').fill('40')
  await ana.page.locator('#volume').dispatchEvent('change')
  await until('others are quieter', async () => { const { loud } = await inCall(); return loud.length === 1 && loud[0] === 0.4 })
  await ana.page.screenshot({ path: '/pictures/devices-in-call.png' })
  await ana.page.getByRole('button', { name: 'Close settings' }).click()
  assert.deepEqual(await benIn.evaluate(() => [...document.querySelectorAll('body > audio')].map((a) => a.volume)), [1])
  step(`the settings change the microphone and the volume of a call that runs: ${before} -> ${next}`)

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
  apps.push(ana)
  await until('Ana is back without signing in', async () => (await ana.rail())[0].connected)
  await ana.frames()[1].locator('[name=code]').waitFor()
  assert.match(as('ana', 'stat -c %a ~/.config/Office/20001.json'), /^600/)
  step('a restart, with an invitation, walks in again')

  await ana.page.close()
  await until('closing the window ends the app', () => ana.child.exitCode !== null)
  step('closing the window ends the app')
})
