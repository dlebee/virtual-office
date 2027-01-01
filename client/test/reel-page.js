// Runs in the page of an office and films it, one picture at a time. `P` is src/plan.ts.
const [W, H, FPS, BAR] = [1920, 1080, 30, 2.4]
const C = { ink: '#1b2a41', gold: '#e0a93b', paper: '#faf7f0', wall: '#f3ecdc', soft: '#55617a' }
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x) }
const out = (x) => 1 - (1 - clamp(x)) ** 3
const back = (x) => { x = clamp(x) - 1; return 1 + 2.4 * x ** 3 + 1.4 * x * x }
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
const font = (size, weight = 800) => `${weight} ${size}px system-ui, sans-serif`
let clock = 0
const { scene, state } = window.office
const config = structuredClone(window.reelConfig)
const full = window.office.plan
const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H })
const g = canvas.getContext('2d', { alpha: false })
g.imageSmoothingQuality = 'high'
const picture = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i }
const logo = await picture(window.reelLogo)
const ui = window.reelUi && await picture(window.reelUi)

const LOOKS = ['nori', 'mika', 'otis', 'coder', 'astro', 'juno', 'pip', 'gus', 'doctor', 'chef', 'pilot', 'moss', 'builder', 'detective', 'ninja', 'firefighter', 'police']
const COLOR = { nori: 'e0a93b' }
let plan = full
const at = (who, p, pose = 'Idle', more = {}) => ({ id: who, avatar: more.avatar ?? who, color: COLOR[who] ?? '', x: p.x, z: p.z, facing: p.facing ?? 0, place: '', walked: false, pose, ...more })
const atDesk = (who, desk) => at(who, P.standing(plan, { at: null, spot: '', desk, seat: 0, area: P.areaOf?.(desk) ?? desk.split('/')[0] }), up.has(desk) ? 'Work' : 'SitWork', { desk })
const atSpot = (who, spot, seat) => at(who, P.seatAt(plan.spots.find((s) => s.id === spot), seat), 'Sit', { place: spot, spot })
const up = new Set()
const tick = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0) })
const names = { nori: 'Nori', mika: 'Mika', otis: 'Otis', coder: 'Coder', astro: 'Astro', juno: 'Juno', pip: 'Pip', gus: 'Gus', doctor: 'Doc', chef: 'Ana', pilot: 'Leo', moss: 'Ivy', builder: 'Max', detective: 'Sam', ninja: 'Kim', firefighter: 'Tom', police: 'Eva' }

function signs(cast) {
  const all = new Map()
  for (const d of plan.desks) { const who = cast.find((p) => p.desk === d.id); all.set(d.id, { text: who ? names[who.id] : 'free', free: !who }) }
  for (const s of plan.spots) { const who = cast.filter((p) => p.spot === s.id); all.set(s.id, { text: P.spotName(s) + (who.length ? '' : ' · empty'), free: true }) }
  for (const a of plan.areas) if (a.kind !== 'hall') all.set(a.id, { text: cast.filter((p) => (p.desk ?? p.spot ?? '').startsWith(a.id + '/')).map((p) => names[p.id]).join(', ') || ' ', free: true })
  scene.showSigns(all)
}
async function people(cast, fresh = true) {
  if (fresh) scene.showPeople([])
  scene.showPeople(cast)
  for (let i = 0; i < 400 && [...scene.robots.values()].some((r) => !r.mixer); i++) await new Promise((r) => setTimeout(r, 10))
  if (fresh) for (const p of cast) { const r = scene.robots.get(p.id); r.actsUntil = 0; r.root.rotation.y = p.facing; r.root.position.set(p.x, 0, p.z) }
  signs(cast)
}
const look = (from, to, fov = 36) => {
  scene.goal = undefined; scene.following = ''; scene.turning = false; scene.far = undefined
  if (scene.camera.fov !== fov) { scene.camera.fov = fov; scene.camera.updateProjectionMatrix() }
  scene.controls.target.set(...to); scene.camera.position.set(...from)
}
const above = (x, y, z) => { const v = scene.camera.position.clone().set(x, y, z).project(scene.camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H] }
const head = (id, more = 0) => { const { x, z } = scene.robots.get(id).root.position; return above(x, 2.1 + more, z) }

