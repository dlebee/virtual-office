// Nothing leaves this computer readable, also when the key does not reach the worker that encrypts, as could happen after
// an update of LiveKit. Ben's app does not decrypt here, so what he can play was never encrypted.
import assert from 'node:assert/strict'
import { go, join_, media, startApp, startOffice, step, test, until, wait } from './setup.mjs'

const sent = (app, office) => app.run(office, async () => {
  const out = { encoded: 0, bytes: 0 }
  for (const pub of window.office.call.room?.localParticipant.trackPublications.values() ?? []) {
    for (const s of (await pub.track?.sender?.getStats())?.values() ?? []) {
      if (s.type !== 'outbound-rtp') continue
      out.encoded += s.framesEncoded ?? 0
      out.bytes += s.bytesSent
    }
  }
  return out
})

/** How much of what arrives is the 440 Hz tone that Ana sends: near 1 when Ben can hear it, near 0 for noise. */
const tone = (app, office) => app.run(office, async () => {
  const pubs = [...window.office.call.room.remoteParticipants.values()].flatMap((p) => [...p.trackPublications.values()])
  const track = pubs.find((p) => p.kind === 'audio')?.track?.mediaStreamTrack
  if (!track) return null
  const context = new AudioContext()
  const ear = Object.assign(context.createAnalyser(), { fftSize: 8192, smoothingTimeConstant: 0 })
  context.createMediaStreamSource(new MediaStream([track])).connect(ear)
  const bins = new Float32Array(ear.frequencyBinCount)
  let [near, all] = [0, 0]
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 300))
    ear.getFloatFrequencyData(bins)
    bins.forEach((db, bin) => {
      const power = db > -200 ? 10 ** (db / 10) : 0
      all += power
      if (Math.abs(bin * context.sampleRate / 8192 - 440) < 30) near += power
    })
  }
  await context.close()
  return all ? near / all : null
})

await test(240, async () => {
  const north = await startOffice('North', 'the north password', 8400)
  const [ana, ben] = [await startApp('Ana', 8430), await startApp('Ben', 8431)]
  const [a, b] = [await join_(ana, north, 'Ana'), await join_(ben, north, 'Ben')]
  await ben.run(b, () => { Object.defineProperty(RTCRtpReceiver.prototype, 'transform', { set() {}, get: () => null }) })
  await ana.run(a, () => {
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, ...rest) {
      if (message?.kind === 'setKey') {
        window.keys = (window.keys ?? 0) + 1
        if (window.breaks === 'the key is lost') return
        if (window.breaks === 'the key has another place') message = { ...message, data: { ...message.data, key: undefined, material: message.data.key } }
        if (window.breaks === 'the message has another name') message = { ...message, kind: 'setKeyMaterial' }
      }
      post.call(this, message, ...rest)
    }
    const { set, get } = Object.getOwnPropertyDescriptor(RTCRtpSender.prototype, 'transform')
    Object.defineProperty(RTCRtpSender.prototype, 'transform', { get, set(value) { if (window.breaks !== 'nothing is encrypted') set.call(this, value) } })
  })

  for (const breaks of ['nothing is encrypted', 'the key is lost', 'the key has another place', 'the message has another name', 'all is well']) {
    await ana.run(a, (breaks) => { window.breaks = breaks; window.keys = 0 }, breaks)
    await go(ben, b, 'hall/spot-1')
    await go(ana, a, 'hall/spot-1')
    await until('Ana sends', async () => (await sent(ana, a)).encoded > 20)
    await wait(10_000)
    // The video server tells nobody about a track until something of it arrives, so Ben may have none.
    const [out, [heard = { frames: 0, energy: 0 }], keys] = [await sent(ana, a), await media(ben, b), await ana.run(a, () => window.keys)]
    const share = await tone(ben, b)
    const result = `${out.encoded} pictures made, ${out.bytes} bytes sent; Ben has ${heard.tracks ?? 0} tracks, decoded ${heard.frames} pictures, sound ${heard.energy.toFixed(2)}, of it Ana's tone ${share?.toFixed(3) ?? 'nothing'}`
    assert.ok(out.encoded > 50 && keys > 0, `the test does not test: ${result}, ${keys} keys`)
    if (breaks === 'nothing is encrypted') assert.ok(heard.frames > 50 && share > 0.8, `Ben would not notice: ${result}`)
    // Encrypted sound can still be played, as noise.
    else if (breaks === 'all is well') assert.ok(heard.frames === 0 && share < 0.1 && out.bytes > 0, `${breaks}: ${result}`)
    else assert.deepEqual([heard.frames, heard.energy, out.bytes], [0, 0, 0], `${breaks}: ${result}`)
    step(`${breaks}: ${result}`)
    for (const [app, office] of [[ana, a], [ben, b]]) {
      await app.run(office, () => [...document.querySelectorAll('button')].find((x) => /Leave the meeting/.test(x.textContent + x.ariaLabel)).click())
      await until('the call ends', () => app.run(office, () => !window.office.call.room))
    }
  }
})
