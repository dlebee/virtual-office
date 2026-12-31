// Ghost meetings: a call that only the people in it know about, while they stay where they are.
import assert from 'node:assert/strict'
import { arrived, choose, circle, enter, finish, goTo, launch, live, open, person, reads, showMap, signIn, silent, startOffice, steady, tell, until, write } from './setup.mjs'

await finish(async () => {
  const site = await startOffice(8130)
  const browser = await launch()
  const [ana, ben, cleo, dan] = await Promise.all([1, 2, 3, 4].map(() => open(browser, site)))
  await Promise.all([ana, ben, cleo, dan].map((page) => signIn(page)))
  await Promise.all([enter(ana, 'Ana', 'product'), enter(ben, 'Ben', 'engineering'), enter(cleo, 'Cleo'), enter(dan, 'Dan')])
  await Promise.all([ana, ben, cleo, dan].map((page) => until(page, 'everyone is in', () => window.office.state.value.people.length === 4)))
  await Promise.all([arrived(cleo, 'Ana'), arrived(cleo, 'Ben')])

  const asked = (page, text) => page.locator('.invitation', { hasText: text })
  const people = (page) => page.evaluate(() => JSON.stringify(window.office.state.value.people))
  const members = (page) => page.evaluate(() => window.office.state.value.ghost?.members.length ?? 0)
  // Nothing the server told them gives it away, and nothing on their screen.
  async function knowsNothing(page, who) {
    for (const message of page.received) {
      const m = JSON.parse(message)
      if (m.type === 'state') { assert.equal(m.ghost, null, `${who} gets the ghost meeting`); delete m.ghost }
      assert.ok(!/ghost/i.test(JSON.stringify(m)), `${who} was told: ${message.slice(0, 300)}`)
    }
    assert.equal(await page.locator('.pin').count(), 0, `${who} sees a pin`)
    assert.equal(await page.locator('.invitation').count(), 0, `${who} is asked something`)
    assert.ok(!/ghost|👻/i.test(await page.locator('#app').innerText()), `${who} can read about it`)
    await silent(page, who)
  }
  /** The server has answered everything this person sent before. */
  async function refused(page, request, why) {
    const before = page.received.length
    await tell(page, request)
    await until(page, `the server refuses ${request.type}`, (why) => document.querySelector('.notice')?.textContent.includes(why), why)
    assert.ok(page.received.slice(before).some((m) => JSON.parse(m).type === 'error'))
  }

  const apart = await ana.evaluate(() => {
    const at = (name) => window.office.scene.robots.get(window.office.state.value.people.find((p) => p.name === name).id).root.position
    return at('Ana').distanceTo(at('Ben'))
  })
  assert.ok(apart > 10, `Ana and Ben are only ${apart} apart`)
  const everybody = await people(cleo)

  // Ana asks Ben, who accepts.
  await choose(ana, 'Ben', 'Ghost meeting')
  await asked(ben, 'Ana asks for a ghost meeting').waitFor()
  await ben.screenshot({ path: 'test/ghost-asked.png' })
  assert.equal(await members(ana), 0, 'it began before Ben accepted')
  await asked(ben, 'Ana').getByRole('button', { name: 'Join' }).click()
  await Promise.all([live(ana, 'Ben'), live(ben, 'Ana')])
  assert.deepEqual([await members(ana), await members(ben)], [2, 2])
  assert.equal(await ana.locator('.grid video').count(), 2)
  await ana.screenshot({ path: 'test/ghost-grid.png' })
  await showMap(ana)
  await until(ana, 'they see each other over the map', () => document.querySelectorAll('.grid.small video').length === 2)
  await steady(ana)
  await ana.screenshot({ path: 'test/ghost-map.png' })
  assert.equal(await people(cleo), everybody, 'Cleo sees that something changed')
  assert.equal(await people(ana), everybody, 'they did not stay where they were')

  // Their chat.
  await ana.getByRole('button', { name: 'Chat', exact: true }).click()
  await write(ana, 'nobody knows')
  await ben.getByRole('button', { name: /^Chat, 1 new/ }).click()
  await reads(ben, 'nobody knows')
  await write(ben, 'not even Cleo')
  await reads(ana, 'not even Cleo')
  assert.ok(![...ana.sent, ...ben.sent].join().includes('nobody knows'), 'the server got the text of a message')
  await Promise.all([knowsNothing(cleo, 'Cleo'), knowsNothing(dan, 'Dan')])

  // Ana proposes Cleo. Ben has to agree before Cleo hears of it.
  await choose(ana, 'Cleo', 'Add to ghost')
  await asked(ben, 'Ana wants to add Cleo').waitFor()
  assert.equal(await asked(ana, 'Cleo').count(), 0, 'Ana is asked too')
  const id = async (name) => (await person(ana, name)).id
  await refused(ana, { type: 'ghost-agree', person: await id('Cleo') }, 'somebody else in the meeting has to agree')
  await knowsNothing(cleo, 'Cleo')
  await refused(cleo, { type: 'ghost-accept', person: await id('Ana') }, 'is over') // she cannot come in by herself
  assert.deepEqual([await members(ana), await members(cleo)], [2, 0])
  await asked(ben, 'Cleo').getByRole('button', { name: 'Yes' }).click()
  await asked(cleo, 'Ben asks for a ghost meeting').getByRole('button', { name: 'Join' }).click()
  await Promise.all([live(ana, 'Ben', 'Cleo'), live(ben, 'Ana', 'Cleo'), live(cleo, 'Ana', 'Ben')])
  assert.equal(await cleo.locator('.grid video').count(), 3)
  await cleo.screenshot({ path: 'test/ghost-three.png' })

  // With three it goes on when one leaves; with two it ends.
  await cleo.getByRole('button', { name: 'Leave the ghost meeting' }).click()
  await silent(cleo, 'Cleo after the ghost meeting')
  await until(cleo, 'the ghost chat is gone', () => !Object.keys(window.office.chats.value).some((c) => c.startsWith('ghost/')))
  await Promise.all([live(ana, 'Ben'), live(ben, 'Ana')])
  await ben.getByRole('button', { name: 'Leave the ghost meeting' }).click()
  for (const [page, who] of [[ana, 'Ana'], [ben, 'Ben']]) {
    await until(page, `it ended for ${who}`, () => window.office.state.value.ghost === null && !Object.keys(window.office.chats.value).some((c) => c.startsWith('ghost/')))
    await silent(page, who)
    await page.locator('.chat').waitFor({ state: 'detached' })
    await page.getByRole('button', { name: 'Leave the ghost meeting' }).waitFor({ state: 'detached' })
  }
  await goTo(ben, 'hall/spot-1')
  await refused(ben, { type: 'ghost-accept', person: await id('Ana') }, 'is over')
  await tell(ben, { type: 'away', away: false }) // so everybody hears where he is now
  await new Promise((r) => setTimeout(r, 300))
  assert.equal((await person(dan, 'Ben')).spot, 'hall/spot-1', 'answering too late took Ben out of a meeting')
  await ben.getByRole('button', { name: 'Back to my desk' }).click()
  await until(dan, 'Ben is back', () => window.office.state.value.people.find((p) => p.name === 'Ben').spot === '')
  assert.equal(await people(dan), everybody, 'somebody moved')
  await knowsNothing(dan, 'Dan')

  // The next one starts with an empty chat.
  await choose(ben, 'Ana', 'Ghost meeting')
  await asked(ana, 'Ben').getByRole('button', { name: 'Join' }).click()
  await until(ana, 'another ghost meeting', () => window.office.state.value.ghost?.members.length === 2)
  await ana.getByRole('button', { name: 'Chat', exact: true }).click()
  await ana.locator('.hint', { hasText: 'Only the people in this ghost meeting' }).waitFor()
  assert.equal(await ana.locator('.message').count(), 0, 'the chat outlived the ghost meeting')
  assert.ok(await circle(dan, 'Ana').isVisible())
  await knowsNothing(dan, 'Dan')
})
