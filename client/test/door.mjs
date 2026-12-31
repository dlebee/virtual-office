// Where a typed address leads, and that nobody signs in without encryption unknowingly. Every server here is made up:
// the browser never gets to the network.
import assert from 'node:assert/strict'
import { finish, launch, open, startSite } from './setup.mjs'

const PASSWORD = 'a secret nobody should see'
let DOOR = { company: 'Made up', auth: { mode: 'password', salt: 'c2FsdHNhbHRzYWx0c2FsdA==' } }

await finish(async () => {
  const site = await startSite(8160)
  const page = await open(await launch(), site)
  page.leaving = true // servers that do not answer are errors in the console
  let asked = [] // [origin, method, body]
  let answers = ['http:']
  await page.route((url) => url.origin !== new URL(site).origin, (route) => {
    const request = route.request()
    const { origin, protocol, pathname } = new URL(request.url())
    asked.push([origin, request.method(), request.postData() ?? ''])
    if (!answers.includes(protocol)) return route.abort('connectionrefused')
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    return pathname.endsWith('/api/door') ? route.fulfill({ json: DOOR, headers }) : route.fulfill({ status: 401, body: 'No.', headers })
  })

  const warning = page.getByRole('alert')
  const over = async () => { // warned, or told how it ended
    await page.waitForFunction(() => document.querySelector('[role=alert]') || document.querySelector('[role=status]')?.textContent.trim(), null, { timeout: 10000 })
    return warning.isVisible()
  }
  /** Signs in, if the client found an office. */
  async function password() {
    await page.waitForFunction(() => document.querySelector('[role=alert], [name=password]') || document.querySelector('[role=status]')?.textContent.trim(), null, { timeout: 10000 })
    if (!await page.getByLabel('Password').isVisible()) return
    assert.ok(asked.every(([, method]) => method === 'GET'), 'something was sent before the password')
    await page.getByLabel('Password').fill(PASSWORD)
    await page.getByLabel('Password').press('Enter')
  }
  /** Types the address and goes on once. Says where the client went, what it sent, and whether it warned. */
  async function type(address, answering = ['http:']) {
    await page.goto(site)
    asked = []
    answers = answering
    await page.getByLabel('Server').fill(address)
    await page.getByLabel('Server').press('Enter')
    await password()
    const warned = await over()
    assert.ok(!JSON.stringify(asked).includes(PASSWORD), `${address}: the password itself was sent`)
    return { origins: [...new Set(asked.map(([origin]) => origin))], sent: asked.filter(([, method, body]) => method !== 'GET' || body), warned }
  }

  // A home network may have no https. They are told before anything of theirs is sent.
  for (const [address, https, http] of [
    ['192.168.1.20:8090', 'https://192.168.1.20:8090', 'http://192.168.1.20:8090'],
    ['192.168.1.20', 'https://192.168.1.20', 'http://192.168.1.20'],
    ['192.168.1.20:443', 'https://192.168.1.20', 'http://192.168.1.20:443'],
    ['10.0.0.5:8090', 'https://10.0.0.5:8090', 'http://10.0.0.5:8090'],
    ['172.16.0.1', 'https://172.16.0.1', 'http://172.16.0.1'],
    ['172.31.255.1', 'https://172.31.255.1', 'http://172.31.255.1'],
    ['office.local:8090', 'https://office.local:8090', 'http://office.local:8090'],
    ['[fd00::1]:8090', 'https://[fd00::1]:8090', 'http://[fd00::1]:8090'],
    ['fe80::1', 'https://[fe80::1]', 'http://[fe80::1]'],
  ]) assert.deepEqual(await type(address), { origins: [https, http], sent: [], warned: true }, address)

  // This computer: nobody is in between.
  for (const [address, https, http] of [
    ['localhost:8090', 'https://localhost:8090', 'http://localhost:8090'],
    ['127.0.0.1:8090', 'https://127.0.0.1:8090', 'http://127.0.0.1:8090'],
    ['::1', 'https://[::1]', 'http://[::1]'],
    ['[::1]:8090', 'https://[::1]:8090', 'http://[::1]:8090'],
  ]) {
    const { origins, sent, warned } = await type(address)
    assert.deepEqual([origins, warned, sent.map(([origin]) => origin)], [[https, http], false, [http]], address)
  }

  // Anywhere else http is never tried, also not where the name only looks like home.
  for (const [address, https] of [
    ['office.example.com', 'https://office.example.com'],
    ['office.example.com:8090', 'https://office.example.com:8090'],
    ['https://office.example.com/', 'https://office.example.com'],
    ['8.8.8.8:8090', 'https://8.8.8.8:8090'],
    ['172.15.0.1', 'https://172.15.0.1'],
    ['172.32.0.1', 'https://172.32.0.1'],
    ['192.169.1.1', 'https://192.169.1.1'],
    ['2001:db8::1', 'https://[2001:db8::1]'],
    ['[2001:db8::1]:8090', 'https://[2001:db8::1]:8090'],
    ['192.168.1.1.evil.com', 'https://192.168.1.1.evil.com'],
    ['127.0.0.1.evil.com', 'https://127.0.0.1.evil.com'],
    ['localhost.evil.com', 'https://localhost.evil.com'],
    ['office.local.evil.com', 'https://office.local.evil.com'],
    ['192.168.1.1@evil.com', 'https://evil.com'],
    ['evil.com/192.168.1.1', 'https://evil.com'],
    ['evil.com?.local', 'https://evil.com'],
    ['https://192.168.1.20:8090', 'https://192.168.1.20:8090'], // https was asked for
  ]) assert.deepEqual(await type(address), { origins: [https], sent: [], warned: false }, address)

  // Where https answers, http is not tried, and there is nothing to warn about.
  for (const address of ['office.example.com', '192.168.1.20:8090', 'localhost:8090']) {
    const { origins, sent, warned } = await type(address, ['https:', 'http:'])
    assert.deepEqual([origins, warned, sent.length], [[`https://${address}`], false, 1], address)
  }

  // Somebody may insist on http, also elsewhere, but not without being told. Another address is another decision.
  assert.deepEqual(await type('http://office.example.com'), { origins: ['http://office.example.com'], sent: [], warned: true })
  await page.getByLabel('Server').fill('http://other.example.com')
  await warning.waitFor({ state: 'detached' })
  await page.getByLabel('Server').press('Enter')
  assert.ok(await over(), 'no warning for the other address')
  assert.ok(asked.every(([, method]) => method === 'GET'), 'something was sent before they agreed')
  await page.getByLabel('Server').press('Enter')
  await page.getByLabel('Password').waitFor() // the warning is still there until then
  await password()
  await page.waitForFunction(() => document.querySelector('[role=status]')?.textContent.trim())
  assert.deepEqual(asked.filter(([, method]) => method !== 'GET').map(([origin]) => origin), ['http://other.example.com'], 'agreeing did not sign in there')
  assert.ok(!JSON.stringify(asked).includes(PASSWORD), 'the password itself was sent')

  // And what is no address at all goes nowhere.
  for (const address of ['ftp://office.example.com', 'not an address', 'javascript://alert']) assert.deepEqual(await type(address), { origins: [], sent: [], warned: false }, address)

  // An app and an office that do not get along say so, before anybody types a password. Those that said nothing yet do.
  const plain = DOOR
  for (const [protocol, says] of [[{ oldest: 900, newest: 901 }, /too old for this office/], [{ oldest: 0, newest: 1 }, /server \(9\.9\) needs an update/], [{ oldest: 1, newest: 900 }, null]]) {
    DOOR = { ...plain, protocol, version: '9.9' }
    await page.goto(site)
    asked = []
    await page.getByLabel('Server').fill('https://office.example.com')
    answers = ['https:']
    await page.getByLabel('Server').press('Enter')
    if (says) await page.locator('.problem', { hasText: says }).waitFor()
    else await page.getByLabel('Password').waitFor()
    assert.equal(await page.getByLabel('Password').isVisible(), !says)
    assert.ok(asked.every(([, method]) => method === 'GET'), 'something was sent to an office that does not fit')
  }
})
