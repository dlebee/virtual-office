// The microphone, speaker and camera for the calls of all offices. The app passes them on by their names, see devices.go.
{
  const KINDS = ['audioinput', 'audiooutput', 'videoinput'];
  const at = (id) => document.getElementById(id);
  const canPickSpeaker = 'setSinkId' in HTMLMediaElement.prototype;
  let now = { picked: {}, known: {}, volume: 100 };
  let here = []; // what this page sees, with ids that only count here
  let trial; // the camera and the microphone, while somebody tries them
  let tries = 0;

  const inCall = () => known.some((o) => o.inCall);
  const idOf = (kind) => here.find((d) => d.kind === kind && d.label && d.label === now.picked[kind])?.deviceId;

  function show() {
    for (const kind of KINDS) {
      const names = now.known[kind] ?? [];
      const mine = now.picked[kind] ?? '';
      const all = [['', 'The one of this computer'], ...names.map((n) => [n, n])];
      if (mine && !names.includes(mine)) all.push([mine, `${mine} (not connected)`]);
      const select = at(kind);
      if (JSON.stringify(all) !== select.dataset.all) { // else an open list closes
        select.dataset.all = JSON.stringify(all);
        select.replaceChildren(...all.map(([value, text]) => new Option(text, value)));
      }
      select.value = mine;
    }
    at('audiooutput').disabled = !canPickSpeaker;
    if (document.activeElement !== at('volume')) at('volume').value = now.volume;
    at('loud').textContent = `${at('volume').value}%`;
    at('trial').hidden = !trial;
    at('try').textContent = trial ? 'Stop' : 'Try camera and microphone';
    at('try').disabled = inCall();
    if (inCall()) at('hint').textContent = 'You are in a call. What you choose counts at once.';
    else if (!KINDS.some((k) => now.known[k]?.length)) at('hint').textContent = 'Try them once, and all of yours are in the lists.';
    else if (at('hint').dataset.error !== 'yes') at('hint').textContent = 'For calls in the office. Google Meet has its own settings.';
  }
  function problem(text = '') {
    at('hint').dataset.error = text ? 'yes' : '';
    at('hint').textContent = text;
    show();
  }

  async function look() {
    here = await navigator.mediaDevices.enumerateDevices();
    const seen = {};
    for (const kind of KINDS) {
      const names = here.filter((d) => d.kind === kind && d.label && !['default', 'communications'].includes(d.deviceId)).map((d) => d.label);
      if (names.length) seen[kind] = [...new Set(names)];
    }
    if (Object.keys(seen).some((k) => JSON.stringify(seen[k]) !== JSON.stringify(now.known[k]))) window.rail.setDevices({ known: seen });
  }

  function stop() {
    tries++;
    trial?.stream.getTracks().forEach((t) => t.stop());
    void trial?.sound.close();
    trial = undefined;
    at('mirror').srcObject = null;
    show();
  }
  async function start() {
    stop();
    const mine = tries;
    const one = (kind) => (idOf(kind) ? { deviceId: idOf(kind) } : true);
    // Somebody may have only one of the two.
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: one('audioinput'), video: one('videoinput') }); } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
      stream = await navigator.mediaDevices.getUserMedia({ audio: one('audioinput') }).catch(() => navigator.mediaDevices.getUserMedia({ video: one('videoinput') }));
    }
    if (mine !== tries || inCall()) { stream.getTracks().forEach((t) => t.stop()); return; } // it was closed meanwhile
    const sound = new AudioContext();
    trial = { stream, sound };
    at('mirror').srcObject = stream;
    void at('mirror').play().catch(() => {});
    if (stream.getAudioTracks().length) {
      const ear = sound.createAnalyser();
      sound.createMediaStreamSource(stream).connect(ear);
      const wave = new Float32Array(ear.fftSize);
      const listen = () => {
        if (trial?.stream !== stream) return;
        ear.getFloatTimeDomainData(wave);
        at('level').value = Math.min(1, Math.hypot(...wave) / Math.sqrt(wave.length) * 5);
        requestAnimationFrame(listen);
      };
      listen();
    }
    show();
    const before = KINDS.map(idOf).join();
    await look();
    if (mine === tries && KINDS.map(idOf).join() !== before) await start(); // only now it knows which one was chosen
  }
  const attempt = () => start().then(() => problem(), (error) => { stop(); problem(`That did not work: ${error.message}`); });

  // Two notes, made here.
  async function beep() {
    const sound = new AudioContext();
    const out = sound.createMediaStreamDestination();
    const loud = sound.createGain();
    loud.connect(out);
    [[523, 0], [784, 0.18]].forEach(([tone, after]) => {
      const note = new OscillatorNode(sound, { frequency: tone });
      const shape = new GainNode(sound, { gain: 0 });
      const from = sound.currentTime + 0.05 + after;
      shape.gain.setValueAtTime(0, from);
      shape.gain.linearRampToValueAtTime(0.25, from + 0.02);
      shape.gain.exponentialRampToValueAtTime(0.001, from + 0.4);
      note.connect(shape).connect(loud);
      note.start(from);
      note.stop(from + 0.45);
    });
    const player = new Audio();
    player.srcObject = out.stream;
    player.volume = at('volume').value / 100;
    if (canPickSpeaker) await player.setSinkId(idOf('audiooutput') ?? '');
    await player.play();
    setTimeout(() => { player.srcObject = null; void sound.close(); }, 1200);
  }

  for (const kind of KINDS) {
    at(kind).onchange = () => {
      now.picked[kind] = at(kind).value;
      window.rail.setDevices({ picked: { [kind]: at(kind).value } });
      if (trial && kind !== 'audiooutput') void attempt();
    };
  }
  at('volume').oninput = () => { at('loud').textContent = `${at('volume').value}%`; };
  at('volume').onchange = () => window.rail.setDevices({ volume: Number(at('volume').value) });
  at('try').onclick = () => { if (trial) stop(); else void attempt(); };
  at('beep').onclick = () => beep().catch((error) => problem(`That did not work: ${error.message}`));
  window.rail.onDevices((next) => { now = next; show(); });
  navigator.mediaDevices.addEventListener('devicechange', () => { if (settings.open) void look().then(show); });
  addEventListener('offices', () => { if (trial && inCall()) stop(); show(); }); // the call gets them
  addEventListener('tab', (e) => { if (e.detail !== 'tab-devices') stop(); else void look().then(show); });
  settings.addEventListener('close', stop);
}
