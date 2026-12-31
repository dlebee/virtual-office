// A day in the office for Ana (Product), Ben (Engineering) and Cleo (no team), each with their own browser storage.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { arrived, at, choose, clickAt, clickPerson, enter, finish, folder, goTo, launch, live, open, person, reads, showMap, signIn, silent, startOffice, steady, stopOffice, until, wheel, write } from './setup.mjs'

const tab = (page, name) => page.getByRole('tab', { name })
const message = (page, name) => choose(page, name, 'Message')

await finish(async () => {
  const site = await startOffice(8100)
  const browser = await launch()
  const [ana, ben, cleo] = await Promise.all([open(browser, site), open(browser, site), open(browser, site)])

  // The password.
  ana.leaving = true
  await signIn(ana, 'not the password')
  await ana.locator('.problem', { hasText: /password/i }).waitFor()
  await ana.screenshot({ path: 'test/door.png' })
  ana.leaving = false
  await Promise.all([signIn(ana), signIn(ben), signIn(cleo)])
  await Promise.all([enter(ana, 'Ana', 'product', 'Engineering'), enter(ben, 'Ben'), enter(cleo, 'Cleo')])
  await until(ana, 'everyone is in', () => window.office.state.value.people.length === 3)

  // Ana is in two departments: she has the chats of both, and her desk is in the main one.
  assert.deepEqual((await person(ben, 'Ana')).also, ['engineering'])
  await until(ana, 'the chats of both departments', () => ['area/product', 'area/engineering'].every((c) => c in window.office.chats.value))
  assert.ok(!await ben.evaluate(() => 'area/engineering' in window.office.chats.value), 'Ben has the chat of a department he is not in')

  // Joining a team comes with a desk. Clicking another one in the 3D view takes that.
  const { desk: given } = await person(ana, 'Ana')
  assert.equal(given, 'product/desk-1')
  const desk = 'product/desk-3'
  await steady(ana)
  const { x, z } = await ana.evaluate((id) => window.office.plan.desks.find((d) => d.id === id), desk)
  await clickAt(ana, x, 0.6, z - 0.75)
  await until(ana, 'clicking a desk takes it', (desk) => window.office.state.value.people.find((p) => p.name === 'Ana').desk === desk, desk)
  assert.equal(await ana.evaluate((id) => id in window.office.state.value.desks, given), false, 'the old desk is still taken')
  await arrived(ana, 'Ana')
  await silent(ana, 'Ana at a desk')
  await ana.screenshot({ path: 'test/desk.png' })

  // A 1:1 in the hallway: live, private, and full with two.
  await Promise.all([goTo(ana, 'hall/spot-1'), goTo(ben, 'hall/spot-1')])
  await Promise.all([live(ana, 'Ben'), live(ben, 'Ana')])
  await cleo.getByRole('button', { name: 'Meetings' }).click()
  await cleo.screenshot({ path: 'test/places.png' })
  assert.ok(await cleo.locator('[data-place="hall/spot-1"]').getByRole('button', { name: 'Full' }).isDisabled(), 'a third person can join a 1:1')
  await cleo.locator('[data-place="hall/spot-2"]').getByRole('button', { name: 'Join' }).waitFor()
  await cleo.getByRole('button', { name: 'Meetings' }).click()
  await silent(cleo, 'Cleo')
  assert.equal((await person(cleo, 'Ana')).desk, desk, 'the desk was lost during the meeting')
  await ana.screenshot({ path: 'test/one-to-one.png' })

  // The chat of the meeting ends with the meeting.
  await ana.getByRole('button', { name: 'Chat', exact: true }).click()
  await write(ana, 'between us two')
  await ben.getByRole('button', { name: /^Chat, 1 new/ }).click()
  await reads(ben, 'between us two')
  await ben.screenshot({ path: 'test/chat.png' })
  assert.ok(!ana.sent.join().includes('between us two'), 'the server got the text of a message')
  await ana.getByRole('button', { name: 'Back to my desk' }).click()
  await at(ben, 'Ana', '')
  await ana.locator('.chat').waitFor({ state: 'detached' })
  await silent(ana, 'Ana after the meeting')
  await ben.getByRole('button', { name: 'Leave the meeting' }).click()
  await at(ben, 'Ben', '')
  await goTo(ben, 'hall/spot-1')
  await at(ben, 'Ben', 'hall/spot-1')
  await ben.getByRole('button', { name: 'Chat', exact: true }).click()
  await ben.locator('.hint').waitFor()
  assert.equal(await ben.locator('.message').count(), 0, 'the chat outlived the meeting')

  // One person, and everyone.
  await message(cleo, 'Ana')
  assert.ok(await cleo.locator('.chat textarea').evaluate((t) => t === document.activeElement), 'cannot type right away')
  await write(cleo, 'hi Ana')
  await ana.getByRole('button', { name: /^Chat, 1 new/ }).click()
  await reads(ana, 'hi Ana')
  await write(ana, 'hi Cleo')
  await reads(cleo, 'hi Cleo')
  assert.ok(!Object.keys(await ben.evaluate(() => window.office.chats.value)).some((c) => c.startsWith('dm/')), 'Ben got a private chat')

  // Emoji, and a search through all chats.
  await cleo.getByRole('button', { name: 'Emoji' }).click()
  await cleo.locator('emoji-picker').getByRole('menuitem').first().click()
  await cleo.screenshot({ path: 'test/emoji.png' })
  await cleo.getByRole('button', { name: 'Send' }).click()
  await ana.locator('.message .large').waitFor()
  await cleo.getByRole('button', { name: 'GIF' }).click()
  await cleo.getByText('GIFs need a free key').waitFor()
  await cleo.getByRole('button', { name: 'GIF' }).click()
  await cleo.getByRole('button', { name: 'Search all chats' }).click()
  await cleo.getByRole('searchbox').fill('HI ANA')
  await cleo.locator('.result', { hasText: 'hi Ana' }).click()
  await reads(cleo, 'hi Ana')

  // Clicking somebody on the map offers what to do with them. So does their which was used until here.
  await cleo.getByRole('button', { name: 'Close chat' }).click()
  await arrived(cleo, 'Ana')
  await message(cleo, 'Ana')
  await cleo.getByRole('button', { name: 'Show Ana on the map' }).click()
  await cleo.getByRole('button', { name: 'Close chat' }).click()
  await steady(cleo)
  await clickPerson(cleo, 'Ana')
  await wheel(cleo, 'Ana').waitFor()
  await cleo.screenshot({ path: 'test/wheel.png' })
  await wheel(cleo, 'Ana').getByRole('menuitem', { name: 'Message' }).click()
  await cleo.getByLabel('Message to Ana').waitFor()

  await tab(ana, 'Everyone').click()
  await write(ana, 'lunch?')
  await tab(cleo, /Everyone/).click()
  await reads(cleo, 'lunch?')
  await tab(ana, 'Product').click()
  await write(ana, 'only product')
  await reads(ana, 'only product')
  for (const other of [ben, cleo]) assert.equal(await other.evaluate(() => 'area/product' in window.office.chats.value), false, 'another team reads the chat of Product')

  // Everybody can join a meeting in the office of another team.
  await goTo(ben, 'product/spot-1')
  await at(ana, 'Ben', 'product/spot-1')
  await ben.getByRole('button', { name: 'Leave the meeting' }).click()
  await at(ben, 'Ben', '')

  // A meeting added by hand, with an invitation. It stays when everyone leaves, until somebody removes it.
  await cleo.getByRole('button', { name: 'Meetings' }).click()
  await cleo.getByRole('button', { name: 'Add a meeting' }).click()
  await cleo.getByLabel('Name').fill('Planning')
  await cleo.getByLabel('For how many').selectOption('3')
  await cleo.screenshot({ path: 'test/add-meeting.png' })
  await cleo.getByRole('button', { name: 'Start it' }).click()
  await until(cleo, 'Cleo is at the new meeting', () => window.office.state.value.extra.length === 1 && window.office.state.value.people.find((p) => p.name === 'Cleo').spot !== '')
  for (const [guest, name] of [[ana, 'Ana'], [ben, 'Ben']]) {
    await message(cleo, name)
    await cleo.getByRole('button', { name: `Invite ${name} to this meeting` }).click()
    await guest.locator('.invitation', { hasText: 'Planning' }).getByRole('button', { name: 'Join' }).click()
  }
  await Promise.all([live(ana, 'Ben', 'Cleo'), live(ben, 'Ana', 'Cleo'), live(cleo, 'Ana', 'Ben')])
  assert.equal(await cleo.locator('.grid video').count(), 3, 'the grid does not show everyone')
  await cleo.screenshot({ path: 'test/three.png' })
  await showMap(cleo)
  await Promise.all(['Ana', 'Ben', 'Cleo'].map((name) => arrived(cleo, name)))
  await steady(cleo)
  await until(cleo, 'everybody shows on the map', () => document.querySelectorAll('.card video').length === 3)
  await cleo.screenshot({ path: 'test/three-map.png' })
  await cleo.getByRole('button', { name: 'Show the meeting' }).click()
  await cleo.getByRole('button', { name: 'Turn camera off' }).click()
  await until(ana, 'the camera of Cleo is off', () => [...window.office.call.room.remoteParticipants.values()].filter((p) => p.isCameraEnabled).length === 1)
  await ana.getByRole('button', { name: 'Back to my desk' }).click()
  for (const guest of [ben, cleo]) await guest.getByRole('button', { name: 'Leave the meeting' }).click()
  await until(ana, 'the added meeting waits', () => window.office.state.value.extra[0]?.until > Date.now() + 59 * 60_000)
  await ana.getByRole('button', { name: 'Meetings' }).click()
  await ana.getByRole('button', { name: 'Remove Planning' }).click()
  await until(ana, 'the added meeting is gone', () => window.office.state.value.extra.length === 0)

  // A shared office on demand.
  await cleo.getByRole('button', { name: 'Meetings' }).click()
  await cleo.getByRole('button', { name: 'Open a shared office' }).click()
  await until(ana, 'the shared office appears', () => window.office.state.value.shared.length === 1)
  await arrived(cleo, 'Cleo')
  await cleo.getByRole('button', { name: 'Whole map' }).click()
  await steady(cleo)
  await cleo.screenshot({ path: 'test/building.png' })

  // Avatars, and who is away.
  await ben.getByRole('button', { name: 'Change your avatar' }).click()
  const wanted = ben.locator('.avatars button').last()
  const name = await wanted.getAttribute('aria-label')
  await wanted.click()
  await ben.getByRole('button', { name: 'Color d4879c' }).click()
  await ben.screenshot({ path: 'test/avatars.png' })
  await ben.getByRole('button', { name: 'Done' }).click()
  await until(ana, 'Ben changed', (name) => window.office.state.value.people.find((p) => p.name === 'Ben').avatar === name, name)
  await until(ana, 'and the color', () => window.office.state.value.people.find((p) => p.name === 'Ben').color === 'd4879c')
  await ben.evaluate(() => { window.realNow = Date.now; Date.now = () => window.realNow() + 6 * 60_000 })
  await until(ana, 'Ben is away', () => window.office.state.value.people.find((p) => p.name === 'Ben').away)
  await ana.screenshot({ path: 'test/away.png' })
  await ben.mouse.move(300, 300)
  await until(ana, 'Ben is back', () => !window.office.state.value.people.find((p) => p.name === 'Ben').away)
  await ben.evaluate(() => { Date.now = window.realNow })

  // The server restarts: people come back by themselves, and the desk is still taken.
  for (const page of [ana, ben, cleo]) page.leaving = true
  await stopOffice()
  assert.ok(!/hi Ana|lunch/.test(readFileSync(join(folder, 'office-state.json'), 'utf8')), 'chat was written to the disk')
  await startOffice(8100)
  await until(ben, 'everyone is back', () => window.office.state.value?.people.length === 3, null, 30000)
  await until(ben, 'the desk is still Ana\'s', (desk) => window.office.state.value.desks[desk]?.name === 'Ana', desk)
  assert.equal((await person(ben, 'Ana')).desk, desk, 'Ana is not back at the desk')
  await until(cleo, 'the chats are back', () => window.office.chats.value['area/hall']?.some((m) => m.text === 'lunch?'))

  // This computer remembers the password and the name.
  await ana.reload()
  await ana.getByRole('button', { name: 'Walk in' }).click()
  await until(ana, 'Ana is back at the desk', (desk) => window.office.state.value?.people.find((p) => p.name === 'Ana')?.desk === desk, desk)
  await ana.getByRole('button', { name: 'Give up my desk' }).click()
  await until(ben, 'the desk is free', (desk) => !window.office.state.value.desks[desk], desk)
})
