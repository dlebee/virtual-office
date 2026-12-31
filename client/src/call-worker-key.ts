// WebKit asks for a key in the keychain to send a CryptoKey to a worker. So the bytes come here, and become a key here.
let queue = Promise.resolve()
addEventListener('message', (event) => {
  if (!event.isTrusted) return // one of ours, for LiveKit
  event.stopImmediatePropagation()
  queue = queue.then(async () => {
    const { data } = event
    // The same as createKeyMaterialFromString() of LiveKit.
    if (data.kind === 'setKey') data.data.key = await crypto.subtle.importKey('raw', data.data.key, 'PBKDF2', false, ['deriveBits', 'deriveKey'])
    dispatchEvent(new MessageEvent('message', { data }))
  }).catch(console.error)
})
