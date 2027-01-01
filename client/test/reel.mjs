// Films the show reel: REEL is the folder for it, SHOTS which ones (all without it), EVERY only each so many pictures, to look at it quickly.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { rolldown } from 'rolldown'
import { enter, finish, folder, launch, open, signIn, startOffice } from './setup.mjs'

const REEL = process.env.REEL ?? 'test', EVERY = +(process.env.EVERY ?? 1)
const SHOTS = (process.env.SHOTS ?? 'welcome desks walk meet hop dance plugin file app end').split(' ')
await finish(async () => {
  const config = join(folder, 'reel.yaml')
  const teams = [['Engineering', 6, 5], ['Design', 4], ['Support', 4], ['Sales', 4], ['Research', 4]]
  writeFileSync(config, readFileSync('../server/office.yaml', 'utf8').replace(/^teams:[\s\S]*/m, `teams:\n${teams.map(([name, desks, center]) => `  - { name: ${name}, desks: ${desks}${center ? `, center: ${center}` : ''} }\n`).join('')}`) +
    '\nboards:\n  - { source: world-clock, tokens: [pacific, eastern, belgium, korea], place: square-ne }\n')
  const site = await startOffice(+(process.env.PORT ?? 8280), { env: { OFFICE_CONFIG: config } })
  const { output: [{ code }] } = await (await rolldown({ input: 'src/plan.ts', logLevel: 'silent' })).generate({ format: 'iife', name: 'P' })
  const browser = await launch()
  const pages = []
  for (let i = 0; i < Math.min(3, SHOTS.length); i++) {
    const page = await open(browser, site, { viewport: { width: 1440, height: 810 }, deviceScaleFactor: 2 })
    await signIn(page); await enter(page, `Nori${i || ''}`, 'engineering'); pages.push(page)
  }
  const queue = [...SHOTS]
  await Promise.all(pages.map(async (page, i) => {
    await page.waitForTimeout(2500)
    // Everybody is in the bar at the top.
    await page.evaluate(() => {
      const { state } = window.office, me = state.value.people[0]
      state.value = { ...state.value, people: ['nori', 'mika', 'otis', 'coder', 'astro', 'juno', 'pip', 'gus', 'doctor', 'chef', 'pilot', 'moss', 'builder', 'detective', 'ninja'].map((avatar, i) => i ? { ...me, id: `p${i}`, user: `p${i}`, name: avatar, called: avatar, avatar, color: '', desk: '', spot: '' } : { ...me, id: window.office.me.value, avatar, color: 'e0a93b' }) }
    })
    await page.waitForTimeout(2500)
    await page.getByText('Your camera and microphone are off').evaluateAll((all) => all.forEach((e) => { e.style.visibility = 'hidden' }))
    // The buttons of the app alone, to put over the picture.
    const css = await page.addStyleTag({ content: 'html,body,#app,#root,main{background:transparent!important} canvas,.card,.pin,.notice{visibility:hidden!important} .card *,.pin *{visibility:hidden!important}' })
    const ui = await page.screenshot({ omitBackground: true, path: i ? undefined : join(REEL, 'ui.png') })
    await css.evaluate((s) => s.remove())
    await page.evaluate(([teams, ui, logo]) => {
      window.reelUi = ui; window.reelLogo = logo
      window.reelConfig = { company: 'Our office', hallwaySpots: [2, 4, 2, 4, 2], extraSpots: 6, gifs: {}, sharedOffices: { max: 3, desks: 4, spots: [4] }, commonAreas: [{ id: 'common-1', name: 'Commons', spots: [8, 4] }, { id: 'common-2', name: 'Lounge', spots: [6, 3] }], teams: teams.map(([name, desks, center]) => ({ id: name.toLowerCase(), name, desks, spots: [6], center })) }
    }, [teams, `data:image/png;base64,${ui.toString('base64')}`, `data:image/svg+xml;base64,${readFileSync('../brand/logo-on-light.svg').toString('base64')}`])
    await page.addScriptTag({ content: code })
    await page.addScriptTag({ type: 'module', content: `${readFileSync('test/reel-page.js', 'utf8')}\nwindow.reelReady = true` })
    await page.waitForFunction(() => window.reelReady)
    await page.evaluate(() => window.reelStart())
    for (let shot; (shot = queue.shift());) {
      const began = Date.now(), frames = await page.evaluate((s) => window.reelShot(s), shot)
      const film = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', '30', '-i', '-', '-c:v', 'libx264', '-crf', '12', '-preset', 'fast', '-pix_fmt', 'yuv420p', join(REEL, `${shot}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] })
      for (let f = 0; f < frames; f++) {
        const picture = await page.evaluate(([f, show]) => window.reelFrame(f, show), [f, f % EVERY === 0])
        if (!picture) continue
        const data = Buffer.from(picture.split(',')[1], 'base64')
        if (!film.stdin.write(data)) await once(film.stdin, 'drain')
      }
      film.stdin.end(); await once(film, 'close')
      console.log(shot, frames, 'pictures', Math.round((Date.now() - began) / 1000), 's')
    }
  }))
})
