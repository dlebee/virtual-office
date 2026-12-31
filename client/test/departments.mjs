// The main department is under their name. Behind it people switch, change and add departments. They have one desk at a time.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { enter, finish, folder, launch, open, person, signIn, startOffice, steady, until } from './setup.mjs'

await finish(async () => {
  const config = join(folder, 'departments.yaml')
  writeFileSync(join(folder, 'product.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="100" height="100"><circle cx="5" cy="5" r="5" fill="#e0218a"/></svg>')
  writeFileSync(config, readFileSync('../server/office.yaml', 'utf8').replace('{ name: Product, desks: 4 }', '{ name: Product, desks: 4, image: product.svg }'))
  const site = await startOffice(8480, { env: { OFFICE_CONFIG: config } })
  const browser = await launch()
  const [ana, ben] = [await open(browser, site), await open(await launch(), site)]
  await signIn(ana); await enter(ana, 'Ana', 'product')
  await signIn(ben); await enter(ben, 'Ben', 'engineering')
  const top = ana.getByRole('button', { name: /^Your main department/ })
  const mine = ana.locator('.department-list')
  const names = () => mine.locator('.row b').allInnerTexts()
  const row = (name) => mine.getByRole('group', { name })
  assert.equal(await top.innerText(), 'Product')
  // Product has the logo of the office, and Engineering a badge made from its name.
  await until(ana, 'both have their badge on the map', () => window.office.scene.building.children.filter((o) => o.name === 'badge').length === 2)
  assert.ok(await top.locator('.badge img').evaluate((image) => image.complete && image.naturalWidth > 0))

  await top.click()
  assert.deepEqual(await names(), ['Product'])
  await mine.getByRole('button', { name: 'Add Engineering' }).click()
  assert.deepEqual(await names(), ['Product', 'Engineering'])
  await ana.screenshot({ path: 'test/departments-choose.png' })
  await until(ana, 'both are there', () => window.office.state.value.people.find((p) => p.name === 'Ana').also.join() === 'engineering')
  await row('Product').getByText('Your desk is here').waitFor()
  await row('Product').getByText('main', { exact: true }).waitFor()
  await until(ana, 'the chat of Engineering', () => 'area/engineering' in window.office.chats.value)

  const old = (await person(ana, 'Ana')).desk
  await row('Engineering').getByRole('button', { name: 'Sit here' }).click()
  await until(ana, 'Ana sits in Engineering', () => { const p = window.office.state.value.people.find((p) => p.name === 'Ana'); return p.desk.startsWith('engineering/') && p.area === 'engineering' && !p.at })
  await ana.getByText('You moved to Engineering.').waitFor()
  assert.equal(await top.innerText(), 'Product') // it still is the main one
  assert.equal(await ben.evaluate((desk) => window.office.state.value.desks[desk], old), undefined)
  await steady(ana)
  await ana.screenshot({ path: 'test/departments.png' })

  await top.click()
  await row('Engineering').getByText('Your desk is here').waitFor()
  await row('Engineering').getByRole('button', { name: 'Make main' }).click()
  await ana.getByText('Engineering is your main department now.').waitFor()
  await ana.getByRole('button', { name: 'Done' }).click()
  await until(ana, 'the old one stays', () => { const p = window.office.state.value.people.find((p) => p.name === 'Ana'); return p.team === 'engineering' && p.also.join() === 'product' })
  assert.equal(await top.innerText(), 'Engineering')

  // It is the same after the connection was lost, and after coming back.
  await ana.reload()
  await enter(ana, 'Ana', 'product')
  await until(ana, 'Ana is back in Engineering', () => window.office.state.value?.people.find((p) => p.name === 'Ana')?.desk.startsWith('engineering/'))
  assert.equal(await top.innerText(), 'Product')
  await top.click()
  assert.deepEqual(await names(), ['Product', 'Engineering'])
  await row('Product').getByRole('button', { name: 'Sit here' }).click()
  await until(ana, 'Ana is in Product again', () => window.office.state.value.people.find((p) => p.name === 'Ana').desk.startsWith('product/'))
  await top.click()
  await mine.getByRole('button', { name: 'Leave Engineering' }).click()
  await until(ana, 'Ana left Engineering', () => !window.office.state.value.people.find((p) => p.name === 'Ana').also?.length)
})
