// Running, jumping, and sitting or standing at a desk, as the person themselves and somebody else see it.
import assert from 'node:assert/strict'
import { arrived, enter, finish, goTo, launch, open, person, signIn, startOffice, stopOffice, tell, until, write } from './setup.mjs'

await finish(async () => {
  const site = await startOffice(8150)
  const browser = await launch()
  const [me, ben] = await Promise.all([open(browser, site), open(browser, site)])
  await Promise.all([signIn(me), signIn(ben)])
  await enter(me, 'Me')
  await enter(ben, 'Ben')
  await Promise.all([me, ben].map((page) => until(page, 'both are in', () => window.office.state.value.people.length === 2)))

  /** The robot of Me plays this animation, as this page sees it. */
  const moves = (page, move) => until(page, `Me does ${move}`, (move) => {
    const robot = window.office.scene.robots.get(window.office.state.value.people.find((p) => p.name === 'Me').id)
    return robot?.move === move && robot.moves[move]?.getClip().name === move && robot.moves[move].isRunning()
  }, move)
  const place = (page) => page.evaluate(() => {
    const { x, z } = window.office.scene.robots.get(window.office.state.value.people.find((p) => p.name === 'Me').id).root.position
    return { x, z }
  })
  const near = (a, b, why) => assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.3, `${why}: ${JSON.stringify([a, b])}`)
  await Promise.all([moves(me, 'Idle'), moves(ben, 'Idle')])

  // Walking, and faster with Shift. The speed is measured per picture, so a busy computer does not matter.
  await me.evaluate(() => {
    const { scene, me } = window.office
    const step = scene.driveStep
    window.speeds = []
    scene.driveStep = function (delta) {
      const { position } = this.robots.get(me.value).root
      const from = position.clone()
      step.call(this, delta)
      const far = position.distanceTo(from)
      if (far > 0 && delta > 0) window.speeds.push(far / delta)
    }
  })
  async function speedOf(move, key = 'KeyA') {
    await me.evaluate(() => { window.speeds = [] })
    await me.keyboard.down(key)
    await Promise.all([moves(me, move), moves(ben, move)])
    await until(me, 'some steps', () => window.speeds.length >= 5)
    const speed = await me.evaluate(() => window.speeds.sort((a, b) => a - b)[Math.floor(window.speeds.length / 2)])
    await me.keyboard.up(key)
    await Promise.all([moves(me, 'Idle'), moves(ben, 'Idle')])
    return speed
  }
  await goTo(ben, 'product/desk-1') // out of the way
  const start = await place(me)
  const walking = await speedOf('Walk')
  assert.ok((await place(me)).x < start.x - 1, 'Me did not get anywhere')
  await me.keyboard.down('Shift')
  const running = await speedOf('Run', 'KeyD') // back, as the map ends somewhere
  await me.keyboard.up('Shift')
  assert.ok(running > walking * 1.3, `running is not faster: ${running} and ${walking}`)
  await arrived(ben, 'Me')
  near(await place(ben), await place(me), 'Ben sees Me somewhere else')
  await speedOf('Walk') // without Shift again

  // Jumping.
  const before = await place(me)
  const jumps = Promise.all([moves(me, 'Jump'), moves(ben, 'Jump')]) // it is short: we look before it begins
  await me.keyboard.press('Space')
  await jumps
  await Promise.all([moves(me, 'Idle'), moves(ben, 'Idle')])
  near(await place(me), before, 'the jump went somewhere')

  // Bunny hopping: a jump right at the landing makes them faster, and it wears off.
  await me.evaluate(() => {
    const { scene, me, plan: { court } } = window.office
    scene.robots.get(me.value).root.position.set(court.w - 2, 0, court.d - 2) // the way around the courtyard is long and free
    window.speeds = []
    window.boosts = []
    window.hopping = setInterval(() => {
      const robot = scene.robots.get(me.value)
      const left = robot.actsUntil - performance.now()
      if (robot.acting !== 'Jump' || left < 100) scene.jump()
      window.boosts.push(scene.boost)
    }, 20)
  })
  const heardJumps = ben.received.length
  await me.keyboard.down('KeyA')
  await until(me, 'three hops', () => Math.max(...window.boosts) > 1.5)
  await me.keyboard.up('KeyA')
  await me.evaluate(() => clearInterval(window.hopping))
  assert.ok(await me.evaluate(() => Math.max(...window.speeds)) > walking * 1.3, 'hopping is not faster')
  assert.ok(ben.received.slice(heardJumps).filter((m) => m.includes('"jump"')).length >= 3, 'Ben did not see every hop')
  await until(me, 'it wears off', () => window.office.scene.boost < 1.01)
  await Promise.all([moves(me, 'Idle'), moves(ben, 'Idle')])

  // Over a row of desks: a wall for who walks, but not for who jumps. Who stops on a desk stands on it.
  const row = await me.evaluate(() => {
    const { scene, me, plan, state } = window.office
    const free = (x, z) => ![...scene.robots.values()].some((r) => Math.hypot(r.root.position.x - x, r.root.position.z - z) < 4)
    const desk = plan.desks.find((d) => !state.value.desks[d.id] && free(d.x, d.z))
    window.toDesk = (away) => { scene.robots.get(me.value).root.position.set(desk.x, 0, desk.z + away) }
    window.toDesk(1.1)
    return { x: desk.x, z: desk.z }
  })
  await me.keyboard.press('KeyW', { delay: 300 })
  assert.ok((await place(me)).z > row.z + 0.7, 'Me walked through a desk')
  await me.evaluate(() => window.toDesk(1.1))
  await me.keyboard.press('Space')
  await me.keyboard.down('KeyW')
  await until(me, 'Me is over the desk', (z) => window.office.scene.robots.get(window.office.me.value).root.position.z < z - 0.9, row.z)
  await me.keyboard.up('KeyW')
  await me.evaluate(() => window.toDesk(1.1))
  await until(me, 'Me landed', () => { const r = window.office.scene.robots.get(window.office.me.value); return performance.now() > r.actsUntil })
  await me.keyboard.press('Space')
  await me.evaluate(() => window.toDesk(0))
  for (const page of [me]) await until(page, 'Me stands on the desk', () => {
    const r = window.office.scene.robots.get(window.office.me.value)
    return performance.now() > r.actsUntil && r.root.children[0].position.y > 0.6
  })
  await me.screenshot({ path: 'test/on-a-desk.png' })
  await me.evaluate(() => window.toDesk(1.1))
  await until(me, 'Me is down again', () => window.office.scene.robots.get(window.office.me.value).root.children[0].position.y < 0.01)

  // At a desk people sit, until they want to stand.
  const desk = 'engineering/desk-1'
  await goTo(me, desk)
  await until(ben, 'the desk is taken', (desk) => window.office.state.value.desks[desk]?.name === 'Me', desk)
  await Promise.all([arrived(me, 'Me'), arrived(ben, 'Me')])
  await Promise.all([moves(me, 'SitWork'), moves(ben, 'SitWork')])
  const seat = await place(ben)
  const stands = (standing) => Promise.all([me, ben].map((page) => until(page, standing ? 'Me stands' : 'Me sits', ([desk, standing]) => !!window.office.state.value.desks[desk].standing === standing, [desk, standing])))

  // Keys that are typed do nothing else.
  await me.getByRole('button', { name: 'Chat', exact: true }).click()
  const heard = ben.received.length
  await me.locator('.chat textarea').pressSequentially('we are free')
  assert.equal(await me.locator('.chat textarea').inputValue(), 'we are free')
  await write(me, 'we are free')
  await tell(me, { type: 'react', reaction: 'wave' }) // the last thing Ben hears
  await ben.waitForFunction(() => document.querySelector('.card .reaction'))
  const told = ben.received.slice(heard).map((m) => JSON.parse(m))
  assert.deepEqual(told.filter((m) => m.type === 'react').map((m) => m.reaction), ['wave'], 'typing a space jumped')
  assert.ok(!told.some((m) => m.type === 'walk' || m.type === 'state'), 'typing moved Me')
  assert.equal(await me.locator('.wheel').count(), 0, 'typing opened a wheel')
  await me.getByRole('button', { name: 'Close chat' }).click()

  // The top of the desk glides, for everybody. This notes how high it is in every picture.
  const [DOWN, UP] = [0.68, 0.95]
  const watch = (page) => page.evaluate((desk) => {
    const { desks } = window.office.scene
    window.heights = [desks.topOf(desk)]
    delete desks.frame
    const { frame } = desks
    desks.frame = function (delta) { frame.call(this, delta); window.heights.push(this.topOf(desk)) }
  }, desk)
  async function glides(from, to) {
    for (const page of [me, ben]) {
      await until(page, `the desk is at ${to}`, (to) => Math.abs(window.heights.at(-1) - to) < 0.001, to)
      const heights = await page.evaluate(() => window.heights)
      assert.ok(Math.abs(heights[0] - from) < 0.001, `it began at ${heights[0]} and not ${from}`)
      assert.ok(heights.some((h) => Math.abs(h - (DOWN + UP) / 2) < 0.1), `nothing in between: ${heights}`)
      assert.ok(heights.every((h, i) => !i || (h - heights[i - 1]) * Math.sign(to - from) >= 0), 'it went back and forth')
    }
    // Whoever works at it is on the platform, or on their chair.
    for (const page of [me, ben]) await until(page, 'Me is as high as the desk wants', (high) => {
      const robot = window.office.scene.robots.get(window.office.state.value.people.find((p) => p.name === 'Me').id)
      return Math.abs(robot.root.children[0].position.y - high) < 0.001 && robot.moves[robot.move].getEffectiveWeight() > 0.99
    }, to === UP ? 0.2 : 0)
  }
  await Promise.all([watch(me), watch(ben)])
  await me.keyboard.press('e')
  await stands(true)
  await Promise.all([moves(me, 'Work'), moves(ben, 'Work')])
  await glides(DOWN, UP)
  near(await place(ben), seat, 'standing up moved Me')
  await Promise.all([watch(me), watch(ben)])
  await me.getByRole('button', { name: 'Sit down (E)' }).click()
  await stands(false)
  await Promise.all([moves(me, 'SitWork'), moves(ben, 'SitWork')])
  await glides(UP, DOWN)
  await me.getByRole('button', { name: 'Stand up (E)' }).click()
  await stands(true)

  // It is about the desk: nothing to choose elsewhere, and still so when they come back.
  await me.keyboard.press('ArrowUp', { delay: 300 })
  await me.getByRole('button', { name: 'Sit down (E)' }).waitFor({ state: 'detached' })
  await until(ben, 'Me stepped away', () => window.office.state.value.people.find((p) => p.name === 'Me').at !== null)
  await me.evaluate(() => {
    const { scene, state, me, plan } = window.office
    const desk = plan.desks.find((d) => d.id === state.value.people.find((p) => p.id === me.value).desk)
    scene.headFor({ x: desk.x, z: desk.z - 1.5 }, false)
  })
  await until(ben, 'Me is back', () => window.office.state.value.people.find((p) => p.name === 'Me').at === null)
  await Promise.all([moves(me, 'Work'), moves(ben, 'Work')])
  await arrived(ben, 'Me')
  near(await place(ben), seat, 'Me did not get back to the desk')

  // Looking from another side, with the keys, the buttons and the mouse. It stays that way when we go somewhere.
  const looksFrom = (turn, tilt) => until(me, `the view is at ${[turn, tilt]}`, ([turn, tilt]) => {
    const { controls, goal, turning } = window.office.scene
    return !goal && !turning && Math.abs(controls.getAzimuthalAngle() - turn) < 0.03 && Math.abs(controls.getPolarAngle() - tilt) < 0.03
  }, [turn, tilt])
  const eighth = Math.PI / 4
  await me.getByRole('button', { name: 'Whole map' }).click()
  await looksFrom(0, 0.72)
  await me.keyboard.press('KeyX')
  await looksFrom(eighth, 0.72)
  await me.screenshot({ path: 'test/view-turned.png' })
  await me.getByRole('button', { name: 'Turn the view right (X)' }).click()
  await looksFrom(2 * eighth, 0.72)
  await me.keyboard.press('KeyV')
  await looksFrom(2 * eighth, 1.1)
  await me.getByRole('button', { name: 'Whole map' }).click()
  await looksFrom(2 * eighth, 1.1)
  const from = await place(me)
  await me.keyboard.press('KeyW', { delay: 400 }) // ahead is where we look
  const ahead = await place(me)
  assert.ok(from.x - ahead.x > 0.5 && Math.abs(from.z - ahead.z) < 0.3, `ahead went elsewhere: ${JSON.stringify([from, ahead])}`)
  await me.getByRole('button', { name: 'Back to my desk' }).click()
  await looksFrom(2 * eighth, 1.1)
  await arrived(ben, 'Me')
  await me.mouse.move(700, 500)
  await me.keyboard.down('Shift'); await me.mouse.down(); await me.mouse.move(820, 440, { steps: 5 }); await me.mouse.up(); await me.keyboard.up('Shift')
  const dragged = await me.evaluate(() => [window.office.scene.controls.getAzimuthalAngle(), window.office.scene.controls.getPolarAngle()])
  assert.ok(Math.abs(dragged[0] - 2 * eighth) > 0.2, 'dragging with Shift did not turn the view')
  await me.getByRole('button', { name: 'Whole map' }).click()
  await looksFrom(...dragged)
  for (let i = 0; i < 3; i++) await me.keyboard.press('KeyX')
  await until(me, 'the view is from behind', () => !window.office.scene.goal && !window.office.scene.turning && Math.abs(window.office.scene.controls.getAzimuthalAngle()) > 3)
  await me.keyboard.press('KeyV')
  await until(me, 'the view is from above', () => !window.office.scene.turning && window.office.scene.controls.getPolarAngle() < 0.35)
  await me.screenshot({ path: 'test/view-behind.png' })

  // Whoever comes in later sees it up at once.
  const eve = await open(browser, site)
  await signIn(eve)
  await enter(eve, 'Eve')
  const high = await eve.evaluate((desk) => window.office.scene.desks.topOf(desk), desk)
  assert.ok(Math.abs(high - UP) < 0.001, `Eve sees the desk at ${high}`)
  eve.leaving = true
  await eve.close()
  await Promise.all([me, ben].map((page) => until(page, 'Eve left', () => window.office.state.value.people.length === 2)))

  // The server restarts.
  for (const page of [me, ben]) page.leaving = true
  await stopOffice()
  const old = [me, ben].map((page) => page.received.length)
  await startOffice(8150)
  for (const [i, page] of [me, ben].entries()) {
    await until(page, 'the connection is back', () => window.officeLink.readyState === 1, null, 30000)
    while (!page.received.slice(old[i]).some((m) => JSON.parse(m).people?.length === 2)) await page.waitForTimeout(50)
  }
  assert.equal((await person(ben, 'Me')).desk, desk)
  await stands(true)
  await Promise.all([moves(me, 'Work'), moves(ben, 'Work')])
  near(await place(ben), seat, 'Me is elsewhere after the restart')
})
