// Runs the tests, a few at the same time, each with its own office, and says how they went. Names run only those, and 2/3 is
// the second of three parts. AT_ONCE is for slow computers.
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const TESTS = ['plan', 'seats', 'meetings', 'walking', 'crowd', 'ghosts', 'actions', 'movement', 'door', 'signin', 'providers', 'boards', 'servers', 'departments', 'camera']
const PATIENCE = 150_000
const AT_ONCE = Number(process.env.AT_ONCE ?? 4) // each draws the office in several browsers: more of them, and they are only late

// One run at a time, or they take each other's ports. Whoever holds this one runs; it is free again however they end.
const turn = createServer()
for (let waited = false; ; waited = true) {
  const mine = await new Promise((done) => turn.once('error', () => done(false)).listen(8190, '127.0.0.1', () => done(true)))
  turn.removeAllListeners('error').removeAllListeners('listening')
  if (mine) break
  if (!waited) console.log('Another run is busy. Waiting for it…')
  await new Promise((r) => setTimeout(r, 1000))
}

const folder = mkdtempSync(join(tmpdir(), 'office-tests-'))
const env = { ...process.env, OFFICE_PROGRAM: process.env.OFFICE_PROGRAM ?? join(folder, 'office'), OFFICE_CLIENT: process.env.OFFICE_CLIENT ?? join(folder, 'client') } // or builds to use as they are
for (const old of readdirSync('test')) if (/^failed-.*\.png$/.test(old)) rmSync(join('test', old))
const running = new Set()
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { for (const child of running) child.kill('SIGTERM') })

function run(test) {
  const started = Date.now()
  return new Promise((done) => {
    const child = spawn(process.execPath, [`test/${test}.mjs`], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    running.add(child)
    let output = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { output += data })
    const timer = setTimeout(() => { output += 'took too long\n'; child.kill('SIGTERM') }, PATIENCE)
    child.on('close', (code) => {
      clearTimeout(timer)
      running.delete(child)
      console.log(`${code === 0 ? 'PASS' : 'FAIL'} ${test}, ${((Date.now() - started) / 1000).toFixed(0)} s`)
      if (code !== 0) console.log(output.replace(/^\s+(github\.com|net\/http|at node:).*\n(\s+\S+\.go:\d+\n)?/gm, '').replace(/^/gm, '  '))
      done(code === 0)
    })
  })
}

try {
  if (!process.env.OFFICE_PROGRAM) execFileSync('go', ['build', '-o', env.OFFICE_PROGRAM, '.'], { cwd: '../server', stdio: 'inherit' })
  if (!process.env.OFFICE_CLIENT) execFileSync('npx', ['vite', 'build', '--outDir', env.OFFICE_CLIENT, '--logLevel', 'error'], { stdio: 'inherit' })
  const wanted = process.argv.slice(2)
  const [part, parts] = /^\d+\/\d+$/.test(wanted[0]) ? wanted[0].split('/').map(Number) : []
  const left = parts ? TESTS.filter((_, i) => i % parts === part - 1) : wanted.length ? wanted : [...TESTS]
  const passed = []
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (left.length) passed.push(await run(left.shift())) }))
  process.exitCode = passed.every(Boolean) ? 0 : 1
} finally {
  turn.close()
  rmSync(folder, { recursive: true, force: true })
}
