// People who all go somewhere at once get to their seats, without getting stuck on each other.
import assert from 'node:assert/strict'
import { enter, finish, goTo, launch, live, open, signIn, startOffice, until } from './setup.mjs'

await finish(async () => {
  const site = await startOffice(8120)
  const browser = await launch()
  const names = ['Ana', 'Ben', 'Cleo', 'Dan']
  const pages = await Promise.all(names.map(() => open(browser, site)))
  await Promise.all(pages.map((page) => signIn(page)))
  await Promise.all(pages.map((page, i) => enter(page, names[i])))
  await until(pages[0], 'everyone is in', () => window.office.state.value.people.length === 4)
  const [watching] = pages
  for (const place of ['common-1/spot-1', 'common-2/spot-1', '']) {
    await Promise.all(pages.map((page) => (place ? goTo(page, place) : page.getByRole('button', { name: 'Leave the meeting' }).click())))
    await until(watching, `everybody is on the way to ${place || 'the hallway'}`, (place) => window.office.scene.figures.every((f) => f.place === (place || 'hall')), place)
    await until(watching, `everybody gets to ${place || 'the hallway'}`, () => {
      const { robots, figures } = window.office.scene
      return figures.every((f) => {
        const { root, path } = robots.get(f.id)
        return !path.length && Math.hypot(root.position.x - f.x, root.position.z - f.z) < 0.5
      })
    }, null, 20000)
    if (place) await Promise.all(pages.map((page, i) => live(page, ...names.filter((n) => n !== names[i]))))
    const closest = await watching.evaluate(() => {
      const spots = [...window.office.scene.robots.values()].map((r) => r.root.position)
      return Math.min(...spots.flatMap((a, i) => spots.slice(i + 1).map((b) => a.distanceTo(b))))
    })
    assert.ok(closest > 0.8, `two people stand in each other at ${place || 'the hallway'}: ${closest}`)
  }

  // With a hundred people the bar on top stays small, and the rest is in a list.
  await watching.evaluate(() => {
    const { state } = window.office
    const more = Array.from({ length: 96 }, (_, i) => ({ ...state.value.people[0], id: `more-${i}`, user: `more-${i}`, name: `Person ${i + 1}`, spot: '', desk: '', away: i % 5 === 0 }))
    state.value = { ...state.value, people: [...state.value.people, ...more] }
  })
  const bar = watching.getByRole('group', { name: 'People' })
  await bar.getByRole('button', { name: /^Everybody, \d+ more/ }).waitFor()
  const [all, box, mine] = [await bar.getByRole('button').count(), await bar.boundingBox(), await watching.getByRole('group', { name: 'You' }).boundingBox()]
  assert.ok(all <= 14 && box.height < 60, `the bar is too large: ${all} circles, ${box.height} high`)
  assert.ok(mine.x < 40 && mine.x + mine.width < box.x, 'I am not on the left of the others')
  await watching.screenshot({ path: 'test/hundred.png' })
  await bar.getByRole('button', { name: /^Everybody/ }).click()
  const list = watching.getByRole('dialog', { name: 'Everybody' })
  assert.equal(await list.locator('[data-person]').count(), 99)
  await list.getByLabel('Find somebody').fill('person 42')
  assert.equal(await list.locator('[data-person]').count(), 1)
  await watching.screenshot({ path: 'test/hundred-list.png' })
  await list.locator('[data-person]').click()
  await watching.getByRole('dialog', { name: 'Person 42' }).or(watching.locator('.wheel')).first().waitFor()
})
