// Writes layout.json: where everything is, from the plan the app uses. Run: node map/layout.mjs
import { writeFileSync, readFileSync, mkdtempSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const here = import.meta.dirname
const dir = mkdtempSync(join(tmpdir(), 'plan-'))
const src = join(here, '../client/src')
writeFileSync(join(dir, 'plan.ts'), readFileSync(join(src, 'plan.ts'), 'utf8').replace("'./types'", "'./types.ts'"))
copyFileSync(join(src, 'types.ts'), join(dir, 'types.ts'))
const { layOut, standing } = await import(join(dir, 'plan.ts'))
// The same as server/office.yaml, plus a shared office and a meeting that somebody added.
const config = { company: 'Our office', hallwaySpots: [2, 2, 3, 4], extraSpots: 6, sharedOffices: { max: 3, desks: 4, spots: [2] },
  teams: [{ id: 'product', name: 'Product', desks: 4, spots: [2, 3] }, { id: 'engineering', name: 'Engineering', desks: 6, spots: [2, 4] }] }
const plan = layOut(config, ['shared-1'], [{ id: 'hall/spot-5', name: 'Planning', size: 3, until: 0 }])
const seats = {}
for (const s of plan.spots) seats[s.id] = Array.from({ length: s.size }, (_, seat) => standing(plan, { at: null, spot: s.id, seat, desk: '' }))
writeFileSync(join(here, 'layout.json'), JSON.stringify({ ...plan, seats }, null, 1))
