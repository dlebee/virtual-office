// Signing in with Google, guests, and one person at several computers. A fake Google runs here. Both the server and the
// part of the desktop app that talks to Google are the real ones, built to believe it.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { finish, folder, goTo, launch, live, open as bare, silent, startOffice, steady, stopOffice, until } from './setup.mjs'

const PORT = 8170
const OFFICE = `http://127.0.0.1:${PORT}`
const FAKE = `http://127.0.0.1:${PORT + 5}`
const app = join(folder, 'app')

function build() {
  for (const part of ['google', 'signin']) mkdirSync(join(app, part), { recursive: true })
  writeFileSync(join(app, 'go.mod'), 'module office/desktop\n\ngo 1.26.0\n')
  copyFileSync('../desktop/google/google.go', join(app, 'google/google.go'))
  copyFileSync('test/signin/fake.go', join(app, 'google/fake.go'))
  copyFileSync('test/signin/main.go', join(app, 'signin/main.go'))
  execFileSync('go', ['build', '-o', 'sign-in', './signin'], { cwd: app, stdio: 'inherit' })
  const config = readFileSync('../server/office.yaml', 'utf8').replace('call_providers: [livekit]', 'call_providers: [livekit, meet]').replace(/^(admins|google):.*\n(^[ \t]+.*\n)*/gm, '')
  writeFileSync(join(folder, 'google.yaml'), `${config}\nadmins: [boss@acme.com]\ngoogle:\n  allow: [acme.com, "*.acme.com"]\n  client: ${MEET}\n`)
}

const ACCOUNTS = {
  Alex: { sub: '1', email: 'alex@acme.com', hd: 'acme.com', name: 'Alex' },
  Boss: { sub: '2', email: 'boss@acme.com', hd: 'acme.com', name: 'Boss' },
  Evil: { sub: '3', email: 'eve@evilacme.com', hd: 'evilacme.com', name: 'Eve' },
}
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url')
const codes = new Map()
const asked = [] // what the app wanted to be allowed, each time
const PUBLIC = readFileSync('../server/google.go', 'utf8').match(/publicClient = "(.+)"/)[1]
const MEET = '1-office.apps.googleusercontent.com' // of the office itself
const knows = (form) => [PUBLIC, MEET].includes(form.get('client_id')) ? !form.has('client_secret') : form.get('client_id') === 'client' && form.get('client_secret') === 'hush'
let allowsMeet = false
let kept = 'keep' // the permission that lasts, until it is revoked
const fake = createServer(async (req, res) => {
  const url = new URL(req.url, FAKE)
  const json = (x, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)) }
  if (url.pathname === '/.well-known/openid-configuration') return json({ issuer: FAKE, authorization_endpoint: `${FAKE}/auth`, token_endpoint: `${FAKE}/token`, revocation_endpoint: `${FAKE}/revoke`, jwks_uri: `${FAKE}/keys`, id_token_signing_alg_values_supported: ['RS256'] })
  if (url.pathname === '/keys') return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: '1', alg: 'RS256', use: 'sig' }] })
  if (url.pathname === '/meet/spaces') return json({ name: 'spaces/one', meetingCode: 'abc-defg-hij' })
  if (url.pathname.startsWith('/meet/')) return json({})
  if (url.pathname === '/revoke') { kept = 'new'; return json({}) }
  if (url.pathname === '/auth') {
    asked.push(url.searchParams.get('scope'))
    if (![MEET, 'client'].includes(url.searchParams.get('client_id'))) { res.writeHead(400); return res.end('wrong client') }
    res.writeHead(200, { 'content-type': 'text/html' })
    return res.end('<h1>Fake Google</h1>' + Object.keys(ACCOUNTS).map((who) => {
      const code = randomBytes(9).toString('hex')
      codes.set(code, { who, q: url.searchParams })
      return `<p><a href="${url.searchParams.get('redirect_uri')}?${new URLSearchParams({ code, state: url.searchParams.get('state') })}">${who}</a>`
    }).join(''))
  }
  if (url.pathname === '/token') {
    let body = ''
    for await (const part of req) body += part
    const form = new URLSearchParams(body)
    if (form.get('grant_type') === 'refresh_token') return form.get('refresh_token') === kept && knows(form) ? json({ access_token: 'y', token_type: 'Bearer', expires_in: 3600 }) : json({ error: 'invalid_grant' }, 400)
    const { who, q } = codes.get(form.get('code')) ?? {}
    codes.delete(form.get('code'))
    if (!who || !knows(form) || q.get('client_id') !== form.get('client_id') || createHash('sha256').update(form.get('code_verifier')).digest('base64url') !== q.get('code_challenge')) return json({ error: 'invalid_grant' }, 400)
    const now = Math.floor(Date.now() / 1000)
    const text = `${b64({ alg: 'RS256', kid: '1' })}.${b64({ iss: FAKE, aud: form.get('client_id'), azp: form.get('client_id'), nonce: q.get('nonce'), iat: now, exp: now + 3600, email_verified: true, ...ACCOUNTS[who] })}`
    return json({ access_token: 'x', ...(q.get('access_type') === 'offline' && { refresh_token: kept }), scope: allowsMeet ? q.get('scope') : 'openid email profile', token_type: 'Bearer', id_token: `${text}.${createSign('RSA-SHA256').update(text).sign(privateKey).toString('base64url')}` })
  }
  res.writeHead(404); res.end()
})
await new Promise((r) => fake.listen(PORT + 5, '127.0.0.1', r))

