import assert from 'node:assert/strict'
import { join_, press, startApp, startOffice, test, until } from './setup.mjs'

await test(75, async () => {
  const office = await startOffice('Boards', 'the boards password', 8450)
  const app = await startApp('BoardTest', 8460)
  const page = await join_(app, office, 'Ana')
  await press(app, page, 'Extensions')
  await press(app, page, 'Add Pocket Gecko')
  const result = await until('board permissions', () => app.run(page, () => {
    const panel = document.querySelector('.extensions')
    return panel.querySelector('[role=alert]')?.innerText || (panel.innerText.includes('Approve and place') && 'ready')
  }))
  assert.equal(result, 'ready')
})
