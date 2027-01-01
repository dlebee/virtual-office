// Reactions and their keys, and what people can do with each other from the wheel.
import assert from 'node:assert/strict'
import { arrived, at, choose, enter, finish, goTo, launch, live, open, person, showMap, signIn, startOffice, steady, until, wheel } from './setup.mjs'

await finish(async () => {
  const site = await startOffice(8140)
  const browser = await launch()
  const [ana, ben, cleo] = await Promise.all([1, 2, 3].map(() => open(browser, site)))
  await Promise.all([ana, ben, cleo].map((page) => signIn(page)))
  await enter(ana, 'Ana') // one after another, so they stand next to each other in this order
  await enter(ben, 'Ben')
  await enter(cleo, 'Cleo')
  await Promise.all([ana, ben, cleo].map((page) => until(page, 'everyone is in', () => window.office.state.value.people.length === 3)))

  const shows = (page, name, emoji) => page.locator('.card', { hasText: name }).locator('.reaction', { hasText: emoji }).waitFor({ timeout: 5000 })
  const reactions = (page) => page.received.map((m) => JSON.parse(m)).filter((m) => m.type === 'react').map((m) => m.reaction)

  // The wheel of reactions.
  await steady(ana)
  await ana.keyboard.press('r')
  await wheel(ana, 'Reactions').waitFor()
  await wheel(ana, 'Reactions').getByRole('menuitem', { name: 'Clap R 3' }).waitFor() // it says how to do it with the keys
  await ana.screenshot({ path: 'test/reactions.png' })
  await wheel(ana, 'Reactions').getByRole('menuitem', { name: 'Clap' }).click()
  await Promise.all([ana, ben, cleo].map((page) => shows(page, 'Ana', '👏')))
  assert.equal(await ben.evaluate(() => window.office.scene.robots.get(window.office.state.value.people.find((p) => p.name === 'Ana').id).acting), 'Clap', 'the robot of Ana does not clap')
  await ben.screenshot({ path: 'test/reaction-seen.png' })
  await wheel(ana, 'Reactions').waitFor({ state: 'detached' })
  const told = ana.getByRole('status').filter({ hasText: 'press R, then' })
  await told.filter({ hasText: 'Clap: press R, then 3' }).waitFor()
  await told.waitFor({ state: 'detached', timeout: 8000 })

  // R and then the number does it, and has nothing to teach.
  await ana.keyboard.press('r')
  await ana.keyboard.press('5')
  await Promise.all([ana, ben, cleo].map((page) => shows(page, 'Ana', '😂')))
  await wheel(ana, 'Reactions').waitFor({ state: 'detached' })
  assert.equal(await told.count(), 0, 'it explains the keys to who just used them')

  // Another key for one of them. It takes the key from whatever had it.
  await ana.keyboard.press('r')
  await ana.getByRole('button', { name: 'Change keys' }).click()
  const keysOf = ana.getByRole('dialog', { name: 'Keys for reactions' })
  await keysOf.getByRole('button', { name: 'Dance' }).click()
  await ana.screenshot({ path: 'test/keys.png' })
  await ana.keyboard.press('g')
  await keysOf.getByRole('button', { name: 'Dance' }).filter({ hasText: 'G' }).waitFor()
  await keysOf.getByRole('button', { name: 'Wave' }).click()
  await ana.keyboard.press('2') // that was Yes
  await keysOf.getByRole('button', { name: 'Yes' }).filter({ hasText: 'none' }).waitFor()
  await keysOf.getByRole('button', { name: 'Done' }).click()
  await ana.keyboard.press('Escape')
  await wheel(ana, 'Reactions').waitFor({ state: 'detached' })
  await ana.keyboard.press('g')
  await Promise.all([ben, cleo].map((page) => shows(page, 'Ana', '🪩')))

  ana.leaving = true
  await ana.reload()
  ana.leaving = false
  await ana.getByRole('button', { name: 'Walk in' }).click()
  await until(ana, 'Ana is back', () => window.office.state.value?.people.length === 3)
  await until(ben, 'Ben sees Ana', () => window.office.state.value.people.length === 3)
  await until(ben, 'the last reaction is over', () => !document.querySelector('.card .reaction'))
  const before = reactions(ben).length
  await ana.keyboard.press('g')
  await shows(ben, 'Ana', '🪩')
  await ana.keyboard.press('0') // was Spin and still is; the old key of Dance does nothing
  await shows(ben, 'Ana', '🌀')
  await ana.keyboard.press('9')
  await ana.keyboard.press('2')
  await shows(ben, 'Ana', '👋')
  assert.deepEqual(reactions(ben).slice(before), ['dance', 'spin', 'wave'])

  // F is for whoever is closest.
  const closest = await ana.evaluate(() => {
    const { scene, me, state } = window.office
    const mine = scene.robots.get(me.value).root.position
    const [first] = state.value.people.filter((p) => p.id !== me.value).sort((a, b) => scene.robots.get(a.id).root.position.distanceTo(mine) - scene.robots.get(b.id).root.position.distanceTo(mine))
    return first.name
  })
  await ana.keyboard.press('f')
  await wheel(ana, closest).waitFor()
  await ana.keyboard.press('Escape')
  await wheel(ana, closest).waitFor({ state: 'detached' })

  // Meet: both go to a 1:1, once Ben wants to.
  await choose(ana, 'Ben', 'Meet')
  await ben.locator('.invitation', { hasText: 'Ana invites you' }).getByRole('button', { name: 'Join' }).click()
  await until(cleo, 'Ana and Ben meet', () => {
    const [a, b] = ['Ana', 'Ben'].map((name) => window.office.state.value.people.find((p) => p.name === name).spot)
    return a !== '' && a === b
  })
  const { spot: met } = await person(cleo, 'Ana')
  assert.equal(await cleo.evaluate((id) => window.office.plan.spots.find((s) => s.id === id).size, met), 2, 'they did not meet at a 1:1')
  await Promise.all([live(ana, 'Ben'), live(ben, 'Ana')])
  assert.ok((await ana.evaluate(() => window.office.call.room.name)).endsWith('/' + met))

  // Others see a pin on a meeting, and can join it there.
  await cleo.locator('.pin', { hasText: '1:1 2/2' }).waitFor()
  assert.equal(await ana.locator('.pin').count(), 0, 'Ana sees a pin on the meeting she is in')
  await Promise.all([goTo(ana, 'common-1/spot-1'), goTo(ben, 'common-1/spot-1')])
  const pin = cleo.locator('.pin', { hasText: '2/8' })
  await pin.waitFor()
  assert.equal(await cleo.locator('.pin').count(), 1, 'the pin of the first meeting stayed')
  await Promise.all([arrived(cleo, 'Ana'), arrived(cleo, 'Ben')])
  await cleo.getByRole('button', { name: 'Whole map' }).click()
  await steady(cleo)
  await cleo.screenshot({ path: 'test/pins.png' })
  await cleo.screenshot({ path: 'test/whole-map.png' })
  await pin.click()
  await at(ana, 'Cleo', 'common-1/spot-1')
  await until(cleo, 'Cleo is in the call', () => window.office.call.room?.remoteParticipants.size === 2)
  await arrived(cleo, 'Cleo')
  await showMap(cleo)
  await steady(cleo)
  await cleo.screenshot({ path: 'test/common-area.png' })

  // Cleo follows Ben until a key is pressed.
  await Promise.all([ana, ben, cleo].map((page) => page.getByRole('button', { name: 'Leave the meeting' }).click()))
  await at(cleo, 'Cleo', '')
  await at(cleo, 'Ben', '')
  await choose(cleo, 'Ben', 'Follow')
  const stop = cleo.getByRole('button', { name: 'Stop following Ben' })
  await stop.waitFor()
  const between = (page) => page.evaluate(() => {
    const [a, b] = ['Cleo', 'Ben'].map((name) => window.office.scene.robots.get(window.office.state.value.people.find((p) => p.name === name).id).root.position)
    return a.distanceTo(b)
  })
  await goTo(ben, 'hall/spot-3')
  await at(cleo, 'Ben', 'hall/spot-3')
  await Promise.all([ben, cleo].map((page) => arrived(page, 'Ben')))
  await Promise.all([ben, cleo].map((page) => until(page, 'Cleo is with Ben', () => {
    const [a, b] = ['Cleo', 'Ben'].map((name) => window.office.scene.robots.get(window.office.state.value.people.find((p) => p.name === name).id).root.position)
    return a.distanceTo(b) < 3
  })))
  assert.equal((await person(ben, 'Cleo')).spot, '', 'following somebody joined their meeting')
  await ben.evaluate(() => window.office.go('hall/spot-1'))
  await at(cleo, 'Ben', 'hall/spot-1')
  await cleo.keyboard.press('ArrowDown', { delay: 60 })
  await stop.waitFor({ state: 'detached' })
  await Promise.all([ben, cleo].map((page) => arrived(page, 'Ben')))
  for (const page of [ben, cleo]) assert.ok(await between(page) > 6, 'Cleo still follows')
})
