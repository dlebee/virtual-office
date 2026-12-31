import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { enter, finish, folder, launch, live, open, signIn, silent, startOffice, stopOffice } from './setup.mjs'

await finish(async () => {
  const config = join(folder, 'mixed.yaml')
  writeFileSync(config, readFileSync('../server/office.yaml', 'utf8').replace('call_providers: [livekit]', 'call_providers: [meet, livekit]'))
  const site = await startOffice(8180, { env: { OFFICE_CONFIG: config } })
  const browser = await launch()
  const [ana, ben] = await Promise.all(['Ana', 'Ben'].map(async (name) => {
    const page = await open(browser, site)
    await signIn(page)
    await enter(page, name)
    await page.evaluate(() => window.office.go('hall/spot-1'))
    await page.getByText(/Automatic Meet calls require/).waitFor()
    assert.equal(await page.getByText('Share Meet').count(), 0)
    await silent(page, name)
    return page
  }))
  const checkProvider = async (name) => {
    for (const page of [ana, ben]) assert.equal(await page.locator('.where .call-provider').innerText(), name)
  }
  await checkProvider('Google Meet')
  const picker = (page) => page.getByLabel('Call provider for everyone here')
  await picker(ana).selectOption('livekit')
  await ben.getByText('Join LiveKit').waitFor()
  await checkProvider('LiveKit')
  await silent(ben, 'Ben')
  await Promise.all([ana, ben].map((page) => page.getByText('Join LiveKit').click()))
  await Promise.all([live(ana, 'Ben'), live(ben, 'Ana')])
  await checkProvider('LiveKit')
  await picker(ben).selectOption('meet')
  await ana.getByText(/Automatic Meet calls require/).waitFor()
  await checkProvider('Google Meet')
  await silent(ana, 'Ana')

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
  await cleo.getByText(/Automatic Meet calls require/).waitFor()
  assert.equal(await picker(cleo).count(), 0)
  await silent(cleo, 'Cleo')
})
