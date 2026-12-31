import { broker, calculate, type Package } from './host'

// Prices like in dlebee/price-monitor: what a coin costs on an exchange and on a DEX, in one chart on one scale.
const cg = 'https://api.coingecko.com/api/v3/'
const gecko = 'https://api.geckoterminal.com/api/v2/networks/'
const kraken = 'https://api.kraken.com/0/public/'
const penguin = 'https://dex.creditcoin.org/graphql'
const [MINUTE, HOUR] = [60_000, 3_600_000]

const networks: Record<string, string> = { ethereum: 'eth', 'binance-smart-chain': 'bsc', 'polygon-pos': 'polygon_pos', 'arbitrum-one': 'arbitrum', base: 'base', solana: 'solana', 'optimistic-ethereum': 'optimism', avalanche: 'avax' }
type Get = ReturnType<typeof broker>
type Coin = { id: string; symbol: string; name: string }
type Ticker = { market: { identifier: string }; coin_id: string; base: string; target: string }
type Pool = { attributes: { address: string; volume_usd?: { h24?: string } }; relationships: Record<string, { data: { id: string } }> }
type Point = { at: number; price: number }
/** The past prices, oldest first, and the one now. */
type Market = { name: string; history: Point[]; price: number }
/** Both lines have a price for every hour, and end with the one now. */
export type Move = { change?: number; low: number; high: number; cex?: number[]; dex?: number[] }
export type Row = { id: string; symbol: string; name: string; price?: number; cex?: string; dex?: { name: string; price: number; gap?: number }; day?: Move; week?: Move; error?: string }

// The coins of the price monitor, with pools that are traded and in dollars. Others are looked up; see lookUp.
const known: Record<string, { symbol: string; name: string; pair: string; pool: string; venue: string }> = {
  'creditcoin-2': { symbol: 'CTC', name: 'Creditcoin', pair: 'CTCUSD', pool: 'creditcoin/0x6fdfe890a4ef4aa3214745febb89074aa085f182', venue: 'PenguinSwap' },
  bitcoin: { symbol: 'BTC', name: 'Bitcoin', pair: 'XXBTZUSD', pool: 'eth/0x56534741cd8b152df6d48adf7ac51f75169a83b2', venue: 'Uniswap, WBTC' },
  ethereum: { symbol: 'ETH', name: 'Ethereum', pair: 'XETHZUSD', pool: 'eth/0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640', venue: 'Uniswap' },
  'spacecoin-2': { symbol: 'SPACE', name: 'Spacecoin', pair: 'SPACEUSD', pool: 'bsc/0x2feb1d95d9c23134e33e7a587bd38cdbeb99802243d9217149a4eb0903f9a7ee', venue: 'PancakeSwap' },
  bittensor: { symbol: 'TAO', name: 'Bittensor', pair: 'TAOUSD', pool: 'eth/0xf763bb342eb3d23c02ccb86312422fe0c1c17e94', venue: 'Uniswap, wTAO' },
}
const tickers = kraken + 'Ticker?pair=' + Object.values(known).map((c) => c.pair).join()

const valid = (s: string) => /^[a-z0-9_-]+$/i.test(s)
export async function search(get: Get, query: string): Promise<Coin[]> {
  const { coins } = await get(cg + 'search?query=' + encodeURIComponent(query))
  return coins.filter((c: Coin) => valid(c.id)).slice(0, 8)
}

// Every answer is used for a while, by all coins and boards. When a source fails, the last answer stays a bit longer.
const kept = new Map<string, { value?: any; at: number; old?: boolean; asking?: Promise<any> }>()
/** Ask everything again the next time. */
export const forget = () => kept.forEach((entry) => { entry.old = true })
function ask(get: Get, url: string, fresh: number, atMost = 15 * MINUTE): Promise<any> {
  const entry = kept.get(url) ?? { at: 0 }
  kept.set(url, entry)
  if (entry.asking) return entry.asking.catch(() => ask(get, url, fresh, atMost)) // it may only have failed because the other board was closed
  if (entry.value && !entry.old && Date.now() - entry.at < fresh) return Promise.resolve(entry.value)
  const asking = get(url).then(
    (value) => {
      if (value?.error?.length || value?.errors?.length) throw Error('The source is busy.') // Kraken and PenguinSwap say so in a good answer
      Object.assign(entry, { value, at: Date.now(), old: false })
      return value
    },
  ).catch(
    (error) => { if (entry.value && Date.now() - entry.at < atMost) return entry.value; throw error },
  ).finally(() => { if (entry.asking === asking) entry.asking = undefined })
  return entry.asking = asking
}

