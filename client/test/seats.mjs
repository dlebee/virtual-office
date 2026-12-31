// The same client chooses seats, keeps the map across restarts and can switch back.
import assert from 'node:assert/strict'
import { arrived, clickAt, enter, finish, goTo, launch, open, person, showMap, signIn, startOffice, steady, until } from './setup.mjs'

await finish(async () => {
  const site = await startOffice(8240)
  const page = await open(await launch(), site)
  await signIn(page)
  await enter(page, 'Me')
  const room = await page.evaluate(() => window.office.plan.spots.find((s) => s.id === 'engineering/spot-1'))
  const desk = await page.evaluate(() => window.office.plan.desks.find((d) => d.id === 'engineering/desk-1'))
  await goTo(page, desk.id)
  await until(page, 'desk assigned', (id) => window.office.state.value.people[0].desk === id, desk.id)
  await arrived(page, 'Me')
  const head = (z) => page.evaluate(({ x, z }) => window.office.scene.headFor({ x, z }, false), { x: desk.x, z })
  await head(desk.z - 2.5)
  await until(page, 'left desk', () => window.office.scene.settled && !!window.office.state.value.people[0].at)
  await head(desk.z - 1.5)
  await until(page, 'sat at desk automatically', () => !window.office.state.value.people[0].at && window.office.scene.robots.get(window.office.me.value).pose === 'SitWork')
  await arrived(page, 'Me')

  await page.evaluate(() => window.office.scene.focus())
  await steady(page)
  const rim = await page.evaluate(() => window.office.plan.seats[0])
  await clickAt(page, rim.x, 0.45, rim.z, 'right')
  await page.getByRole('menuitem', { name: 'Sit here' }).click({ timeout: 5000 })
  await until(page, 'resting on the fountain', () => window.office.scene.robots.get(window.office.me.value).pose === 'Sit')
  await arrived(page, 'Me')

  await goTo(page, room.id)
  await showMap(page)
  await arrived(page, 'Me')
  await steady(page)
  const chair = room.seats[1]
  await clickAt(page, chair.x, 0.45, chair.z, 'right')
  await page.getByRole('menuitem', { name: 'Sit here' }).click({ timeout: 5000 })
  await until(page, 'changed seats', () => window.office.state.value.people[0].seat === 1)
  await arrived(page, 'Me')
  assert.equal((await person(page, 'Me')).spot, room.id)

  const restart = async () => {
    page.leaving = true
    await page.reload()
    page.leaving = false
    await page.getByRole('button', { name: 'Walk in' }).click()
    await page.getByRole('button', { name: 'Leave the office' }).waitFor()
    await goTo(page, 'hall/spot-1')
  }
  await restart()
  await page.getByRole('button', { name: 'Show the meeting' }).click()
  await restart()
  await page.getByRole('button', { name: 'Show the map' }).waitFor()
})
