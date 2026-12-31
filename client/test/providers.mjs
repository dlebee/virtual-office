import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { enter, finish, folder, launch, live, open, signIn, silent, startOffice, stopOffice } from './setup.mjs'

await finish(async () => {
  const config = join(folder, 'mixed.yaml')
  writeFileSync(config, readFileSync('../server/office.yaml', 'utf8').replace('call_providers: [livekit]', 'call_providers: [meet, livekit]'))
  const site = await startOffice(8180, { env: { OFFICE_CONFIG: config } })
  const browser = await launch()
  // Nobody here can start a Meet, so the call is here, at once. The choice itself is in signin.mjs, which has a Google.
  const [ana, ben] = await Promise.all(['Ana', 'Ben'].map(async (name) => {
    const page = await open(browser, site)
    await signIn(page)
    await enter(page, name)
    await page.evaluate(() => window.office.go('hall/spot-1'))
    return page
  }))
  await Promise.all([live(ana, 'Ben'), live(ben, 'Ana')])
  const picker = (page) => page.getByRole('button', { name: 'Switch to Google Meet' })
  assert.equal(await picker(ana).count(), 0)
  assert.equal(await ana.locator('.where .call-provider').innerText(), 'LiveKit')

  // A Meet-only deployment has no LiveKit executable or media proxy.
  ana.leaving = ben.leaving = true
  await stopOffice()
  writeFileSync(config, readFileSync(config, 'utf8').replace('call_providers: [meet, livekit]', 'call_providers: [meet]'))
  await startOffice(8180, { env: { OFFICE_CONFIG: config, PATH: folder } })
  assert.equal((await fetch('http://127.0.0.1:8180/media/rtc')).status, 404)
  const cleo = await open(browser, site)
  await signIn(cleo)
  await enter(cleo, 'Cleo')
  await cleo.evaluate(() => window.office.go('hall/spot-2'))
  await cleo.getByText(/Waiting for someone who has connected Google Meet/).waitFor()
  assert.equal(await picker(cleo).count(), 0)
  await silent(cleo, 'Cleo')
})
