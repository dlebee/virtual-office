// Ana is in several offices, and sees them next to each other.
import assert from 'node:assert/strict'
import { openOffice, start, step, test, until, wait, walkIn } from './setup.mjs'

await test(300, async (apps) => {
  for (const [i, company] of ['North', 'South', 'West'].entries()) await openOffice(company, 8090 + i * 10, i ? '' : 'logo.svg')
  const ana = await start('ana', 9301)
  apps.push(ana)
  const { page } = ana
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // Without a graphics card every picture takes long, so it only draws for the screenshots.
  const draw = (on, ...frames) => Promise.all(frames.map((f) => f.evaluate((on) => {
    const { renderer } = window.office.scene
    window.render ??= renderer.render
    renderer.render = on ? window.render : () => {}
  }, on)))
  const picture = async (name) => {
    await draw(true, ...ana.frames())
    await wait(6000)
    await page.screenshot({ path: `/pictures/${name}.png` })
    await draw(false, ...ana.frames())
  }
  const add = async (port) => {
    await walkIn(ana, ana.frames().at(-1), 'Ana', port)
    await ana.frames().at(-1).getByRole('button', { name: 'Leave the office' }).waitFor()
    await until('the map', () => ana.frames().at(-1).evaluate(() => !!window.office.scene?.robots.size))
    await draw(false, ana.frames().at(-1))
  }
  const panes = () => page.locator('section').evaluateAll((all) => all.map((p) => {
    const { left, width } = p.getBoundingClientRect()
    return { name: p.querySelector('.title').firstChild.data, shown: getComputedStyle(p).visibility === 'visible', active: p.classList.contains('active'), focus: p.contains(document.activeElement), left: Math.round(left), width: Math.round(width) }
  }))
  const shown = async () => (await panes()).filter((p) => p.shown).map((p) => p.name).join()
  const shows = (names) => until(`it shows ${names}`, async () => (await shown()) === names)
  const far = (frame) => frame.evaluate(() => window.office.scene.controls.getDistance())
  const covered = () => Promise.all(ana.frames().map((f) => f.evaluate(() => window.office.scene?.covered)))
  const over = async (i) => { const p = (await panes())[i]; await page.mouse.move(p.left + p.width / 2, 450) }
  const scroll = async (dy, times = 1, dx = 0) => { for (let i = 0; i < times; i++) { await page.mouse.wheel(dx, dy); await wait(40) } }
  const still = () => wait(900) // a new swipe, after any change
  const button = page.getByRole('button', { name: 'Offices side by side' })
  const farthest = async (frame) => { // most of the way at once
    await scroll(100)
    await frame.evaluate(() => { const { camera, controls } = window.office.scene; camera.position.sub(controls.target).setLength(290).add(controls.target) })
    await until('the map is at its farthest', async () => { await scroll(100, 2); return (await far(frame)) > 329 })
  }

  await add(8090)
  const [north] = ana.frames()
  await over(0)
  await farthest(north)
  await still()
  await scroll(100, 8)
  await wait(500)
  assert.equal(await shown(), 'North')
  assert.equal(await button.isVisible(), false)
  const logo = page.locator('[data-office="North"] .round img')
  await until('the rail shows the picture of the office', () => logo.evaluate((i) => i.complete && i.naturalWidth === 96))
  step('with one office nothing changes, and it shows its picture')

  await page.getByRole('button', { name: 'Add an office' }).click()
  await until('a second page', () => ana.frames().length === 2)
  await add(8100)
  const south = ana.frames()[1]
  await over(1)
  await until('the map of South moves', async () => { const a = await far(south); await wait(500); return Math.abs((await far(south)) - a) < 0.1 })
  await still()
  assert.ok((await far(south)) < 300)
  await scroll(100, 14) // one long swipe
  await wait(300)
  assert.equal(await shown(), 'South')
  await farthest(south)
  await still()
  assert.equal(await shown(), 'South')
  step('a swipe that ends at the farthest does not go on to the others')

  await scroll(60)
  await still()
  assert.equal(await shown(), 'South')
  await scroll(100, 10) // more than needed: the rest must not change it back, or move a map
  await shows('North,South')
  await wait(500)
  assert.equal(await shown(), 'North,South')
  let now = await panes()
  assert.ok(now.every((p) => p.width >= 480) && now[1].left >= now[0].left + now[0].width, JSON.stringify(now))
  assert.deepEqual(now.map((p) => p.active), [false, true])
  assert.deepEqual(await covered(), [false, false])
  step('a push beyond it shows both next to each other, and both draw')

  await picture('side-by-side')

  const placeOf = (frame) => frame.evaluate(() => { const { scene, state } = window.office; const { x, z } = scene.robots.get(state.value.people.find((p) => p.name === 'Ana').id).root.position; return [x, z] })
  const walks = async (frame) => { const [a, b] = await placeOf(frame); await wait(700); const [c, d] = await placeOf(frame); return Math.hypot(a - c, b - d) > 0.3 }
  await page.mouse.click(now[0].left + 60, 700)
  await until('a click gives North the keys', async () => { const [n] = await panes(); return n.active && n.focus })
  assert.equal(await shown(), 'North,South')
  await page.keyboard.down('KeyS')
  assert.deepEqual(await Promise.all([walks(north), walks(south)]), [true, false])
  await page.keyboard.up('KeyS')
  step('only the office that was clicked gets the keys')

  await over(1)
  await still()
  await scroll(-60)
  await still()
  await scroll(100, 5)
  await still()
  assert.equal(await shown(), 'North,South')
  await scroll(-100, 6)
  await shows('South')
  await wait(400)
  assert.equal(await shown(), 'South')
  assert.deepEqual(await covered(), [true, false])
  await still()
  const whole = await far(south)
  await scroll(-100, 5)
  await until('the map comes closer', async () => (await far(south)) < whole * 0.9)
  assert.equal(await shown(), 'South')
  step('scrolling in on the other one lets it fill the window, and then moves its map')

  await button.click()
  await shows('North,South')
  await page.locator('.title', { hasText: 'North' }).click()
  await shows('North')
  await button.click()
  await shows('North,South')
  await page.locator('[data-office="South"] .round').click()
  await shows('South')
  await button.click()
  await shows('North,South')
  await button.click()
  await shows('South')
  step('the buttons and the names do the same')

  await north.evaluate(() => window.office.go('hall/spot-1'))
  const inCall = () => page.locator('.office').evaluateAll((all) => all.filter((o) => o.querySelector('.live')).map((o) => o.dataset.office).join())
  await until('a call in North', async () => (await inCall()) === 'North')
  await button.click()
  await shows('North,South')
  await south.evaluate(() => window.office.go('hall/spot-1'))
  await until('the call moves to South', async () => (await inCall()) === 'South')
  await until('and North has none', () => north.evaluate(() => !window.office.call.room))
  step('side by side, too, only one has the camera and the microphone')

  await page.getByRole('button', { name: 'Add an office' }).click()
  await until('a third page', () => ana.frames().length === 3)
  await until('it fills the window', async () => (await panes()).filter((p) => p.shown).length === 1)
  await add(8110)
  await button.click()
  await shows('North,South,West')
  const scrolled = () => page.locator('main').evaluate((m) => m.scrollLeft)
  await until('the active one is in view', async () => (await scrolled()) > 0)
  now = await panes()
  assert.ok(now.every((p) => p.width >= 480), JSON.stringify(now))
  await over(2)
  await still()
  const end = await scrolled()
  await scroll(0, 6, -80)
  await until('it scrolls along', async () => (await scrolled()) < end - 50)
  assert.equal(await shown(), 'North,South,West')
  await picture('three')
  step('a swipe sideways shows more of them')

  const press = (name) => page.getByRole('button', { name, exact: true }).click()
  await press('Settings')
  await page.screenshot({ path: '/pictures/settings.png' })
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
  await page.keyboard.press('Escape')
  assert.equal(await page.getByRole('dialog').count(), 0)
  await page.reload()
  await until('and stays away', async () => (await panes()).map((p) => p.name).join() === 'North,South')
  step('an office is left in the settings of the app')
  assert.deepEqual(errors, [])
})
