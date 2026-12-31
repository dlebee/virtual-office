// Walking with the keys, and choosing a microphone.
import assert from 'node:assert/strict'
import { arrived, at, clickAt, enter, finish, goTo, launch, open, person, showMap, signIn, silent, startOffice, steady, until } from './setup.mjs'

await finish(async () => {
  const site = await startOffice(8110)
  const browser = await launch()
  const [me, ben] = await Promise.all([open(browser, site), open(browser, site)])
  await Promise.all([signIn(me), signIn(ben)])
  await Promise.all([enter(me, 'Me'), enter(ben, 'Ben')])
  await until(ben, 'both are in', () => window.office.state.value.people.length === 2)
  const plan = await me.evaluate(() => window.office.plan)

  const where = (page, name) => page.evaluate((name) => {
    const { state, plan, scene } = window.office
    const p = state.value.people.find((o) => o.name === name)
    const a = plan.areas.find((o) => o.id === p.area)
    const { x, z } = p.at ? { x: a.anchor.x + p.at.x, z: a.anchor.z + p.at.z } : scene.robots.get(p.id).root.position
    return { x, z, area: p.area, spot: p.spot }
  }, name)
  // Holds a key until we are there, or no longer get closer. The page itself lets go of it, in the picture where we
  // get there, so a busy computer does not walk us too far.
  async function walk(page, name, axis, goal) {
    const now = await where(page, name)
    if (Math.abs(goal - now[axis]) < 0.4) return now
    const key = axis === 'x' ? (goal > now.x ? 'KeyD' : 'KeyA') : goal > now.z ? 'KeyS' : 'ArrowUp'
    await page.evaluate(([axis, goal, key]) => {
      const { scene, me } = window.office
      const at = () => scene.robots.get(me.value).root.position[axis]
      const side = Math.sign(goal - at())
      let [best, idle] = [Infinity, 0]
      window.walking = true
      scene.driveStep = function (delta) {
        Object.getPrototypeOf(this).driveStep.call(this, delta)
        if (!this.held.has(key)) return
        const left = (goal - at()) * side
        idle++
        if (left < best - 0.02) [best, idle] = [left, 0]
        if (left > 0.4 && idle < 15) return
        window.dispatchEvent(new KeyboardEvent('keyup', { code: key }))
        delete this.driveStep
        window.walking = false
      }
    }, [axis, goal, key])
    await page.keyboard.down(key)
    await until(page, `${name} walks`, () => !window.walking)
    await page.keyboard.up(key)
    await until(page, 'the last steps are told', () => window.office.scene.settled)
    return where(page, name)
  }
  const across = (x) => walk(me, 'Me', 'x', x)
  const along = (z) => walk(me, 'Me', 'z', z)

  // A desk is in the way, and every office is open.
  const desk = plan.desks.find((d) => d.id === 'engineering/desk-1')
  const office = plan.areas.find((a) => a.id === 'engineering')
  await goTo(me, desk.id)
  await until(me, 'the desk is mine', (id) => window.office.state.value.people.find((p) => p.name === 'Me').desk === id, desk.id)
  await arrived(me, 'Me')
  const sat = await where(me, 'Me')
  const stopped = await along(desk.z + 3)
  assert.ok(stopped.z < desk.z - 0.8 && stopped.z >= sat.z - 0.1, `walked through the desk: ${JSON.stringify({ sat, stopped, desk })}`)
  assert.equal(stopped.area, 'engineering')
  const outside = await along(office.z - office.d / 2 - 1.5)
  assert.equal(outside.area, 'hall', `did not get out of the office: ${JSON.stringify(outside)}`)
  await until(ben, 'Ben sees me outside', () => window.office.state.value.people.find((p) => p.name === 'Me').area === 'hall')
  const inside = await along(sat.z)
  assert.equal(inside.area, 'engineering', `did not get back into the office: ${JSON.stringify(inside)}`)
  await until(ben, 'Ben sees me inside', () => window.office.state.value.people.find((p) => p.name === 'Me').area === 'engineering')
  await silent(me, 'Me in an office')

  // The wheel walks there, around the desks, and the others see it. A left click on the floor does not.
  await steady(me)
  const goal = { x: office.x, z: office.label.z + 0.7 } // in front of the office, where its name is
  await clickAt(me, goal.x, 0, goal.z, 'right')
  const walkHere = me.getByRole('menuitem', { name: 'Walk here' })
  await walkHere.waitFor()
  assert.equal(await me.evaluate(() => window.office.scene.heading), false)
  await me.keyboard.press('Escape')
  await walkHere.waitFor({ state: 'hidden' })
  await clickAt(me, goal.x, 0, goal.z, 'right')
  await walkHere.click()
  await until(me, 'I go where it was clicked', () => window.office.scene.heading)
  await until(me, 'I get to where I clicked', () => !window.office.scene.heading && window.office.scene.settled)
  const got = await where(me, 'Me')
  assert.ok(Math.hypot(got.x - goal.x, got.z - goal.z) < 1, `not where I clicked: ${JSON.stringify({ got, goal })}`)
  await until(ben, 'Ben sees me there', ([x, z]) => {
    const p = window.office.state.value.people.find((o) => o.name === 'Me')
    const at = window.office.scene.robots.get(p.id).root.position
    return Math.hypot(at.x - x, at.z - z) < 0.5
  }, [got.x, got.z])
  await steady(me)
  await clickAt(me, desk.x, 0, desk.z - 3, 'right') // and the keys take over at once
  await me.getByRole('menuitem', { name: 'Run here' }).click()
  await me.keyboard.press('KeyA')
  await until(me, 'the keys take over', () => !window.office.scene.heading && window.office.scene.settled)

  // Crossing a meeting spot joins nobody; stopping on one does. These two are in a line, on both sides of a way.
  const [first, second, last] = plan.spots.filter((s) => s.id.startsWith('hall/'))
  assert.equal(first.z, last.z, 'the meeting places are not in a line')
  await goTo(me, first.id)
  await at(me, 'Me', first.id)
  await arrived(me, 'Me')
  await until(me, 'the microphone is on at a meeting spot', () => window.office.call.room?.localParticipant.isMicrophoneEnabled)
  await showMap(me)
  const half = first.rug.w / 2
  await along(first.z + half + 0.9) // out at the front: there is a wall behind it and at its sides
  await across(first.x + half + 1)
  await at(ben, 'Me', '')
  const beside = await along(first.z + half - 0.6) // it stops up to 0.4 earlier: before the seats and the walls, and still inside
  const before = ben.received.length
  const past = await across(first.x - half - 0.9) // through the front of it
  assert.ok(past.x < first.x - half, `did not get past the table: ${JSON.stringify({ beside, past, first })}`)
  const ended = await across(last.x)
  assert.ok(Math.abs(ended.x - last.x) < last.rug.w / 2 && Math.abs(ended.z - last.z) < last.rug.d / 2, `did not get to the spot: ${JSON.stringify({ ended, last })}`)
  await at(me, 'Me', last.id)
  await at(ben, 'Me', last.id)
  const steps = ben.received.slice(before).map((m) => JSON.parse(m)).filter((m) => m.type === 'state').map((m) => m.people.find((p) => p.name === 'Me').spot)
  assert.ok(!steps.includes(first.id), 'walking across a meeting spot joined it')
  assert.deepEqual((await person(ben, 'Me')).at, (await person(me, 'Me')).at, 'Ben sees me somewhere else')
  assert.equal(await me.getByRole('button', { name: 'Show the meeting' }).count(), 1, 'map choice was lost on joining another meeting')
  assert.equal(await me.evaluate(() => localStorage.getItem('office.meetingView')), 'map')
  await until(me, 'the microphone is on again', () => window.office.call.room?.localParticipant.isMicrophoneEnabled)
  await me.screenshot({ path: 'test/walking.png' })

  // Nobody walks through somebody else.
  await goTo(ben, first.id)
  await at(ben, 'Ben', first.id)
  await arrived(ben, 'Ben')
  await showMap(ben)
  await walk(ben, 'Ben', 'z', 0) // the way to the fountain
  await at(me, 'Ben', '')
  await silent(ben, 'Ben on the way')
  await arrived(me, 'Ben')
  const other = await where(ben, 'Ben')
  await goTo(me, first.id)
  await arrived(me, 'Me')
  await showMap(me)
  await along(first.z + half + 0.9)
  await across(other.x)
  const blocked = await along(other.z + 3)
  assert.ok(blocked.z < other.z - 0.5 && blocked.z > other.z - 1.6, `walked through Ben: ${JSON.stringify({ other, blocked })}`)
  await silent(me, 'Me on the way')

  // A couch is a meeting spot too: people sit on it, and get up again.
  const couch = plan.spots.find((s) => s.id === 'engineering/spot-1')
  await goTo(me, couch.id)
  await arrived(me, 'Me')
  const onCouch = await me.evaluate(() => { const { scene, me } = window.office; const { x, z } = scene.robots.get(me.value).root.position; return { x, z } })
  assert.ok(couch.seats.some((s) => Math.hypot(s.x - onCouch.x, s.z - onCouch.z) < 0.1), `not on a cushion: ${JSON.stringify(onCouch)}`)
  await showMap(me)
  const row = couch.seats.find((s) => Math.hypot(s.x - onCouch.x, s.z - onCouch.z) < 0.1)
  await across(row.x + Math.sin(row.facing) * 1.3) // out of the armchair, along the tables, and out at the front
  await along(couch.rug.z + couch.rug.d / 2 - 0.9)
  await across(couch.rug.x - couch.rug.w / 2 - 1)
  await at(ben, 'Me', '')
  assert.equal((await where(me, 'Me')).area, 'engineering')
  await silent(me, 'Me beside the couch')

  // Another microphone, at once and in the next call.
  await goTo(me, second.id)
  const uses = (id) => until(me, `the microphone is ${id}`, (id) => window.office.call.room?.localParticipant.getTrackPublication('microphone')?.track?.mediaStreamTrack.getSettings().deviceId === id, id)
  const used = () => me.evaluate(() => window.office.call.room?.localParticipant.getTrackPublication('microphone')?.track?.mediaStreamTrack.getSettings().deviceId)
  await until(me, 'the microphone is on', () => window.office.call.room?.localParticipant.isMicrophoneEnabled)
  await me.getByRole('button', { name: 'Choose microphone' }).click()
  await until(me, 'devices are listed', () => document.querySelectorAll('[role=radio]').length > 1)
  const choice = me.getByRole('radio').last()
  const wanted = await choice.getAttribute('data-device')
  assert.notEqual(await used(), wanted)
  await me.screenshot({ path: 'test/devices.png' })
  await choice.click()
  await uses(wanted)
  await me.getByRole('button', { name: 'Sound' }).click()
  await me.getByRole('dialog', { name: 'Sound' }).getByRole('radio').first().click()

  await me.getByRole('button', { name: 'Mute', exact: true }).click()
  await until(me, 'muted', () => window.office.call.room.localParticipant.isMicrophoneEnabled === false)
  await me.getByRole('button', { name: 'Unmute' }).click()
  await until(me, 'unmuted', () => window.office.call.room.localParticipant.isMicrophoneEnabled)

  await goTo(me, first.id)
  await until(me, 'the next call starts', (id) => window.office.call.room?.name.endsWith('/' + id) && window.office.call.room.localParticipant.isMicrophoneEnabled, first.id)
  await uses(wanted)
  me.leaving = true
  await me.getByRole('button', { name: 'Leave the office' }).click()
  await me.getByRole('button', { name: 'Continue' }).or(me.getByRole('button', { name: 'Walk in' })).waitFor()
})
