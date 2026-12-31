// An office is removed in its own settings, in the office and at the door. In the desktop app only, which has the list.
import assert from 'node:assert/strict'
import { enter, finish, launch, open, signIn, startOffice } from './setup.mjs'

await finish(async () => {
  const site = await startOffice(8480)
  const browser = await launch()
  const page = await open(browser, site)
  const press = (name) => page.getByRole('button', { name, exact: true }).click()
  assert.equal(await page.getByRole('button', { name: 'Office settings' }).count(), 0)

  await page.addInitScript(() => {
    window.removed = 0
    const nothing = () => {}
    window.desktop = {
      office: '7', report: nothing, notify: nothing, callEnded: nothing, onOpen: nothing, onEndCall: nothing,
      startCall: async () => [], onHere: (act) => act({ shown: true, looking: true }), remove: () => { window.removed++ },
    }
  })
  const removing = async () => {
    await press('Office settings')
    await press('Remove this office…')
    await press('Keep it')
    assert.equal(await page.evaluate(() => window.removed), 0)
    await press('Remove this office…')
    await press('Remove')
    assert.equal(await page.evaluate(() => window.removed), 1)
  }
  await page.reload()
  await removing()
  await page.screenshot({ path: 'test/settings-door.png' })
  await page.reload()
  await signIn(page)
  await enter(page, 'Ana')
  await removing()
  await page.screenshot({ path: 'test/settings.png' })
})