/** Of hourly candles: when each began, in seconds, and its last price. That one counts from the end of the hour. */
function market(name: string, candles: [unknown, unknown][], price?: number): Market {
  const now = Date.now()
  const history = candles.map(([start, close]) => ({ at: Math.min(Number(start) * 1000 + HOUR, now), price: Number(close) }))
    .filter((p) => p.price > 0 && Number.isFinite(p.at)).sort((a, b) => a.at - b.at)
  if (!history.length) throw Error(name + ' has no prices.')
  return { name, history, price: price && price > 0 ? price : history.at(-1)!.price }
}

async function onKraken(get: Get, pair: string, all = kraken + 'Ticker?pair=' + pair) {
  const of = (answer: any) => {
    return answer.result[pair] ?? answer.result[Object.keys(answer.result).find((key) => key !== 'last')!]
  }
  const [now, hours] = await Promise.all([ask(get, all, MINUTE * 0.9), ask(get, kraken + 'OHLC?interval=60&pair=' + pair, 10 * MINUTE, HOUR)])
  const { a: [sell], b: [buy] } = of(now)
  return market('Kraken', of(hours).map((c: unknown[]) => [c[0], c[4]]), (Number(sell) + Number(buy)) / 2) // the last trade can be long ago
}

// In the pool's own stablecoin where we know the pool: the dollars of GeckoTerminal have been far off for some.
async function inPool(get: Get, name: string, pool: string, currency = 'token', side = 'base') {
  const [network, address] = pool.split('/')
  if (network === 'creditcoin') {
    const query = 'query($id: String!) { poolHourDatas(first: 180, where: {pool: {id: {eq: $id}}}, order: [{timestamp: DESC}]) { nodes { timestamp token0PriceInToken1 } } }'
    const answer = await ask(get, penguin + '?query=' + encodeURIComponent(query) + '&variables=' + encodeURIComponent(JSON.stringify({ id: address })), 3 * MINUTE)
    return market(name, answer.data.poolHourDatas.nodes.map((n: any) => [n.timestamp, n.token0PriceInToken1]))
  }
  const answer = await ask(get, `${gecko}${network}/pools/${address}/ohlcv/hour?limit=180&currency=${currency}&token=${side}`, 3 * MINUTE)
  return market(name, answer.data.attributes.ohlcv_list.map((c: number[]) => [c[0], c[4]]))
}

/** The pool where a token is traded the most, on whatever chain. */
async function busiestPool(get: Get, platforms: Record<string, string>) {
  const chains = Object.keys(platforms).filter((p) => Object.hasOwn(networks, p) && platforms[p] && valid(platforms[p])).slice(0, 3)
  const found = await Promise.all(chains.map(async (chain) => {
    const [network, address] = [networks[chain], platforms[chain]]
    const pools: Pool[] = (await ask(get, `${gecko}${network}/tokens/${address}/pools`, HOUR, 24 * HOUR).catch(() => ({ data: [] }))).data
    const is = (id: string) => (network === 'solana' ? id === network + '_' + address : id.toLowerCase() === network + '_' + address.toLowerCase())
    return pools.flatMap(({ attributes, relationships: r }) => {
      const side = is(r.base_token.data.id) ? 'base' : is(r.quote_token.data.id) ? 'quote' : ''
      return side && valid(attributes.address) ? [{ name: r.dex.data.id + ' · ' + network, pool: network + '/' + attributes.address, side, traded: Number(attributes.volume_usd?.h24) || 0 }] : []
    })
  }))
  return found.flat().sort((a, b) => b.traded - a.traded)[0]
}

async function onExchange(get: Get, id: string, list: Ticker[]) {
  const base = (venue: string, quote: string) => list.find((t) => t.coin_id === id && t.market.identifier === venue && t.target === quote && /^[A-Z0-9]+$/.test(t.base))?.base
  const [atKraken, atCoinbase, atOkx] = [base('kraken', 'USD'), base('gdax', 'USD'), base('okex', 'USDT')]
  if (atKraken) return onKraken(get, atKraken + 'USD')
  if (atCoinbase) return market('Coinbase', (await ask(get, 'https://api.exchange.coinbase.com/products/' + atCoinbase + '-USD/candles?granularity=3600', MINUTE)).map((c: number[]) => [c[0], c[4]]))
  if (atOkx) return market('OKX, USDT', (await ask(get, 'https://www.okx.com/api/v5/market/candles?instId=' + atOkx + '-USDT&bar=1H&limit=180', MINUTE)).data.map((c: string[]) => [Number(c[0]) / 1000, c[4]]))
}

