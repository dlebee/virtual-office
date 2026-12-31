import workerSource from './worker.js?raw'
import builtIn from './office.json'
import bundled from './plugin.wasm?url'
import clock from './clock.json'
import clockModule from './clock.wasm?url'

export type Package = typeof builtIn & { source: string; bytes: string }
export const github = /^(?!.*\.\.)[\w-]+\/[\w.-]+@[\w.-]+$/
export const example = 'pocket-gecko'
export const worldClock = 'world-clock'
/** The boards that come with the app. */
export const ours: Record<string, Omit<Package, 'source' | 'bytes'>> = { [example]: builtIn, [worldClock]: clock }

async function download(url: string, limit: number, signal: AbortSignal) {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
  })
  if (!response.ok || !response.body) throw Error(response.status === 429 ? 'Rate limited. Try again later.' : 'Request failed (' + response.status + ').')
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) return new Blob(chunks).arrayBuffer()
    if ((size += value.length) > limit) {
      void reader.cancel()
      throw Error('Response too large.')
    }
    chunks.push(value)
  }
}

const json = (bytes: ArrayBuffer) => JSON.parse(new TextDecoder().decode(bytes))

// Each * matches one encoded value. A wildcard cannot cross a path or query boundary.
export function permits(pattern: string, url: string) {
  const escaped = pattern.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp('^' + escaped.join('[^/?#&=\\\\]+') + '$').test(url)
}

// Keep origins literal and wildcards confined to whole path segments or query values.
function allowedPattern(pattern: unknown) {
  if (typeof pattern !== 'string' || pattern.length > 300) return false
  if (!/^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,}\/[-a-zA-Z0-9_./?&=*]+$/.test(pattern)) return false
  const url = new URL(pattern)
  return url.href === pattern && !url.hostname.endsWith('.localhost') &&
    pattern.split(/[/?&=]/).every(part => !part.includes('*') || part === '*')
}

export function broker(approved: Package, signal: AbortSignal) {
  return async (url: string) => {
    if (!approved.requests.some(pattern => permits(pattern, url)) || new URL(url).href !== url) throw Error('Request not approved.')
    return json(await download(url, 2_000_000, signal))
  }
}

export async function review(source: string, signal: AbortSignal): Promise<Package> {
  if (!ours[source] && (!github.test(source) || source.length > 180)) throw Error('Use owner/repo@tag.')
  const root = 'https://raw.githubusercontent.com/' + source.replace('@', '/') + '/'
  const manifest = ours[source] ?? json(await download(root + 'office.json', 4096, signal))
  const market = manifest.api === builtIn.api
  if ((!market && !['board/1', 'drawing/1'].includes(manifest.api)) || typeof manifest.name !== 'string' || !/^[\w .-]{1,32}$/.test(manifest.name)
    || !Array.isArray(manifest.requests) || manifest.requests.length > 10 || !manifest.requests.every((p: string) => market ? builtIn.requests.includes(p) : allowedPattern(p))) {
    throw Error('Unsupported board or request pattern.')
  }
  const data = await download(source === example ? bundled : source === worldClock ? clockModule : root + 'plugin.wasm', 32768, signal)
  const bytes = btoa(String.fromCharCode(...new Uint8Array(data)))
  const pkg = { ...manifest, source, bytes }
  await run(pkg, { check: true }, signal)
  return pkg
}

export function calculate(pkg: Package, pairs: number[][], signal: AbortSignal) {
  return run<number[]>(pkg, { pairs }, signal)
}

export async function render(pkg: Package, tokens: string[], signal: AbortSignal) {
  const url = await run<string>(pkg, { method: 'request', input: JSON.stringify(tokens) }, signal)
  const input = url ? JSON.stringify(await broker(pkg, signal)(url)) : ''
  const text = await run<string>(pkg, { method: 'render', input }, signal)
  return text.split('\n').slice(0, 4).map(line => line.slice(0, 80))
}

/** What a plugin draws from what the office tells it. A tab is between the values, so none can be in them. */
export function draw(pkg: Package, told: (string | number)[][], signal: AbortSignal) {
  return run<string>(pkg, { input: told.map(line => line.map(v => String(v).replace(/[\t\n]/g, ' ')).join('\t')).join('\n') }, signal)
}

async function run<T>(pkg: Package, args: object, signal: AbortSignal): Promise<T> {
  const data = Uint8Array.from(atob(pkg.bytes), c => c.charCodeAt(0))
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), b => b.toString(16).padStart(2, '0')).join('')
  if (hash !== pkg.sha256) throw Error('Plugin checksum mismatch.')
  signal.throwIfAborted()
  // Serve the same classic worker from memory in Vite and embedded WebKit.
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
  let worker: Worker
  try { worker = new Worker(url) }
  catch (error) { URL.revokeObjectURL(url); throw error }

  const timeout = AbortSignal.any([signal, AbortSignal.timeout(2500)])
  try {
    return await new Promise<T>((resolve, reject) => {
      timeout.onabort = () => reject(Error('Plugin stopped or timed out.'))
      worker.onerror = event => reject(Error('Board worker failed to start. ' + (event.message || 'Reload the office and try again.')))
      worker.onmessage = e => e.data !== null ? resolve(e.data) : reject(Error('Invalid board module.'))
      worker.postMessage({ data, api: pkg.api, ...args })
    })
  } finally {
    timeout.onabort = null
    worker.terminate()
    URL.revokeObjectURL(url)
  }
}
