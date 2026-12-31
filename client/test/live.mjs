// Two people meet in an office that is online: node test/live.mjs WEBSITE, with its password in OFFICE_PASSWORD.
import assert from 'node:assert/strict'
import { enter, finish, launch, open, signIn, until } from './setup.mjs'

await finish(async () => {
  const [site] = process.argv.slice(2)
  const browser = await launch()
  const pages = await Promise.all([open(browser, site), open(browser, site)])
  await Promise.all(pages.map((page) => signIn(page, process.env.OFFICE_PASSWORD)))
  await Promise.all(pages.map((page, i) => enter(page, ['Test A', 'Test B'][i])))
  await Promise.all(pages.map((page) => page.evaluate(() => window.office.go('hall/spot-2'))))
  const stats = (page) => page.evaluate(async () => {
    const other = [...window.office.call.room.remoteParticipants.values()][0]
    const out = { encrypted: true, frames: 0, energy: 0, over: '' }
    for (const pub of other.trackPublications.values()) {
      out.encrypted &&= pub.isEncrypted
      const all = [...(await pub.track.receiver.getStats()).values()]
      const media = all.find((r) => r.type === 'inbound-rtp')
      out.frames += media?.framesDecoded ?? 0
      out.energy += media?.totalAudioEnergy ?? 0
      const pair = all.find((r) => r.type === 'candidate-pair' && r.nominated)
      const remote = all.find((r) => r.id === pair?.remoteCandidateId)
      out.over = `${remote?.protocol} ${remote?.address}:${remote?.port}, ${Math.round((pair?.currentRoundTripTime ?? 0) * 1000)} ms`
    }
    return out
  })
  for (const page of pages) {
    await until(page, 'the other person is live', () => [...(window.office.call.room?.remoteParticipants.values() ?? [])][0]?.trackPublications.size === 2)
    await page.waitForTimeout(2000)
    const before = await stats(page)
    await page.waitForTimeout(2000)
    const after = await stats(page)
    console.log(after)
    assert.ok(after.encrypted && after.frames > before.frames && after.energy > before.energy, 'no live encrypted media')
  }
  for (const page of pages) page.leaving = true
})
