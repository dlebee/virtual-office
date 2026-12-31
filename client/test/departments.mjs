// Somebody in several departments switches under their name. They have one desk at a time.
import assert from 'node:assert/strict'
import { enter, finish, launch, open, person, signIn, startOffice, steady, until } from './setup.mjs'

await finish(async () => {
  const site = await startOffice(8480)
  const browser = await launch()
  const [ana, ben] = [await open(browser, site), await open(await launch(), site)]
  await signIn(ana); await enter(ana, 'Ana', 'product')
  await signIn(ben); await enter(ben, 'Ben', 'engineering')
  const mine = ana.getByRole('group', { name: 'Your departments' })
  const names = () => mine.getByRole('button').allInnerTexts()
  assert.deepEqual(await names(), ['Product', '+'])

  await mine.getByRole('button', { name: 'Choose your departments' }).click()
  await ana.getByRole('checkbox', { name: 'Engineering' }).check()
  await ana.screenshot({ path: 'test/departments-choose.png' })
  await ana.getByRole('button', { name: 'Done' }).click()
  await until(ana, 'both are there', () => window.office.state.value.people.find((p) => p.name === 'Ana').also.join() === 'engineering')
  assert.deepEqual(await names(), ['Product', 'Engineering', '+'])
  await until(ana, 'the chat of Engineering', () => 'area/engineering' in window.office.chats.value)

  const old = (await person(ana, 'Ana')).desk
  await mine.getByRole('button', { name: 'Engineering' }).click()
  await until(ana, 'Ana sits in Engineering', () => { const p = window.office.state.value.people.find((p) => p.name === 'Ana'); return p.desk.startsWith('engineering/') && p.area === 'engineering' && !p.at })
  assert.equal(await mine.getByRole('button', { name: 'Engineering' }).getAttribute('aria-pressed'), 'true')
  assert.equal(await ben.evaluate((desk) => window.office.state.value.desks[desk], old), undefined)
  await steady(ana)
  await ana.screenshot({ path: 'test/departments.png' })

  // It is the same after the connection was lost, and after coming back.
  await ana.reload()
  await enter(ana, 'Ana', 'product', 'Engineering')
  await until(ana, 'Ana is back in Engineering', () => window.office.state.value?.people.find((p) => p.name === 'Ana')?.desk.startsWith('engineering/'))
  await mine.getByRole('button', { name: 'Product' }).click()
  await until(ana, 'Ana is in Product again', () => window.office.state.value.people.find((p) => p.name === 'Ana').desk.startsWith('product/'))
})
