import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { enter, finish, folder, launch, open, signIn, startOffice } from './setup.mjs'

await finish(async () => {
  const config = join(folder, 'boards.yaml')
  for (const [name, prop] of [['one.glb', 'tree'], ['two.glb', 'fountain']]) copyFileSync(`src/props/${prop}.glb`, join(folder, name))
  writeFileSync(config, readFileSync('../server/office.yaml', 'utf8') + '\ncenterpiece: { models: [one.glb, two.glb], hologram: true }\nboards:\n  - { source: pocket-gecko, tokens: [spacecoin-2, creditcoin-2, ethereum, bitcoin], place: square-nw }\n  - { source: world-clock, tokens: [central, pacific], place: square-ne }\n')
  const page = await open(await launch(), await startOffice(8200, { env: { OFFICE_CONFIG: config } }))
  page.setDefaultTimeout(7500)
  const calls = []
  const hour = Math.floor(Date.now() / 3600000) - 1
  const candles = price => Array.from({ length: 169 }, (_, ago) => [(hour - ago) * 3600, 0, 0, 0, ({ 0: price, 24: 100, 168: 80 })[ago] ?? 99 + 4 * Math.sin(ago / 3) - ago / 10])
  await page.route('https://raw.githubusercontent.com/org/board/v1/*', route => route.fulfill({ body: readFileSync('src/extensions/' + route.request().url().split('/').pop()) }))
  const pairs = { CTCUSD: 0.1, XXBTZUSD: 90000, XETHZUSD: 2500, SPACEUSD: 0.005, TAOUSD: 300 }
  let kraken = true
  await page.route('https://api.kraken.com/0/public/*', route => {
    const url = new URL(route.request().url()), asked = url.searchParams.get('pair').split(',')
    calls.push(url.href)
    if (!kraken) return route.fulfill({ json: { error: ['EGeneral:Too many requests'] } })
    return route.fulfill({ json: { error: [], result: Object.fromEntries(asked.map(pair => [pair, url.pathname.endsWith('Ticker')
      ? { a: [String(pairs[pair] * 1.001)], b: [String(pairs[pair] * 0.999)] } : candles(90).map(([time, ...rest]) => [time, ...rest.map(n => String(n * pairs[pair] / 100))])])) } })
  })
  await page.route('https://dex.creditcoin.org/graphql?*', route => {
    calls.push(route.request().url())
    // Nobody traded for days: the price holds, and the line goes on.
    return route.fulfill({ json: { data: { poolHourDatas: { nodes: [{ timestamp: (hour - 60) * 3600, token0PriceInToken1: '0.102' }, { timestamp: (hour - 200) * 3600, token0PriceInToken1: '0.09' }] } } } })
  })
  await page.route('https://www.okx.com/api/v5/market/candles?*', route => {
    calls.push(route.request().url())
    return route.fulfill({ json: { data: candles(90).map(([time, ...rest]) => [String(time * 1000), ...rest]) } })
  })
  await page.route(/^https:\/\/api\.(coingecko|geckoterminal|exchange\.coinbase)\.com\//, route => {
    const url = route.request().url()
    calls.push(url)
    const json = url.includes('/search?') ? { coins: [{ id: 'uniswap', symbol: 'UNI', name: 'Uniswap' }, { id: 'creditcoin-2', symbol: 'CTC', name: 'Creditcoin' }] }
      : url.includes('/coins/') ? { symbol: 'uni', name: 'Uniswap', market_data: { current_price: { usd: 5 } }, platforms: { ethereum: '0xabc' }, tickers: [{ market: { identifier: 'gdax' }, coin_id: 'uniswap', base: 'UNI', target: 'USD' }] }
      : url.includes('/tokens/') ? { data: [['quiet', '1'], ['busy', '900']].map(([address, h24]) => ({ attributes: { address, volume_usd: { h24 } }, relationships: { base_token: { data: { id: 'eth_0xabc' } }, quote_token: { data: { id: 'eth_0xdef' } }, dex: { data: { id: 'Uniswap' } } } })) }
      : url.includes('/ohlcv/') ? { data: { attributes: { ohlcv_list: candles(110) } } }
      : candles(90)
    return route.fulfill({ json })
  })
  await signIn(page)
  await enter(page, 'Ana')
  const click = name => page.getByRole('button', { name, exact: true }).click()
  // The board of the office is there without doing anything, stays away when somebody turned it off, and can come back.
  await page.waitForFunction(() => window.office.scene.boards.size === 2)
  await click('Extensions')
  // The clock says what the browser says. A minute may begin in between.
  await page.getByText(/Office · World Clock/).click()
  for (const [name, timeZone] of [['Central', 'America/Chicago'], ['Pacific', 'America/Los_Angeles']]) {
    const times = [-1, 0, 1].map(m => new Date(Date.now() + m * 60000).toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).replace(/\s/, ' '))
    await page.getByText(new RegExp(`^${name} (${times.join('|')})`)).waitFor()
  }
  // Everybody chooses how big a board is, and it stays so.
  await page.getByRole('group', { name: 'Size' }).getByRole('button', { name: 'Small' }).click()
  const sizes = () => page.evaluate(() => [...window.office.scene.boards].map(b => b.scale.x).sort())
  assert.deepEqual(await sizes(), [0.6, 1])
  // The time here is there too, unless another clock has it already. Others are added by everybody for themselves.
  const zones = () => page.locator('.extensions aside section b').allInnerTexts().then(all => all.map(text => text.replace(/ \d+:.*/, '')))
  const city = await page.evaluate(() => {
    const at = timeZone => new Date().toLocaleString('en-US', { timeZone })
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone
    return ['America/Chicago', 'America/Los_Angeles'].some(z => at(z) === at(here)) ? [] : [here.split('/').at(-1).replaceAll('_', ' ')]
  })
  assert.deepEqual(await zones(), ['Central', 'Pacific', ...city])
  await page.getByLabel('Add a time zone').selectOption('Asia/Tokyo')
  await page.getByLabel('Add a time zone').selectOption('Asia/Kolkata').catch(() => page.getByLabel('Add a time zone').selectOption('Asia/Calcutta'))
  await page.getByText(/^(Kolkata|Calcutta) \d/).waitFor()
  await page.getByText(/^Tokyo \d/).waitFor()
  assert.equal((await zones()).length, 4 + city.length)
  await page.screenshot({ path: 'test/clocks.png' })
  await page.getByRole('button', { name: /^Remove (Kolkata|Calcutta)$/ }).click()
  await page.getByText(/^(Kolkata|Calcutta) \d/).waitFor({ state: 'detached' })
  assert.match(await page.evaluate(() => JSON.stringify(localStorage)), /Asia\/Tokyo/)
  await click('Extensions')
  await page.getByText(/Office · Pocket Gecko/).click()
  await page.getByText('ETH $2,500.00', { exact: true }).waitFor()
  await page.getByText('BTC $90,000', { exact: true }).waitFor()
  await page.getByText('PenguinSwap $0.1020 (+2.0%)', { exact: true }).waitFor()
  await click('Disable')
  await page.getByText(/Review office board/).waitFor()
  assert.match(await page.evaluate(() => JSON.stringify(localStorage)), /\.off/)
  await page.reload(); await enter(page, 'Ana')
  await page.waitForTimeout(500); assert.deepEqual(await sizes(), [0.6]); assert.equal(await page.evaluate(() => window.office.scene.boards.size), 1)
  calls.length = 0
  await click('Extensions')
  await page.getByText(/Review office board/).click()
  await page.getByText('Approve and enable').waitFor()
  assert.equal(calls.length, 0)
  await click('Approve and enable')
  await page.getByText('ETH $2,500.00', { exact: true }).waitFor()
  await page.getByText('BTC $90,000', { exact: true }).waitFor()
  await page.getByText('PenguinSwap $0.1020 (+2.0%)', { exact: true }).waitFor()
  assert.equal(await page.getByText('Move', { exact: true }).count(), 0)
  await page.waitForFunction(() => window.office.scene.centerpiece?.turning.length === 2)
  // Every coin has two charts, and in each both lines go all the way across.
  const charts = await page.locator('.extensions .moves svg').evaluateAll(all => all.map(svg => [...svg.querySelectorAll('path')].map(p => p.getAttribute('d'))))
  assert.equal(charts.length, 8)
  for (const line of charts.flat()) assert.match(line, /^M0\.0 [\d.]+L.*L180\.0 [\d.]+$/)
  assert.ok(calls.some(url => url.includes('/bsc/pools/0x2feb1d95')))
  assert.ok(!calls.some(url => url.includes('coingecko.com')))
  // The exchange goes away for a moment: its last prices stay.
  kraken = false
  calls.length = 0
  await click('Refresh')
  await page.waitForTimeout(600)
  assert.ok(calls.some(url => url.includes('kraken.com')))
  await page.getByText('ETH $2,500.00', { exact: true }).waitFor()
  kraken = true
  await page.waitForTimeout(400)
  await click('Close extensions')
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'test/own-boards.png' })
  await click('Extensions')
  await page.getByText(/Office · Pocket Gecko/).click()
  await click('Disable')
  await page.route('https://raw.githubusercontent.com/org/bad/v1/*', route => route.fulfill(route.request().url().endsWith('.wasm')
    ? { body: 'bad' } : { body: readFileSync('src/extensions/office.json') }))
  await page.getByLabel('GitHub source').fill('org/bad@v1')
  await click('Review from GitHub')
  await page.getByText('Plugin checksum mismatch.').waitFor()
  await page.getByLabel('GitHub source').fill('org/board@v1')
  await click('Review from GitHub')
  await click('Approve and place')
  await page.mouse.move(485, 445)
  await page.waitForFunction(() => window.office.scene.placing?.board.visible)
  await page.mouse.click(485, 445)
  await page.getByLabel('Search CoinGecko').fill('uni')
  await page.getByText('+ Uniswap · UNI (uniswap)').click()
  for (const value of ['▼ 10.0%', '▲ 12.5%', 'Uniswap · eth $110.00 (+22.2%)']) await page.getByText(value, { exact: true }).waitFor()
  assert.ok(calls.some(url => url.includes('/pools/busy/')) && !calls.some(url => url.includes('/pools/quiet/')))
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  await page.screenshot({ path: 'test/boards.png' })
  await click('Close extensions')
  await page.mouse.click(485, 405)
  await page.getByText('▲ 12.5%', { exact: true }).waitFor()
  await page.getByLabel('Search CoinGecko').fill('ctc')
  await page.getByText('+ Creditcoin · CTC (creditcoin-2)').click()
  await page.getByText(/^PenguinSwap/).waitFor()
  await click('Move creditcoin-2 up')
  assert.match(await page.locator('.extensions section').first().innerText(), /CTC/)
  await click('Move')
  await page.mouse.move(600, 440)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test/board-preview.png' })
  await page.mouse.click(600, 440)
  await click('Close extensions')
  await click('Extensions')
  await page.getByText(/Personal · Pocket Gecko · creditcoin-2, uniswap/).click()
  await click('Remove uniswap')
  await click('Uninstall')
  assert.equal(await page.getByText(/Personal · Pocket Gecko · creditcoin-2, uniswap/).count(), 0)
  const wasm = readFileSync('test/fixtures/board/plugin.wasm')
  let requests = ['https://example.org/other/*']
  let count = 0
  await page.route('https://example.org/**', route => { count++; return route.fulfill({ json: 'Hello office' }) })
  await page.route('https://raw.githubusercontent.com/org/banner/v1/*', route => route.fulfill(route.request().url().endsWith('.wasm')
    ? { body: wasm } : { json: { name: 'Banner', api: 'board/1', requests, sha256: createHash('sha256').update(wasm).digest('hex') } }))
  await page.getByLabel('GitHub source').fill('org/banner@v1')
  for (const expected of ['Request not approved.', 'Hello office']) {
    await click('Review from GitHub')
    await click('Approve and place')
    await page.mouse.click(460, 455)
    await page.getByText(expected, { exact: true }).waitFor()
    assert.equal(count, expected === 'Hello office' ? 1 : 0)
    await click('Uninstall')
    requests = ['https://example.org/office/*']
  }
  // A plugin of others that draws itself.
  await page.route('https://raw.githubusercontent.com/org/clock/v1/*', route => route.fulfill({ body: readFileSync('src/extensions/clock.' + (route.request().url().endsWith('.wasm') ? 'wasm' : 'json')) }))
  await page.getByLabel('GitHub source').fill('org/clock@v1')
  await click('Review from GitHub')
  await page.getByText('It draws itself in the office and asks nothing from the internet.').waitFor()
  await click('Approve and place')
  await page.mouse.move(485, 445)
  await page.waitForFunction(() => window.office.scene.placing?.board.visible)
  await page.mouse.click(485, 445)
  await page.waitForFunction(() => [...window.office.scene.boards].filter(b => b.getObjectByName('display')?.children.length > 5).length === 2)
})
