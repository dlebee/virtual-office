import { broker, calculate, type Package } from './host'

const cg = 'https://api.coingecko.com/api/v3/'
const networks: Record<string, string> = { ethereum: 'eth', 'binance-smart-chain': 'bsc', 'polygon-pos': 'polygon_pos', 'arbitrum-one': 'arbitrum', base: 'base', solana: 'solana', 'optimistic-ethereum': 'optimism', avalanche: 'avax' }
type Get = ReturnType<typeof broker>
type Coin = { id: string; symbol: string; name: string }
type Ticker = { market: { identifier: string }; coin_id: string; base: string; target: string }
type Pool = { attributes: { address: string }; relationships: Record<string, { data: { id: string } }> }
type Venue = { name: string; history?: number[]; day?: number; week?: number }
export type Row = { id: string; symbol: string; price?: number; dex: Venue; cex: Venue; error?: string }
const valid = (s: string) => /^[a-z0-9_-]+$/i.test(s)
export async function search(get: Get, query: string): Promise<Coin[]> {
  const { coins } = await get(cg + 'search?query=' + encodeURIComponent(query))
  return coins.filter((c: Coin) => valid(c.id)).slice(0, 8)
}

async function decentralized(get: Get, platforms: Record<string, string>, primary: string) {
  const chain = [primary, ...Object.keys(platforms)].find(p => Object.hasOwn(networks, p) && platforms[p] && valid(platforms[p]))
  if (!chain) return
  const network = networks[chain]
  const root = 'https://api.geckoterminal.com/api/v2/networks/' + network
  const address = platforms[chain]
  const pools: Pool[] = (await get(root + '/tokens/' + address + '/pools')).data
  const match = (id: string) => network === 'solana' ? id === network + '_' + address : id.toLowerCase() === network + '_' + address.toLowerCase()
  for (const { attributes, relationships: r } of pools) {
    const side = match(r.base_token.data.id) ? 'base' : match(r.quote_token.data.id) ? 'quote' : ''
    if (!side || !valid(attributes.address)) continue
    const result = await get(root + '/pools/' + attributes.address + '/ohlcv/hour?limit=180&currency=usd&token=' + side)
    return { name: r.dex.data.id + ' · ' + network + ' USD', candles: result.data.attributes.ohlcv_list }
  }
}

async function centralized(get: Get, id: string, tickers: Ticker[]) {
  const pair = (venue: string, quote: string) => tickers.find(t => t.coin_id === id && t.market.identifier === venue && t.target === quote && /^[A-Z0-9]+$/.test(t.base))
  const usd = pair('gdax', 'USD')
  if (usd) return { name: 'Coinbase USD', candles: await get('https://api.exchange.coinbase.com/products/' + usd.base + '-USD/candles?granularity=3600') }
  const usdt = pair('okex', 'USDT')
  if (!usdt) return
  const result = await get('https://www.okx.com/api/v5/market/candles?instId=' + usdt.base + '-USDT&bar=1H&limit=180')
  return { name: 'OKX USDT', candles: result.data.map((c: string[]) => [Number(c[0]) / 1000, ...c.slice(1)]) }
}

export async function prices(pkg: Package, id: string, signal: AbortSignal): Promise<Row> {
  const row: Row = { id, symbol: id, dex: { name: 'No pool' }, cex: { name: 'No pair' } }
  try {
    const get = broker(pkg, signal)
    const coin = await get(cg + 'coins/' + id + '?localization=false&market_data=true&community_data=false&developer_data=false')
    row.symbol = coin.symbol.toUpperCase()
    row.price = coin.market_data?.current_price?.usd
    const hour = Math.floor(Date.now() / 3600000) - 1
    const pairs: number[][] = []
    const fields: [Venue, 'day' | 'week'][] = []
    async function read(venue: Venue, request: Promise<{ name: string; candles: number[][] } | undefined>) {
      try {
        const data = await request
        if (!data) return
        venue.name = data.name
        const closes = new Map(data.candles.map(c => [Number(c[0]), Number(c[4])]))
        const close = (ago: number) => closes.get((hour - ago) * 3600) ?? NaN
        venue.history = Array.from({ length: 169 }, (_, i) => close(168 - i))
        const now = close(0)
        for (const [field, ago] of [['day', 24], ['week', 168]] as const) {
          const then = close(ago)
          if (now > 0 && then > 0) {
            pairs.push([now, then])
            fields.push([venue, field])
          }
        }
      } catch { venue.name = 'Unavailable' }
    }
    await Promise.all([read(row.dex, decentralized(get, coin.platforms, coin.asset_platform_id)), read(row.cex, centralized(get, id, coin.tickers))])
    const values = await calculate(pkg, pairs, signal)
    fields.forEach(([venue, field], i) => { venue[field] = values[i] })
  } catch (e) { row.error = (e as Error).message }
  return row
}

export const percent = (n?: number) => n == null ? '—' : (n > 0 ? '+' : '') + n.toFixed(2) + '%'
export const dollars = (n?: number) => n == null ? '—' : '$' + n.toLocaleString('en-US', { maximumSignificantDigits: 5 })

// Use the same hourly closes as the percentages. Missing hours break the line.
export function trend(venue: Venue, hours: 24 | 168) {
  const points = venue.history?.slice(-hours - 1) ?? []
  const valid = points.filter(n => n > 0 && Number.isFinite(n))
  if (valid.length < 2) return ''
  const low = Math.min(...valid), range = Math.max(...valid) - low
  let path = '', connected = false
  for (const [i, value] of points.entries()) {
    if (!(value > 0 && Number.isFinite(value))) { connected = false; continue }
    const y = range ? 37 - (value - low) / range * 34 : 20
    path += (connected ? 'L' : 'M') + (i * 180 / hours).toFixed(1) + ' ' + y.toFixed(1)
    connected = true
  }
  return path.includes('L') ? path : ''
}
export const changeColor = (n?: number) => n == null ? '#737865' : n < 0 ? '#b0463a' : '#137350'
