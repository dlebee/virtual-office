// The mouse button that turns the view: the right one on a Mac, the wheel on Windows. A right click opens the menu on both.
import assert from 'node:assert/strict'
import { clickAt, enter, finish, launch, open, signIn, startOffice, steady } from './setup.mjs'

await finish(async () => {
  const site = await startOffice(8260)
  const browser = await launch()
  const agent = (system) => ({ userAgent: `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36` })
  for (const [name, system, turns] of [['Mac', 'Macintosh; Intel Mac OS X 10_15_7', 'right'], ['Windows', 'Windows NT 10.0; Win64; x64', 'middle']]) {
    const page = await open(browser, site, agent(system))
    await signIn(page)
    await enter(page, name)
    await steady(page)
    const turn = () => page.evaluate(() => window.office.scene.controls.getAzimuthalAngle())
    for (const button of ['right', 'middle']) {
      const before = await turn()
      await page.mouse.move(700, 450)
      await page.mouse.down({ button })
      await page.mouse.move(850, 450, { steps: 5 })
      await page.waitForTimeout(200)
      await page.mouse.up({ button })
      const by = Math.abs(await turn() - before)
      assert.ok(button === turns ? by > 0.2 : by < 0.01, `on ${name}, dragging with the ${button} button turns the view by ${by}`)
      assert.equal(await page.getByRole('menuitem').count(), 0, 'dragging opened the menu')
    }
    await steady(page)
    const { x, z } = await page.evaluate(() => window.office.scene.controls.target)
    await clickAt(page, x, 0, z, 'right')
    await page.getByRole('menuitem').first().waitFor({ timeout: 5000 })
  }
})