// What is drawn over it
function card(x, y, w, h, r, color) {
  g.save(); g.shadowColor = '#1b2a4133'; g.shadowBlur = 36; g.shadowOffsetY = 10; g.fillStyle = color
  g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); g.restore()
}
function caption(t, seconds, title, line, lift = 0) {
  const [a, b] = [back((t - 0.25) / 0.5), out((t - seconds + 0.3) / 0.3)]
  if (t < 0.25) return
  g.save(); g.globalAlpha = clamp((t - 0.25) / 0.2) * (1 - b); g.translate(0, (1 - a) * 70 + b * 30 - lift)
  g.font = font(68); const wide = g.measureText(title).width; g.font = font(34, 500); const w = Math.max(wide, g.measureText(line).width) + 104
  card(90, H - 290, w, 200, 44, C.paper)
  g.fillStyle = C.gold; g.beginPath(); g.roundRect(90 + 34, H - 250, 10, 120, 5); g.fill()
  g.textBaseline = 'alphabetic'; g.fillStyle = C.ink; g.font = font(68); g.fillText(title, 158, H - 200)
  g.fillStyle = C.soft; g.font = font(34, 500); g.fillText(line, 160, H - 142)
  g.restore()
}
function emoji(t, since, id, what, size = 84) {
  const age = t - since
  if (age < 0 || age > 1.7) return
  const [x, y] = head(id, 0.1 + age * 0.25); const s = size * back(age / 0.3) * (1 - out((age - 1.4) / 0.3))
  if (s < 1) return
  g.font = `${s}px "Apple Color Emoji"`; g.textAlign = 'center'; g.textBaseline = 'bottom'; g.fillText(what, x, y); g.textAlign = 'left'
}
function name(id, alpha = 1) {
  const [x, y] = head(id); g.save(); g.globalAlpha = alpha; g.font = font(24, 600); const w = g.measureText(names[id]).width + 30
  g.fillStyle = C.ink; g.beginPath(); g.roundRect(x - w / 2, y - 44, w, 40, 20); g.fill(); g.fillStyle = C.paper; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(names[id], x, y - 23); g.restore()
}
const act = (() => { let done; return { start() { done = new Set() }, at(t, when, id, move) { const k = `${when}${id}${move}`; if (t >= when && !done.has(k)) { done.add(k); scene.react(id, move) } } } })()
const once = (() => { let done; return { start() { done = new Set() }, async at(t, when, what) { if (t >= when && !done.has(when)) { done.add(when); await what() } } } })()

const everyone = () => [
  ...['nori', 'mika', 'otis', 'coder', 'astro'].map((w, i) => atDesk(w, `engineering/desk-${i + 1}`)), ...['juno', 'pip'].map((w, i) => atDesk(w, `design/desk-${i + 1}`)), ...['gus', 'doctor'].map((w, i) => atDesk(w, `support/desk-${i + 1}`)),
  ...['chef', 'pilot', 'moss', 'builder'].map((w, i) => atSpot(w, 'hall/spot-2', i)), ...['detective', 'ninja'].map((w, i) => atSpot(w, 'hall/spot-1', i)), ...[['firefighter', 0], ['police', 2]].map(([w, s]) => atSpot(w, 'common-1/spot-1', s)),
]
const hall = () => plan.areas.find((a) => a.kind === 'hall')
const spot = (id) => plan.spots.find((s) => s.id === id)
const ring = (who, r) => who.map((w, i) => { const a = Math.PI * 2 * i / who.length; const h = hall(); return at(w, { x: h.x + Math.sin(a) * r, z: h.z + Math.cos(a) * r, facing: a }) })

