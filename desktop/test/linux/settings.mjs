// Ana chooses her camera and so on, and signs out of and leaves offices, in the settings of the app.
import assert from 'node:assert/strict'
import { openOffice, start, step, test, until, wait, walkIn } from './setup.mjs'

await test(200, async (apps) => {
  for (const [i, company] of ['North', 'South', 'West'].entries()) await openOffice(company, 8090 + i * 10)
  const ana = await start('ana', 9301)
  apps.push(ana)
  const { page } = ana
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const panes = () => page.locator('section').evaluateAll((all) => all.map((p) => ({ name: p.querySelector('.title').firstChild.data })))
  const add = async (port) => {
    await walkIn(ana, ana.frames().at(-1), 'Ana', port)
    const frame = ana.frames().at(-1)
    await until('the map', () => frame.evaluate(() => !!window.office.scene))
    await frame.evaluate(() => { window.office.scene.renderer.render = () => {} }) // it takes long without a graphics card
  }
  await add(8090)
  for (const port of [8100, 8110]) {
    const before = ana.frames().length
    await page.getByRole('button', { name: 'Add an office' }).click()
    await until('another page', () => ana.frames().length > before)
    await add(port)
  }

  const press = (name) => page.getByRole('button', { name, exact: true }).click()
  await press('Settings')
  await press('Try camera and microphone')
  await until('the camera shows', () => page.locator('#mirror').evaluate((v) => v.videoWidth > 0 && !v.paused))
  await until('the microphone is heard', () => page.locator('#level').evaluate((m) => m.value > 0))
  const choices = (kind) => page.locator(`#${kind} option`).allTextContents()
  await until('the lists have what there is', async () => (await choices('audioinput')).length > 2 && (await choices('videoinput')).length > 1)
  const second = (await choices('audioinput'))[2]
  await page.getByLabel('Microphone', { exact: true }).selectOption(second)
  await page.locator('#volume').fill('40')
  await page.screenshot({ path: '/pictures/devices.png' })
  await press('Stop')
  assert.equal(await page.locator('#mirror').evaluate((v) => v.srcObject), null)
  await press('Play a sound')
  step('the settings show the camera and hear the microphone')
  await page.keyboard.press('Escape')
  for (const frame of ana.frames().slice(0, 2)) {
    await frame.evaluate(() => window.office.go('hall/spot-1'))
    await until('a call with the chosen microphone', () => frame.evaluate((name) => window.office.call.room?.localParticipant.getTrackPublication('microphone')?.track?.mediaStreamTrack.label === name, second))
  }
  step('what was chosen counts for the calls of every office')
  await ana.frames()[1].getByRole('button', { name: 'Leave the meeting' }).evaluate((b) => b.click())
  await until('no call', async () => !(await page.locator('.office.in-call').count()))
  await press('Settings')
  await page.getByRole('tab', { name: 'Connected offices' }).click()
  await page.screenshot({ path: '/pictures/settings.png' })
  const west = page.locator('[data-entry="West"]')
  await west.getByText('Signed in with the office password').waitFor()
  await press('Sign out of West')
  const last = ana.frames().at(-1)
  await last.locator('[name=password]').waitFor() // of the same office
  assert.equal(await page.locator('[data-office="West"]').count(), 1)
  await press('Settings')
  await page.getByRole('tab', { name: 'Connected offices' }).click()
  await west.getByText('Not signed in').waitFor()
  await page.screenshot({ path: '/pictures/signed-out.png' })
  step('signing out keeps the office, and asks to sign in there again')
  await press('Leave West')
  await press('Keep it')
  await wait(500)
  assert.equal((await panes()).length, 3)
  await press('Leave West')
  await page.screenshot({ path: '/pictures/leaving.png' })
  await press('Leave permanently')
  await until('West is gone', async () => (await panes()).map((p) => p.name).join() === 'North,South')
  assert.equal(await page.locator('.entry').count(), 2)
  await page.getByRole('tab', { name: 'About' }).click()
  await page.getByText(/^Version /).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Source code and license' }).getAttribute('href'), 'https://github.com/dlebee/virtual-office')
  await page.screenshot({ path: '/pictures/about.png' })
  await page.keyboard.press('Escape')
  assert.equal(await page.getByRole('dialog').count(), 0)
  await page.reload()
  await until('and stays away', async () => (await panes()).map((p) => p.name).join() === 'North,South')
  step('an office is left in the settings of the app')

  await press('Settings')
  await page.getByRole('tab', { name: 'Connected offices' }).click()
  for (const name of ['North', 'South']) { await press(`Leave ${name}`); await press('Leave permanently') }
  await until('an empty page', async () => (await panes()).length === 1 && ana.frames().length === 1)
  await page.keyboard.press('Escape')
  await add(8090)
  step('after leaving the last office one can join again')
  assert.deepEqual(errors, [])
})
