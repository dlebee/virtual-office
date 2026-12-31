// Modules get at most one fixed-size memory. No tables, start functions or host calls.
self.onmessage = async ({ data: { data, api, check, method, input, pairs } }) => {
  try {
    for (let i = 8; i < data.length;) {
      if (![0, 1, 2, 3, 6, 7, 10, 11, 12].includes(data[i++])) throw Error()
      let length = 0
      for (let shift = 0; ; shift += 7) {
        if (shift > 28 || i >= data.length) throw Error()
        const byte = data[i++]
        length += (byte & 127) * 2 ** shift
        if (!(byte & 128)) break
      }
      i += length
    }
    const module = await WebAssembly.compile(data)
    const imports = WebAssembly.Module.imports(module)
    if (api === 'board/1') {
      if (imports.length !== 1 || imports[0].kind !== 'memory' || imports[0].module !== 'office' || imports[0].name !== 'memory') throw Error()
      const memory = new WebAssembly.Memory({ initial: 32, maximum: 32 })
      const instance = await WebAssembly.instantiate(module, { office: { memory } })
      const { request, render } = instance.exports
      if (typeof request !== 'function' || typeof render !== 'function') throw Error()
      if (check) return self.postMessage(true)
      const bytes = new TextEncoder().encode(input)
      new Uint8Array(memory.buffer).set(bytes)
      const size = (method === 'request' ? request : render)(bytes.length)
      if (!Number.isInteger(size) || size < 0 || size > 1024) throw Error()
      return self.postMessage(new TextDecoder('utf8', { fatal: true }).decode(new Uint8Array(memory.buffer, 0, size)))
    }
    if (imports.length) throw Error()
    const instance = await WebAssembly.instantiate(module, {})
    const change = instance.exports[api === 'clock/1' ? 'minute' : 'change']
    if (typeof change !== 'function') throw Error()
    if (check) return self.postMessage(true)
    const values = pairs.map(([now, then]) => change(now, then))
    if (!values.every(Number.isFinite)) throw Error()
    self.postMessage(values)
  } catch { self.postMessage(null) }
}
