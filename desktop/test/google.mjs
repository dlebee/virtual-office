// Signing in with Google, with a made-up Google, and invitations that open the app.
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { has, press, startApp, startOffice, step, stop, temp, test, type, until, wait } from './setup.mjs'

const GOOGLE = 'http://127.0.0.1:8436' // also in package-mac.sh
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const base64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url')
const codes = new Map()
const google = createServer(async (request, response) => {
  const answer = (x, status = 200) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(x)) }
  if (request.url === '/.well-known/openid-configuration') {
    return answer({ issuer: GOOGLE, authorization_endpoint: `${GOOGLE}/auth`, token_endpoint: `${GOOGLE}/token`, jwks_uri: `${GOOGLE}/keys`, id_token_signing_alg_values_supported: ['RS256'] })
  }
  if (request.url === '/keys') return answer({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: '1', alg: 'RS256', use: 'sig' }] })
  let body = ''
  for await (const part of request) body += part
  const form = new URLSearchParams(body)
  const asked = codes.get(form.get('code'))
  if (createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== asked?.get('code_challenge')) return answer({ error: 'invalid_grant' }, 400)
  const now = Math.floor(Date.now() / 1000)
  const text = `${base64({ alg: 'RS256', kid: '1' })}.${base64({
    iss: GOOGLE, aud: 'client', azp: 'client', sub: '1', email: 'alex@example.com', hd: 'example.com', email_verified: true, name: 'Alex',
    nonce: asked.get('nonce'), iat: now, exp: now + 3600,
  })}`
  answer({ id_token: `${text}.${createSign('RSA-SHA256').update(text).sign(privateKey).toString('base64url')}` })
})
await new Promise((r) => google.listen(8436, '127.0.0.1', r))

/** What the app opened in the browser. */
const opened = async (app) => new URL(await until('the browser opens', () => app.ask('opened'))).searchParams
/** The person says yes, and the browser goes back to the app. */
const agree = async (asked) => {
  const code = randomBytes(9).toString('hex')
  codes.set(code, asked)
  return fetch(`${asked.get('redirect_uri')}?${new URLSearchParams({ code, state: asked.get('state') })}`).then((r) => r.status, () => 'nobody there')
}
const openLink = (link) => new Promise((done, fail) => execFile('open', ['-a', join(import.meta.dirname, '../bin/OfficeTest.app'), link], (error) => (error ? fail(new Error('open')) : done())))

await test(240, async () => {
  const office = await startOffice('North', 'the north passphrase', 8400, { google: GOOGLE })
  const app = await startApp('Alex', 8430)
  const [id] = await app.ids()
  await has(app, id, '[name=server]')
  await type(app, id, '[name=server]', office.address)
  await press(app, id, 'Continue')

  await press(app, id, 'Sign in with Google')
  const first = await opened(app)
  const [one, two] = ['1', '2'].map((digit) => digit.repeat(64))
  const ask = (nonce) => app.run(id, (nonce) => { window.asked = window.desktop.signInWithGoogle(nonce).then((token) => 'signed in', (error) => error.message) }, nonce)
  await ask(one)
  const second = await opened(app)
  assert.equal(await agree(first), 'nobody there')
  await ask(two)
  assert.equal((await opened(app)).get('nonce'), two)
  assert.equal(await agree(second), 'nobody there')
  assert.equal(await app.run(id, async () => { void window.desktop.signInWithGoogle('short').catch((e) => { window.said = e.message }); return window.asked }), 'signing in with Google was stopped')
  await until('a wrong nonce is refused', () => app.run(id, () => window.said === 'the nonce for Google is not right'))
  step('asking again ends the sign-in before, and it says so')

  await ask(one)
  const left = await opened(app)
  await app.run(0, () => { const frame = document.querySelector('iframe'); frame.src = frame.src })
  await until('the page starts again', () => app.run(id, () => !window.asked && !!document.querySelector('[name=server]')).catch(() => false))
  await until('nobody waits', async () => (await agree(left)) === 'nobody there')
  step('a page that goes away ends its sign-in')

  await type(app, id, '[name=server]', office.address)
  await press(app, id, 'Continue')
  await press(app, id, 'Sign in with Google')
  const asked = await opened(app)
  await wait(Number(process.env.THINK ?? 5) * 1000)
  assert.equal(await agree(asked), 200)
  await has(app, id, '[name=passphrase]')
  await type(app, id, '[name=passphrase]', office.password)
  await press(app, id, 'Continue')
  await has(app, id, '[name=name]')
  await press(app, id, 'Walk in')
  await until('Alex is in', async () => (await app.rail()).some((o) => o.connected))
  step('signing in with Google works')

  const invitation = (secret) => `office://join/guest-${'0a'.repeat(16)}?server=${encodeURIComponent(`http://${office.address}`)}#${secret.repeat(8)}`
  await openLink(invitation('first'))
  const guest = await until('another page for the invitation', async () => (await app.ids())[1])
  await has(app, guest, '[name=code]')
  assert.deepEqual((await app.rail()).map((o) => o.active), [false, true])
  await openLink('office://join/')
  await openLink('office://somewhere/else')
  await wait(1000)
  assert.equal((await app.ids()).length, 2)
  assert.ok(!spawnSync('grep', ['-r', 'firstfirst', join(temp, 'Alex')]).stdout.length)
  step('an invitation opens its page in the app, and its secret is not written down')

  await stop(app.child)
  const again = await startApp('Alex', 8430, invitation('later'))
  const third = (await again.ids()).at(-1)
  await has(again, third, '[name=code]')
  step('an invitation can start the app')
})
