// Runs first in every page of the window. The other side is in pages.go, which fills in the names in capitals.
(() => {
  const office = OFFICE_ID; // 0 is the rail
  const call = async (what, value = 0) => {
    const response = await fetch(`/shell/${what}`, { method: 'POST', headers: { 'X-Office': 'OFFICE_KEY' }, body: JSON.stringify(value) });
    if (!response.ok) throw new Error((await response.text()).trim());
    return response.json();
  };

  const acts = {};
  const early = {};
  const on = (what) => (act) => {
    acts[what] = act;
    for (const value of early[what] ?? []) act(value);
    delete early[what];
  };
  const listen = async () => {
    for (;;) {
      try {
        for (const { what, value } of await call('next')) {
          if (acts[what]) acts[what](value);
          else (early[what] ??= []).push(value);
        }
      } catch (error) {
        console.error(error);
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  };
  void listen();

  if (IN_BROWSER) {
    addEventListener('keydown', (e) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || !/^[1-9]$/.test(e.key)) return;
      e.preventDefault();
      void call('showNumber', Number(e.key));
    }, true);
  }

  if (!office) {
    if (IN_BROWSER) {
      let focused;
      setInterval(() => { if (focused !== document.hasFocus()) void call('focused', focused = document.hasFocus()); }, 500);
      on('notify')(({ title, body, ...from }) => {
        const shown = new Notification(title, { body });
        shown.onclick = () => { window.focus(); shown.close(); if (from.office) void call('clicked', from); };
      });
    }
    window.rail = {
      version: APP_VERSION,
      addressOf: (id) => 'PAGE_ADDRESS'.replace('ID', id),
      onOffices: on('offices'), onReload: on('reload'),
      onDevices: on('devices'), setDevices: (part) => void call('devices', part),
      show: (id) => void call('show', id), remove: (id) => void call('remove', id), signOut: (id) => void call('signOut', id), add: () => void call('add'),
      sideBySide: (on) => void call('sideBySide', Number(on)),
      ...(!IN_BROWSER && { source: () => void call('source', 0) }), // a browser opens the link itself
    };
    return;
  }

  localStorage.clear();
  for (const [name, value] of Object.entries(STORED)) localStorage.setItem(name, value);
  let storing = Promise.resolve();
  for (const name of ['setItem', 'removeItem', 'clear']) {
    const real = Storage.prototype[name];
    Storage.prototype[name] = function (...values) {
      real.apply(this, values);
      if (this !== localStorage) return;
      const now = { ...localStorage };
      storing = storing.then(() => call('store', now)).catch(console.error);
    };
  }

  window.desktop = {
    office: String(office),
    version: APP_VERSION,
    report: (status) => void call('report', status),
    notify: (message) => void call('notify', message),
    openMeet: (name) => call('openMeet', name), closeMeet: () => void call('closeMeet'),
    signOut: () => void call('signOut'),
    googleReady: () => call('googleReady'), googleSignIn: () => call('googleSignIn'),
    onDevices: on('devices'), setDevices: (part) => void call('devices', part),
    startCall: () => call('startCall'),
    callEnded: () => void call('callEnded'),
    signInWithGoogle: (ask) => call('signInWithGoogle', ask),
    googleByLink: !IN_BROWSER, // on Linux, the installed browser shows us, and the package has no such links yet
    farther: () => void call('farther'), closer: () => void call('closer'), touched: () => void call('touched'),
    onHere: on('here'), onIdle: on('idle'), onOpen: on('open'), onEndCall: on('endCall'), onSignOut: on('signOut'), onJoin: on('join'),
  };
})();
