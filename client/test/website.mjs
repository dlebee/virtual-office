// Takes the pictures for the website: an office with people in it. WHERE says which folder gets them.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { enter, finish, folder, launch, open, signIn, startOffice, until } from './setup.mjs'

const WHERE = process.env.WHERE ?? 'test'
await finish(async () => {
  const config = join(folder, 'website.yaml')
  writeFileSync(config, readFileSync('../server/office.yaml', 'utf8').replace(/^teams:[\s\S]*/m, 'teams:\n  - { name: Design, desks: 4 }\n  - { name: Engineering, desks: 6, center: 5 }\n  - { name: Support, desks: 4 }\n') +
    '\nboards:\n  - { source: world-clock, tokens: [pacific, eastern, belgium, korea], place: square-ne }\n')
  const site = await startOffice(8280, { env: { OFFICE_CONFIG: config } })
  const page = await open(await launch(), site, { deviceScaleFactor: 2, viewport: { width: 1440, height: 810 } })
  await signIn(page); await enter(page, 'Nori', 'engineering')
  await page.waitForTimeout(1500)
  await page.evaluate(() => {
    const { state } = window.office
    const me = state.value.people[0]
    const all = [
      ['Mika', 'mika', 'engineering/desk-2'], ['Otis', 'otis', 'engineering/desk-3'], ['Coder', 'coder', 'engineering/desk-4'], ['Astro', 'astro', 'engineering/desk-5'],
      ['Juno', 'juno', 'design/desk-1'], ['Pip', 'pip', 'design/desk-2'], ['Gus', 'gus', 'support/desk-1'], ['Doc', 'doctor', 'support/desk-2'],
      ['Ana', 'chef', '', 'hall/spot-2', 0], ['Leo', 'pilot', '', 'hall/spot-2', 1], ['Ivy', 'moss', '', 'hall/spot-2', 2], ['Max', 'builder', '', 'hall/spot-2', 3],
      ['Sam', 'detective', '', 'hall/spot-1', 0], ['Kim', 'ninja', '', 'hall/spot-1', 1],
      ['Tom', 'firefighter', '', 'common-1/spot-1', 0], ['Eva', 'police', '', 'common-1/spot-1', 2], ['Lou', 'mika', '', 'common-1/spot-1', 4], ['Bo', 'pip', '', 'common-1/spot-1', 5],
    ]
    const people = all.map(([name, avatar, desk, spot = '', seat = 0], i) => ({ ...me, id: `p${i}`, user: `p${i}`, name, called: name, avatar, color: '', also: [], away: false, desk, spot, seat, at: null, team: desk.split('/')[0], area: (desk || spot).split('/')[0] }))
    state.value = { ...state.value, people: [{ ...me, avatar: 'nori', color: 'e0a93b' }, ...people], desks: { ...state.value.desks, ...Object.fromEntries(people.filter((p) => p.desk).map((p, i) => [p.desk, { id: p.user, name: p.name, standing: i % 3 === 1 }])) } }
  })
  await until(page, 'everybody is there', () => window.office.scene.robots.size === 19 && [...window.office.scene.robots.values()].every((r) => !r.path.length), null, 40000)
  await page.waitForTimeout(2000)
  console.log(JSON.stringify(await page.evaluate(() => ({ areas: window.office.plan.areas.map((a) => [a.id, a.anchor]), desks: Object.keys(window.office.state.value.desks), me: window.office.state.value.people[0].desk, at: [...window.office.scene.robots.entries()].map(([id, r]) => [id, r.root.position.x.toFixed(1), r.root.position.z.toFixed(1)].join()) }))))
  const look = async (name, [x, y, z], [tx, ty, tz], ui = false) => {
    await page.evaluate(([from, to, ui]) => {
      const { scene } = window.office
      scene.goal = null; scene.following = null
      scene.controls.minDistance = 0; scene.controls.maxPolarAngle = Math.PI / 2
      scene.controls.target.set(...to); scene.camera.position.set(...from); scene.controls.update()
      document.getElementById('hide')?.remove()
      if (!ui) document.head.insertAdjacentHTML('beforeend', '<style id="hide">body *{visibility:hidden!important} canvas,canvas *{visibility:visible!important}</style>')
    }, [[x, y, z], [tx, ty, tz], ui])
    await page.waitForTimeout(900)
    await page.screenshot({ path: join(WHERE, `${name}.png`) })
  }
  for (const [name, from, to, ui] of JSON.parse(process.env.SHOTS ?? '[["all",[0,60,60],[0,0,0],true]]')) await look(name, from, to, ui)
})