const shot = (page, name) => page.screenshot({ path: `test/signin-${name}.png` })
// The desktop app, with its real Go part for Google.
// byLink: like on a Mac and Windows, without a secret. Else like on Linux and before 0.1.0.
async function open(browser, url, link = '', byLink = true) {
  const page = await bare(browser, 'about:blank')
  page.comeBack = null
  await page.exposeFunction('goSignIn', async (ask) => {
    const child = spawn(join(app, 'sign-in'), [JSON.stringify(ask)], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, OFFICE_FAKE_GOOGLE: FAKE } })
    page.comeBack = (link) => child.stdin.end(link + '\n') // the system gives links to the app
    for await (const line of createInterface({ input: child.stdout })) {
      const [what, ...rest] = line.split(' ')
      if (what === 'OPEN') { const tab = await page.context().newPage(); await tab.goto(rest.join(' ')) }
      if (what === 'ANSWER') return { answer: JSON.parse(rest.join(' ')) }
      if (what === 'ERROR') return { error: rest.join(' ') }
    }
  })
  page.byLink = byLink
  await page.addInitScript(([link, byLink]) => {
    window.desktop = { googleByLink: byLink, report() {}, notify() {}, startCall: async () => [], callEnded() {}, openMeet: async (code) => { window.opened = [...window.opened ?? [], code] }, onHere(a) { a({ shown: true, looking: true }) }, onOpen() {}, onEndCall() {},
      signInWithGoogle: async (ask) => { const { answer, error } = await window.goSignIn(ask); if (error) throw new Error(error); return answer },
      onJoin(a) { if (link && !localStorage.getItem('gave')) { localStorage.setItem('gave', '1'); a(link) } } }
  }, [link, byLink])
  await page.goto(url)
  return page
}
const toBrowser = async (page, who, button = 'Sign in with Google') => {
  const [tab] = await Promise.all([page.context().waitForEvent('page'), page.getByRole('button', { name: button }).click()])
  const link = tab.getByRole('link', { name: who })
  if (page.byLink) {
    const back = await link.getAttribute('href')
    assert.match(back, /^app\.office\.desktop:\/google\?/)
    page.comeBack(back)
  } else {
    await link.click()
    await tab.getByText('You can go back to the app.').waitFor()
  }
  return tab
}
const walkIn = async (page, computer) => {
  if (computer) await page.locator('input[name=computer]').fill(computer)
  await page.getByRole('button', { name: 'Walk in' }).click()
  await page.getByRole('button', { name: 'Leave the office' }).waitFor()
}
const start = async (page) => page.getByRole('button', { name: 'Continue' }).click()

