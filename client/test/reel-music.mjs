// Makes the music of the show reel, 20 bars of 2.4 seconds: node test/reel-music.mjs FILE.wav
import { writeFileSync } from 'node:fs'
const RATE = 48000, BEAT = 0.6, BAR = 2.4, BARS = 20, N = Math.round((BARS * BAR + 0.2) * RATE)
const [left, right] = [new Float64Array(N), new Float64Array(N)]
const hz = (note) => 440 * 2 ** ((note - 69) / 12)
let seed = 7; const noise = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 31) - 1
function play(at, seconds, loud, side, wave) {
  const from = Math.round(at * RATE)
  for (let i = 0; i < seconds * RATE && from + i < N; i++) { const v = wave(i / RATE) * loud; left[from + i] += v * (1 - Math.max(0, side)); right[from + i] += v * (1 + Math.min(0, side)) }
}
const sin = (f, t) => Math.sin(2 * Math.PI * f * t)
const marimba = (at, note, loud, side = 0) => { const f = hz(note); play(at, 1.1, loud, side, (t) => Math.min(1, t * 400) * (sin(f, t) * Math.exp(-t * 5) + 0.35 * sin(f * 3.93, t) * Math.exp(-t * 16) + 0.12 * sin(f * 9.2, t) * Math.exp(-t * 40))) }
const bass = (at, note, long, loud) => { const f = hz(note); play(at, long, loud, 0, (t) => Math.min(1, t * 120) * Math.min(1, (long - t) * 30) * (sin(f, t) + 0.35 * sin(f * 2, t) + 0.12 * sin(f * 3, t)) * Math.exp(-t * 1.8)) }
const pad = (at, notes, loud) => notes.forEach((n, i) => { const f = hz(n); play(at, BAR + 0.3, loud, i - 1 ? 0.35 : -0.35, (t) => Math.min(1, t / 0.5) * Math.min(1, (BAR + 0.3 - t) / 0.3) * (sin(f * 1.002, t) + sin(f * 0.998, t) + 0.3 * sin(f * 2, t))) })
const kick = (at, loud) => play(at, 0.28, loud, 0, (t) => Math.sin(2 * Math.PI * (48 * t + 3.2 * (1 - Math.exp(-t * 32)))) * Math.exp(-t * 13))
const shaker = (at, loud, side) => { let low = 0; play(at, 0.07, loud, side, (t) => { const n = noise(); low += (n - low) * 0.45; return (n - low) * Math.min(1, t * 200) * Math.exp(-t * 55) }) }
const clap = (at, loud) => { let low = 0, band = 0; play(at, 0.2, loud, 0.1, (t) => { const n = noise(); low += (n - low) * 0.3; band += (low - band) * 0.08; return (low - band) * (Math.exp(-t * 26) + (t < 0.03 ? Math.exp(-(t % 0.011) * 300) : 0)) }) }

const CHORDS = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]] // C, a, F, G
const TUNES = [ // one number for each half beat: how far over middle C, or nothing
  [[16, , 19, , 24, , 19, 16], [12, , 16, , 21, , 16, ,], [17, , 21, , 24, 21, 17, ,], [19, , 14, , 23, , 19, ,]],
  [[24, 19, 16, 19, 24, , 28, ,], [24, 21, 16, 21, 24, , 28, ,], [29, , 28, , 24, , 21, ,], [26, , 23, , 19, 21, 23, ,]],
]
for (let bar = 0; bar < BARS; bar++) {
  const at = bar * BAR, chord = CHORDS[bar % 4], last = bar === BARS - 1, busy = bar >= 2 && bar < BARS - 1
  if (last) { // ends at home
    [48, 60, 64, 67, 72, 76].forEach((n, i) => marimba(at + i * 0.07, n, 0.2, (i - 3) / 6)); bass(at, 36, 2.2, 0.3); pad(at, CHORDS[0], 0.022); kick(at, 0.5); continue
  }
  pad(at, chord, bar < 2 ? 0.03 : 0.022)
  const tune = TUNES[bar >= 8 && bar % 8 < 4 || bar >= 16 ? 1 : 0][bar % 4]
  for (let i = 0; i < 8; i++) {
    if (tune[i] !== undefined) marimba(at + i * BEAT / 2, 60 + tune[i], 0.17, i % 2 ? 0.25 : -0.15)
    if (busy) marimba(at + i * BEAT / 2, chord[[0, 2, 1, 2][i % 4]], 0.07, i % 2 ? -0.45 : 0.45)
    if (busy) { shaker(at + i * BEAT / 2, i % 2 ? 0.11 : 0.06, 0.3); shaker(at + i * BEAT / 2 + BEAT / 4, 0.035, -0.3) }
  }
  if (busy) {
    const root = chord[0] - 24 + (chord[0] < 55 ? 12 : 0); [[0, 1], [1.5, 0.45], [2, 0.9], [3.5, 0.45]].forEach(([b, l], i) => bass(at + b * BEAT, root + (i === 3 ? 7 : 0), l * BEAT, 0.3))
    for (const b of bar >= 4 ? [0, 1, 2, 3] : [0, 2]) kick(at + b * BEAT, 0.5)
    if (bar >= 4) { clap(at + BEAT, 0.5); clap(at + 3 * BEAT, 0.5) }
  }
}
// A small room around it
for (const [side, delays] of [[left, [0.0297, 0.0411, 0.0737]], [right, [0.0331, 0.0453, 0.0691]]]) {
  const wet = new Float64Array(N)
  for (const d of delays) { const n = Math.round(d * RATE), line = new Float64Array(N); for (let i = n; i < N; i++) { line[i] = side[i - n] + line[i - n] * 0.68; wet[i] += line[i] } }
  for (let i = 0; i < N; i++) side[i] += wet[i] * 0.055
}
let most = 0; for (let i = 0; i < N; i++) most = Math.max(most, Math.abs(left[i]), Math.abs(right[i]))
const data = Buffer.alloc(44 + N * 4); data.write('RIFF', 0); data.writeUInt32LE(36 + N * 4, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22); data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * 4, 28); data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(N * 4, 40)
for (let i = 0; i < N; i++) for (const [k, side] of [left, right].entries()) data.writeInt16LE(Math.round(Math.tanh(side[i] / most * 1.5) / Math.tanh(1.5) * 29000), 44 + i * 4 + k * 2)
writeFileSync(process.argv[2], data)