const SHOTS = {
  async welcome() {
    const h = hall().anchor
    await people([...everyone().filter((p) => p.id !== 'nori'), at('nori', { x: h.x + 2.5, z: h.z + 9, facing: 0.15 })])
    return { bars: 2, frame(t) {
      const e = ease((t - 1.1) / 3.5); const n = [h.x + 2.5, 1.1, h.z + 9]
      look(mix([n[0] + 0.5, 2.1, n[2] + 7.5], [h.x + 9, 34, h.z + 50], e), mix([n[0], 1.35, n[2]], [h.x + 4, 0, h.z + 4], e))
      act.at(t, 0.15, 'nori', 'Wave')
    }, over(t) { emoji(t, 0.3, 'nori', '👋', 130); caption(t - 1.9, 2.9, '3D Virtual Office', 'For teams that work apart.') } }
  },
  async desks() {
    up.clear(); scene.showDesks((d) => up.has(d)); const cast = everyone(); await people(cast)
    const d = plan.desks.filter((d) => d.id.startsWith('engineering/')); const x = (d[0].x + d[2].x) / 2, z = (d[0].z + d[3].z) / 2
    return { bars: 2, async frame(t) {
      const e = ease(t / 4.8); look([x - 7 + e * 12, 6.6 - e * 0.8, z + 15 - e * 2.5], [x - 1.2 + e * 1.2, 0, z + 2.2 - e * 1.5])
      await once.at(t, 1.2, async () => { up.add('engineering/desk-5'); scene.showDesks((d) => up.has(d)); scene.showPeople(everyone()) })
      act.at(t, 3, 'mika', 'Wave')
    }, over(t) { emoji(t, 3.1, 'mika', '👋'); caption(t, 4.8, 'A desk of your own', 'See who is in, and who is busy.') } }
  },
  async walk() {
    up.clear(); scene.showDesks(() => false); plan = full
    const s = spot('hall/spot-2'), h = hall().anchor
    const start = { x: h.x - 15, z: h.z + 2, facing: 1.5 }
    const cast = [...everyone().filter((p) => !['nori', 'builder'].includes(p.id)), at('nori', start)]
    await people(cast)
    let target = [start.x + 5, 1, start.z]
    return { bars: 2, async frame(t) {
      await once.at(t, 0.3, async () => { const c = [...everyone().filter((p) => !['nori', 'builder'].includes(p.id)), atSpot('nori', 'hall/spot-2', 3)]; scene.showPeople(c); const r = scene.robots.get('nori'); r.running = false })
      const r = scene.robots.get('nori'), p = r.root.position
      const e = ease(t / 4.8); target = mix(target, [p.x + (s.x - p.x) * 0.25, 0.9, p.z], t ? 0.08 : 1)
      look([target[0] - 3 + e * 3, 7.5 - e, target[2] + 15 - e * 2], target)
      act.at(t, 2.9, 'chef', 'Wave'); act.at(t, 3.1, 'moss', 'Wave')
    }, over(t) { name('nori', clamp(t * 4)); emoji(t, 3, 'chef', '👋'); caption(t, 4.8, 'Walk over', 'Just like in a real office.') } }
  },
  async meet() {
    const s = spot('hall/spot-2')
    await people([...everyone().filter((p) => !['nori', 'builder'].includes(p.id)), atSpot('nori', 'hall/spot-2', 3)])
    return { bars: 2, frame(t) {
      const a = -0.55 + ease(t / 4.8) * 1.0; look([s.x + Math.sin(a) * 10.5, 5.6, s.z + Math.cos(a) * 10.5], [s.x - 0.6, 0.35, s.z + 0.6])
      act.at(t, 0.3, 'nori', 'Nod'); act.at(t, 1.2, 'pilot', 'Laugh'); act.at(t, 2.1, 'chef', 'Clap'); act.at(t, 2.4, 'moss', 'Cheer'); act.at(t, 3.4, 'nori', 'Laugh')
    }, over(t) { emoji(t, 1.2, 'pilot', '😂'); emoji(t, 2.1, 'chef', '👏'); emoji(t, 2.5, 'moss', '🎉'); emoji(t, 3.4, 'nori', '❤️'); caption(t, 4.8, 'Sit down to meet', 'Your camera and microphone connect you there.') } }
  },
  async hop() {
    const s = spot('hall/spot-4') ?? spot('hall/spot-2'); const runners = ['nori', 'pip', 'astro']
    const y = (i) => s.z + (i - 1) * 1.9
    await people([...everyone().filter((p) => !runners.includes(p.id) && p.spot !== s.id), ...runners.map((w, i) => at(w, { x: s.x - 11 - i * 2.2, z: y(i), facing: Math.PI / 2 }))])
    const long = scene.robots.get('nori').moves.Jump.getClip().duration
    return { bars: 1, async frame(t) {
      await once.at(t, 0, async () => runners.forEach((w, i) => { const r = scene.robots.get(w); r.path = [r.root.position.clone().setX(s.x + 16)]; r.exact = true; r.speed = 9.5; r.running = true }))
      for (let n = 0; n < 5; n++) runners.forEach((w, i) => act.at(t, 0.35 + i * 0.16 + n * (long + 0.03), w, 'Jump'))
      const e = t / 2.4; look([s.x - 3 + e * 6, 4.6, s.z + 14.5], [s.x - 4 + e * 8, 1.1, s.z])
    }, over(t) { caption(t, 9, 'Have some fun', 'Run, jump over the sofas, dance.') } }
  },
  async dance() {
    await people(ring(LOOKS, 7.2)); const h = hall()
    return { bars: 1, frame(t) {
      for (const w of LOOKS) act.at(t, 0, w, 'Dance')
      const a = -0.35 + t / 2.4 * 0.5; look([h.x + Math.sin(a) * 20, 9.5, h.z + Math.cos(a) * 20], [h.x - 1, 0.3, h.z + 2])
    }, over(t) { caption(t + 2.4, 4.8, 'Have some fun', 'Run, jump over the sofas, dance.') } }
  },
  async plugin() {
    const b = plan.boards[0]
    await people([...everyone().filter((p) => !['nori', 'juno'].includes(p.id)), at('nori', { x: b.x - 2.3, z: b.z + 2.4, facing: 2.5 }), at('juno', { x: b.x + 2.7, z: b.z + 2.6, facing: -2.6 })])
    return { bars: 2, frame(t) {
      const e = ease(t / 4.8); look([b.x - 6 + e * 4.5, 4.6 - e * 0.5, b.z + 18 - e * 3.5], [b.x - 2.2, 1.0, b.z])
      act.at(t, 1.6, 'juno', 'Nod'); act.at(t, 2.6, 'nori', 'Cheer')
    }, over(t) { emoji(t, 1.7, 'juno', '👍'); emoji(t, 2.7, 'nori', '🎉'); caption(t, 4.8, 'Build your own plugins', 'In any language that makes WebAssembly.') } }
  },
  async file() {
    const teams = config.teams, steps = [0, 1, 2, 3, 4, 5].filter((n) => n <= teams.length), when = [0, 0.9, 2.1, 3.3, 4.5, 5.1]
    const plans = steps.map((n) => P.layOut({ ...config, teams: teams.slice(0, n) }, [], []))
    const boards = scene.boards; const put = async (n) => {
      plan = plans[n]; scene.showPlan(plan); scene.showDesks(() => false)
      const had = new Set(scene.robots.keys())
      const cast = teams.slice(0, n).flatMap((t, i) => Array.from({ length: Math.min(3, t.desks) }, (_, d) => [LOOKS[i * 3 + d], `${t.id}/desk-${d + 1}`])).filter(([w]) => w).map(([w, d]) => atDesk(w, d))
      await people(cast)
      for (const p of cast) if (!had.has(p.id)) scene.react(p.id, 'Wave')
    }
    await put(0)
    const lines = ['company: Our office', '', 'teams:', ...teams.map((t) => `  - { name: ${t.name}, desks: ${t.desks} }`)]
    const edges = () => { const [l, r, t, b] = [['x', 'w', -1], ['x', 'w', 1], ['z', 'd', -1], ['z', 'd', 1]].map(([k, s, way]) => way * Math.max(...plan.areas.map((a) => way * a[k] + a[s] / 2))); return [(l + r) / 2, (t + b) / 2, Math.max((r - l) / 0.55, (b - t) * 1.45)] }
    let c = edges()
    return { bars: 3, async frame(t) {
      for (let n = 1; n < steps.length; n++) await once.at(t, when[n] + 0.35, () => put(n))
      c = mix(c, edges(), 0.09); const far = c[2] * 0.93, x = c[0] - c[2] * 0.235; look([x, far * 0.78, c[1] + far * 0.68], [x, 0, c[1] + 3])
    }, over(t) {
      const a = back(t / 0.5); g.save(); g.globalAlpha = clamp(t / 0.25); g.translate(-(1 - a) * 120, 0)
      const [x, y, w, h] = [80, 130, 720, 530]; card(x, y, w, h, 32, C.ink)
      g.fillStyle = '#9fb0c9'; g.font = '500 26px Menlo, monospace'; g.textBaseline = 'alphabetic'; g.fillText('office.yaml', x + 44, y + 58)
      g.font = '500 29px Menlo, monospace'
      lines.forEach((l, i) => {
        const from = i < 3 ? -1 : when[i - 2]; const shown = l.slice(0, Math.max(0, Math.floor((t - from) / 0.35 * l.length))); if (!shown) return
        const key = l.match(/^\w+:/)?.[0]; const yy = y + 116 + i * 46
        g.fillStyle = C.gold; if (key) g.fillText(shown.slice(0, key.length), x + 44, yy); g.fillStyle = C.wall
        g.fillText((key ? ' '.repeat(key.length) : '') + shown.slice(key?.length ?? 0), x + 44, yy)
        if (i >= 3 && shown.length < l.length) { g.fillStyle = C.gold; g.fillRect(x + 46 + g.measureText(shown).width, yy - 25, 14, 32) }
      })
      g.restore(); caption(t, 7.2, 'One file, your office', 'Write down your teams. The map draws itself.')
    } }
  },
  async app() {
    plan = full; scene.showPlan(plan); scene.showDesks(() => false); await people(everyone()); const h = hall().anchor
    return { bars: 2, frame(t) {
      const e = ease(t / 4.8); look([h.x + 2 - e * 2, 58 - e * 5, h.z + 56 - e * 5], [h.x, 0, h.z + 2])
      act.at(t, 1.5, 'pilot', 'Wave')
    }, over(t) {
      for (const p of everyone()) name(p.id)
      if (ui) { g.save(); g.globalAlpha = out(t / 0.5); g.drawImage(ui, 0, 0, W, H); g.restore() }
      caption(t, 4.8, 'On your own server', 'For Mac and Windows. Sign in with Google.', 70)
    } }
  },
  async end() {
    const h = hall(); const row = (who, z) => who.map((w, i) => at(w, { x: h.x + (i - (who.length - 1) / 2) * 1.5, z: h.z + z }))
    const front = row(['mika', 'otis', 'juno', 'pip', 'nori', 'astro', 'coder', 'gus', 'chef'], 9.6), rear = row(['ninja', 'doctor', 'pilot', 'police', 'moss', 'builder', 'firefighter', 'detective'], 8)
    await people([...front, ...rear])
    return { bars: 3, frame(t) {
      const e = ease(t / 7.2); look([h.x, 4.6 - e * 0.4, h.z + 27.5 - e * 2.5], [h.x, 4.1, h.z + 6])
      ;[...front, ...rear].forEach((p, i) => { act.at(t, 0.1 + (i * 7 % 17) * 0.05, p.id, i % 3 ? 'Wave' : 'Cheer'); act.at(t, 2.6 + (i * 5 % 17) * 0.07, p.id, ['Dance', 'Clap', 'Cheer'][i % 3]); act.at(t, 5.2 + (i * 3 % 17) * 0.05, p.id, 'Wave') })
    }, over(t) {
      const a = back((t - 0.2) / 0.6); g.save(); g.globalAlpha = clamp((t - 0.2) / 0.25); g.translate(W / 2, 205); g.scale(0.85 + a * 0.15, 0.85 + a * 0.15); g.drawImage(logo, -490, -105, 980, 210); g.restore()
      g.save(); g.textAlign = 'center'; g.textBaseline = 'alphabetic'
      g.globalAlpha = out((t - 0.9) / 0.5); g.fillStyle = C.ink; g.font = font(44, 600); g.fillText('Free and open source, on your own server', W / 2, 368)
      const b = back((t - 1.5) / 0.5); g.globalAlpha = clamp((t - 1.5) / 0.2); g.font = font(38, 700); const w = (g.measureText('virtual-office.lebee.info').width + 90) * (0.8 + b * 0.2)
      g.fillStyle = C.gold; g.beginPath(); g.roundRect(W / 2 - w / 2, 408, w, 82, 41); g.fill(); g.fillStyle = C.ink; g.fillText('virtual-office.lebee.info', W / 2, 462); g.restore()
      const dark = ease((t - 6.5) / 0.7); if (dark) { g.globalAlpha = dark; g.fillStyle = C.wall; g.fillRect(0, 0, W, H); g.globalAlpha = 1 }
    } }
  },
}

/** Gets everything ready. From here on, time only goes on with each picture. */
window.reelStart = async () => {
  scene.renderer.setAnimationLoop(null)
  scene.walker = undefined
  scene.controls.minDistance = 0; scene.controls.maxDistance = 900; scene.controls.minPolarAngle = 0; scene.controls.maxPolarAngle = Math.PI / 2
  clock = performance.now(); performance.now = () => clock
  await people(LOOKS.map((w, i) => at(w, { x: i, z: 0 }))) // loads them
}
let now
window.reelShot = async (shot) => {
  act.start(); once.start(); now = await SHOTS[shot]()
  for (let i = 0; i < 12; i++) { clock += 1000 / FPS; scene.frame(); await tick() } // settles into the first pose
  return Math.round(now.bars * BAR * FPS)
}
window.reelFrame = async (i, show) => {
  const t = i / FPS
  await now.frame(t); await tick()
  clock += 1000 / FPS; scene.frame()
  if (!show) return
  g.globalAlpha = 1; g.drawImage(scene.renderer.domElement, 0, 0, W, H)
  now.over?.(t)
  return canvas.toDataURL('image/jpeg', 0.95)
}