await finish(async () => {
  build()
  const SITE = await startOffice(PORT, { tags: 'fakegoogle', env: { OFFICE_CONFIG: join(folder, 'google.yaml'), OFFICE_AUTH: 'google', OFFICE_URL: OFFICE, OFFICE_FAKE_GOOGLE: FAKE, OFFICE_GOOGLE_CLIENT_ID: 'client', OFFICE_GOOGLE_CLIENT_SECRET: 'hush' } })
  const browser = await launch()
  const boss = await open(browser, SITE)
  await shot(boss, '01-door')
  await start(boss)
  await boss.getByRole('button', { name: 'Sign in with Google' }).waitFor(); await shot(boss, '02-google')
  boss.leaving = true
  const no = await toBrowser(boss, 'Evil'); await shot(no, '04-back-to-app')
  await boss.getByText('evilacme.com) is not on the list').waitFor(); await shot(boss, '03-refused')
  boss.leaving = false
  await toBrowser(boss, 'Boss')
  await boss.locator('input[name=computer]').waitFor(); assert.equal(await boss.getByLabel('Your name').inputValue(), 'Boss')
  await shot(boss, '06-computer-name')
  await walkIn(boss, 'PC')

  // Alex with two computers
  const mac = await open(browser, SITE); await start(mac); await toBrowser(mac, 'Alex')
  await mac.locator('input[name=computer]').waitFor(); await mac.getByLabel('Your main department').selectOption('product'); await walkIn(mac, 'MacBook')
  const studio = await open(browser, SITE, '', false); await start(studio); await toBrowser(studio, 'Alex')
  await studio.locator('input[name=computer]').waitFor(); await walkIn(studio, 'Studio')
  await until(boss, 'two of Alex', () => window.office.state.value.people.filter((p) => p.name.startsWith('Alex · ')).length === 2)
  assert.equal(await boss.evaluate(() => Object.keys(window.office.state.value.desks).length), 1)
  await steady(studio); await shot(studio, '07-two-computers')
  // direct message reaches both
  await boss.locator('[data-person="Alex · MacBook"]').click()
  await boss.getByRole('menuitem', { name: /^Message/ }).click()
  await boss.locator('.chat textarea').fill('Hello both'); await boss.locator('.chat textarea').press('Enter')
  for (const p of [mac, studio]) { await p.getByRole('button', { name: /^Chat, 1 new/ }).click(); await p.locator('.message', { hasText: 'Hello both' }).waitFor() }
  await studio.locator('.chat textarea').fill('From my Studio'); await studio.locator('.chat textarea').press('Enter')
  await mac.locator('.message.mine', { hasText: 'From my Studio' }).waitFor()
  await boss.locator('.message', { hasText: 'From my Studio' }).waitFor(); await shot(boss, '08-direct-message')
  assert.equal(await mac.getByRole('button', { name: 'Guests' }).count(), 0)
  await boss.getByRole('button', { name: 'Close chat' }).click()

  // Coming back: no Google
  studio.leaving = true; await studio.reload(); studio.leaving = false
  await until(boss, 'Studio is back by itself', () => window.office.state.value.people.some((p) => p.name === 'Alex · Studio'))
  await studio.getByRole('button', { name: 'Leave the office' }).waitFor()

  // The month is over: Google again
  studio.leaving = true
  await studio.evaluate(() => { const l = JSON.parse(localStorage.getItem('office.login')); localStorage.setItem('office.login', JSON.stringify({ ...l, token: 'old' })) })
  await studio.reload()
  await studio.getByText('sign in again').waitFor(); studio.leaving = false
  await toBrowser(studio, 'Alex'); await studio.locator('input[name=computer]').waitFor(); await walkIn(studio)

  // A guest
  await boss.getByRole('button', { name: 'Guests' }).click()
  await boss.locator('input[name=guest]').fill('Sam')
  await boss.getByRole('button', { name: 'Invite', exact: true }).click()
  await boss.locator('.once').waitFor(); await shot(boss, '09-invitation')
  const link = await boss.locator('.once code').first().textContent(); const code = await boss.locator('.once .code').textContent()
  assert.match(code, /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/)
  const everything = [...boss.sent, ...boss.received].join()
  assert.ok(!everything.includes(code) && !everything.includes(link.split('#')[1]))
  await boss.getByRole('button', { name: 'Done' }).click()
  const web = await (await browser.newContext()).newPage()
  const csp = []; web.on('console', (m) => csp.push(m.text()))
  await web.goto(link); await shot(web, '10-join-page')
  const appLink = await web.getByRole('link', { name: 'Open the app' }).getAttribute('href')
  assert.match(appLink, /^office:\/\/join\/guest-[0-9a-f]{32}\?server=http%3A%2F%2F127\.0\.0\.1%3A8170#/); assert.deepEqual(csp, [])

  // through the shell, like the desktop app
  const guest = await open(browser, SITE.split('?')[0], appLink)
  await guest.getByText('You are invited to Our office').waitFor(); await shot(guest, '11-guest-code')
  guest.leaving = true
  await guest.getByLabel('Code').fill('2222-2222'); await guest.getByLabel('Your full name').fill('Sam')
  assert.equal(await guest.locator('input[name=name]').evaluate((i) => i.checkValidity()), false, 'a first name is not enough')
  await guest.getByLabel('Your full name').fill('Sam Miller'); await guest.getByRole('button', { name: 'Join' }).click(); await guest.getByText('4 more tries').waitFor()
  guest.leaving = false
  await guest.getByLabel('Code').fill(code.toLowerCase().replace('-', ' ')); await guest.getByRole('button', { name: 'Join' }).click()
  await guest.getByText('Sam Miller (guest)').waitFor(); await shot(guest, '12-guest-in')
  await guest.getByRole('button', { name: 'Walk in' }).click(); await guest.getByRole('button', { name: 'Leave the office' }).waitFor()

  // second use, by pasting the web link
  const second = await open(browser, SITE); second.leaving = true
  await second.getByLabel('Server').fill(link); await second.getByText('You are invited to').waitFor()
  await second.getByLabel('Code').fill(code); await second.getByLabel('Your full name').fill('Eve Adams'); await second.getByRole('button', { name: 'Join' }).click(); await second.getByText('was used already').waitFor(); await shot(second, '13-used')

  // reading and calls work with the key the guest got
  await boss.getByRole('button', { name: 'Close', exact: true }).click()
  await boss.locator('[data-person="Sam Miller (guest)"]').click(); await boss.getByRole('menuitem', { name: /^Message/ }).click()
  await boss.locator('.chat textarea').fill('Welcome Sam'); await boss.locator('.chat textarea').press('Enter')
  await guest.getByRole('button', { name: /^Chat, 1 new/ }).click(); await guest.locator('.message', { hasText: 'Welcome Sam' }).waitFor()
  await goTo(boss, 'hall/spot-1'); await goTo(guest, 'hall/spot-1')
  await live(boss, 'Sam Miller (guest)'); await live(guest, 'Boss'); await shot(boss, '14-call')

  // Google Meet is an extra: signing in asked for it on the same page, and a no there or later leaves the call as it is
  assert.ok(asked.length > 3 && asked.every((scope) => scope.startsWith('openid email profile')), asked.join('\n'))
  const meet = async () => {
    const [tab] = await Promise.all([boss.context().waitForEvent('page'), boss.getByRole('button', { name: 'Switch to Google Meet' }).click()])
    boss.comeBack(await tab.getByRole('link', { name: 'Boss' }).getAttribute('href')); await tab.close()
    assert.match(asked.at(-1), /meetings\.space\.created/)
  }
  assert.equal(await guest.getByRole('button', { name: /^Switch to/ }).count(), 0)
  boss.leaving = true
  await meet(); await boss.getByText('No Google Meet: Google Meet was not allowed').waitFor()
  boss.leaving = false
  await live(boss, 'Sam Miller (guest)'); await live(guest, 'Boss')
  allowsMeet = true
  await meet()
  for (const page of [boss, guest]) { await page.getByText('Open Google Meet again').waitFor(); await silent(page, 'whoever is in Meet') }
  for (const page of [boss, guest]) await until(page, 'it opens for everybody there', () => window.opened?.join() === 'abc-defg-hij')
  assert.equal(await mac.evaluate(() => window.opened), undefined, 'it opened for somebody who is not at the spot')
  await boss.getByRole('button', { name: 'Your Google Meet account' }).click(); await boss.getByText('Connected as boss@acme.com').waitFor()
  await shot(boss, '17-meet')
  await boss.getByRole('button', { name: 'Your Google Meet account' }).click()
  assert.equal(await guest.evaluate(() => window.opened.length), 1, 'it opened again by itself')
  await boss.getByRole('button', { name: 'Switch to LiveKit' }).click()
  await guest.getByText('Join LiveKit').waitFor(); await silent(guest, 'Sam')
  for (const page of [boss, guest]) await page.getByText('Join LiveKit').click()
  await live(boss, 'Sam Miller (guest)'); await live(guest, 'Boss')

  // Cloudflare drops the connection for a moment
  guest.leaving = true
  await guest.evaluate(() => window.officeLink.close())
  await until(guest, 'guest is back', () => window.office.state.value && window.officeLink.readyState === 1 && window.office.state.value.people.some((p) => p.id === window.office.me.value))
  await goTo(guest, 'hall/spot-1'); await live(boss, 'Sam Miller (guest)')

  await boss.getByRole('button', { name: 'Guests' }).click(); await boss.locator('[data-guest=Sam]', { hasText: 'joined as Sam Miller' }).waitFor(); await shot(boss, '15-guest-list')
  await boss.evaluate(() => { const r = window.office.call.room; window.gone = []; r.on('participantDisconnected', (p) => window.gone.push(p.identity)) })
  const at = Date.now()
  await boss.getByRole('button', { name: 'Remove Sam' }).click()
  await until(boss, 'Sam is out of the call', () => window.gone.length === 1 && window.office.call.room.remoteParticipants.size === 0)
  assert.ok(Date.now() - at < 5000, 'a removed guest stayed in the call')
  await guest.getByText('your visit is over').waitFor(); await shot(guest, '16-visit-over')
  assert.equal(await guest.evaluate(() => localStorage.getItem('office.login')), null)

  // The robot, for who is alone: it comes along to the meeting spot, copies what they do, and goes when it is told to
  const robot = (what, check) => until(boss, `the robot ${what}`, (check) => { const { people } = window.office.state.value; const r = people.find((p) => p.id === 'test-robot'); return new Function('r', 'boss', `return ${check}`)(r, people.find((p) => p.id === window.office.me.value)) }, check)
  await boss.getByRole('button', { name: 'Call it' }).click()
  await robot('is at the spot', 'r?.spot && r.spot === boss.spot'); await shot(boss, '17-robot')
  await boss.getByRole('button', { name: 'Send away' }).click()
  await robot('is gone', '!r')

  // restart: everybody else comes back by themselves
  for (const p of [boss, mac, studio]) p.leaving = true
  await stopOffice(); await startOffice(PORT)
  await until(boss, 'back after a restart', () => window.office.state.value?.people.length === 3, null, 30000)
  // Google Meet is still connected, as their own computer remembers it: no browser this time. Then they end it.
  const before = asked.length
  await until(boss, 'the new server knows nothing about Meet', () => window.officeLink.readyState === 1 && !window.office.state.value.canMeet)
  await goTo(boss, 'hall/spot-1')
  await boss.getByRole('button', { name: 'Switch to Google Meet' }).click()
  await until(boss, 'Meet opens again', () => window.opened?.length === 2)
  assert.equal(asked.length, before, 'it asked again')
  await boss.getByRole('button', { name: 'Your Google Meet account' }).click(); await boss.getByRole('button', { name: 'Disconnect' }).click()
  await boss.getByText('Google Meet is disconnected.').waitFor()
  assert.equal(await boss.evaluate(() => localStorage.getItem('office.meet')), null)
  assert.equal(kept, 'new', 'Google was not told')
  second.leaving = guest.leaving = true
}).finally(() => { fake.close(); fake.closeAllConnections() })