async function lookUp(get: Get, id: string) {
  const coin = await ask(get, cg + 'coins/' + id + '?localization=false&market_data=true&community_data=false&developer_data=false', 15 * MINUTE, 24 * HOUR)
  return {
    symbol: coin.symbol.toUpperCase() as string, name: (coin.name ?? id) as string, price: coin.market_data?.current_price?.usd as number | undefined,
    cex: onExchange(get, id, coin.tickers ?? []),
    dex: busiestPool(get, coin.platforms ?? {}).then((p) => p && inPool(get, p.name, p.pool, 'usd', p.side)),
  }
}

/** The price at every full hour since `start`, and the one now. In between it holds, as in a pool where nobody trades. */
function sample({ history, price }: Market, start: number, now: number) {
  const line: number[] = []
  let i = -1
  for (let at = start; at < now; at += HOUR) {
    while (i + 1 < history.length && history[i + 1].at <= at) i++
    if (i < 0) return // it did not exist yet
    line.push(history[i].price)
  }
  return [...line, price]
}

function moveOver(hours: number, cex?: Market, dex?: Market): Move | undefined {
  const now = Date.now()
  const [c, d] = [cex, dex].map((m) => m && sample(m, now - hours * HOUR, now))
  if (!c && !d) return
  const main = c ?? d!
  return { low: Math.min(...main), high: Math.max(...main), cex: c, dex: d }
}

export async function prices(pkg: Package, id: string, signal: AbortSignal): Promise<Row> {
  const row: Row = { id, symbol: id, name: '' }
  try {
    const get = broker(pkg, signal)
    const coin = known[id]
    const from = coin ? { ...coin, price: undefined, cex: onKraken(get, coin.pair, tickers), dex: inPool(get, coin.venue, coin.pool) } : await lookUp(get, id)
    Object.assign(row, { symbol: from.symbol, name: from.name })
    const [cex, dex] = await Promise.all([from.cex, from.dex].map((m) => m.catch(() => undefined)))
    if (!cex && !dex && !from.price) throw Error('No prices at the moment.')
    row.price = cex?.price ?? dex?.price ?? from.price
    row.cex = cex?.name
    row.dex = dex && { name: dex.name, price: dex.price }
    row.day = moveOver(24, cex, dex)
    row.week = moveOver(168, cex, dex)
    // The module works out every percentage: how the price moved, and how far the DEX is from the exchange.
    const pairs: [number, number, (n: number) => void][] = []
    for (const move of [row.day, row.week]) if (move) {
      const line = move.cex ?? move.dex!
      pairs.push([line.at(-1)!, line[0], (n) => { move.change = n }])
    }
    if (cex && row.dex) pairs.push([row.dex.price, cex.price, (n) => { row.dex!.gap = n }])
    const values = await calculate(pkg, pairs.map(([now, then]) => [now, then]), signal)
    pairs.forEach(([, , set], i) => set(values[i]))
  } catch (e) { row.error = (e as Error).message }
  return row
}

const plain = (n: number) => { const s = Math.abs(n).toFixed(1); return s === '0.0' ? s : (n > 0 ? '+' : '-') + s }
export const signed = (n?: number) => (n == null ? '—' : plain(n) + '%')
export const moved = (n?: number) => (n == null ? '—' : (n >= 0 ? '▲ ' : '▼ ') + Math.abs(n).toFixed(1) + '%')
export const dollars = (n?: number) => (n == null ? '—' : '$' + n.toLocaleString('en-US', n >= 10000 ? { maximumFractionDigits: 0 } : n >= 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { minimumSignificantDigits: 4, maximumSignificantDigits: 4 }))
export const changeColor = (n?: number) => (n == null ? '#737865' : n < 0 ? '#b0463a' : '#137350')
export const lineColors = { cex: '#1257d6', dex: '#ff9d2e' } // the DEX is drawn wider, below the exchange, so both show where they are the same

/** Both lines of a chart, in one scale so they can be compared. */
export function lines(move: Move, width: number, height: number) {
  const all = [...move.cex ?? [], ...move.dex ?? []]
  const low = Math.min(...all), range = Math.max(...all) - low
  const path = (line?: number[]) => line?.map((p, i) => (i ? 'L' : 'M') + (i / (line.length - 1) * width).toFixed(1) + ' ' + (range ? height - (p - low) / range * height : height / 2).toFixed(1)).join('') ?? ''
  return { cex: path(move.cex), dex: path(move.dex) }
}
