const key = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+';
const COLORS = ['#5b9bd0', '#7f9648', '#b5483a', '#8a6bb0', '#3f9a93', '#c9783a'];

function make(tag, className, text = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function initials(name) {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const letters = words.length > 1 ? [...words[0]][0] + [...words[1]][0] : [...(words[0] ?? '?')].slice(0, 2).join('');
  return letters.toUpperCase();
}
// By its id, as two offices may have the same name.
const colorOf = (id) => COLORS[id % COLORS.length];

// The picture of the office, or else its letters.
function face(element, office) {
  if (office.image) {
    const picture = make('img', '');
    picture.src = office.image;
    picture.alt = '';
    element.replaceChildren(picture);
    element.style.background = '#fff';
  } else {
    element.textContent = office.name ? initials(office.name) : '…';
    element.style.background = colorOf(office.id);
  }
  return element;
}

function row(office, i) {
  const name = office.name || 'New office';
  const about = [name, office.connected ? 'connected' : 'not connected', office.inCall && 'in a call', office.unread > 0 && `${office.unread} new`].filter(Boolean).join(', ');
  const item = make('div', `office${office.active ? ' active' : ''}${office.inCall ? ' in-call' : ''}`);
  item.dataset.office = name;

  const button = face(make('button', 'round'), office);
  button.title = [about, office.server, i < 9 && `${key}${i + 1}`].filter(Boolean).join('\n');
  button.setAttribute('aria-label', about);
  if (office.active) button.setAttribute('aria-current', 'true');
  button.onclick = () => window.rail.show(office.id);
  item.append(button);

  if (office.connected) item.append(make('i', 'dot'));
  if (office.unread > 0) item.append(make('b', 'badge', office.unread > 99 ? '99+' : String(office.unread)));
  if (office.inCall) item.append(make('span', 'live', 'LIVE'));
  return item;
}

// The settings of the app. Leaving an office is only here, so that nobody does it by accident.
const settings = document.getElementById('settings');
const list = document.getElementById('panel-offices');
let known = [];
let leaving = 0; // the office that we ask about

function button(text, className, act) {
  const made = make('button', className, text);
  made.onclick = act;
  return made;
}
function inSettings(office) {
  const name = office.name || 'New office';
  const item = make('div', 'entry');
  item.dataset.entry = name;
  if (office.id !== leaving) {
    const round = face(make('span', 'round'), office);
    const about = make('div', 'about');
    about.append(make('b', '', name), make('small', '', [office.server, office.connected ? 'connected' : 'not connected'].filter(Boolean).join(' · ')),
      make('small', 'account', office.email ? `Signed in ${office.email === 'the office password' ? 'with' : 'as'} ${office.email}` : office.name ? 'Not signed in' : ''));
    const leave = button('Leave…', 'leave', () => { leaving = office.id; listOffices(); list.querySelector('.keep').focus(); });
    leave.setAttribute('aria-label', `Leave ${name}`);
    item.append(round, about);
    if (office.email) {
      const out = button('Sign out', 'out', () => { window.rail.signOut(office.id); window.rail.show(office.id); settings.close(); });
      out.setAttribute('aria-label', `Sign out of ${name}`);
      item.append(out);
    }
    item.append(leave);
    return item;
  }
  item.classList.add('danger');
  item.setAttribute('role', 'alert');
  const answers = make('div', 'answers');
  answers.append(
    button('Keep it', 'keep', () => { leaving = 0; listOffices(); }),
    button('Leave permanently', 'destroy', () => { leaving = 0; window.rail.remove(office.id); }),
  );
  item.append(make('b', '', `Are you sure you want to leave ${name}?`),
    make('p', '', 'It goes off your list, and this computer forgets how to sign in. You cannot undo this: to come back, add the office and sign in again.'), answers);
  return item;
}
function listOffices() {
  const focused = list.contains(document.activeElement) && document.activeElement.className;
  list.replaceChildren(...known.map(inSettings));
  if (focused && leaving) list.querySelector(`.danger .${focused}`)?.focus();
}
const tabs = [...settings.querySelectorAll('[role=tab]')];
function choose(tab) {
  for (const t of tabs) {
    t.setAttribute('aria-selected', String(t === tab));
    t.tabIndex = t === tab ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = t !== tab;
  }
  dispatchEvent(new CustomEvent('tab', { detail: tab.id }));
}
tabs.forEach((tab, i) => {
  tab.onclick = () => choose(tab);
  tab.onkeydown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    choose(next);
    next.focus();
  };
});
document.getElementById('version').textContent = `Version ${window.rail.version}`;
if (window.rail.source) document.getElementById('source').onclick = (e) => { e.preventDefault(); window.rail.source(); }; // the window has no tabs
document.getElementById('gear').onclick = () => {
  leaving = 0;
  listOffices();
  choose(tabs[0]);
  settings.showModal();
};
document.getElementById('close').onclick = () => settings.close();
settings.onclick = (e) => { if (e.target === settings) settings.close(); }; // beside it

// Every office is a page of its own that keeps running behind the others. It never moves in the document, or it starts again.
const pages = new Map();
const main = document.getElementById('pages');
const together = document.getElementById('together');
const { addressOf } = window.rail;
function newPane(id) {
  const pane = make('section', '');
  const title = make('button', 'title');
  title.onclick = () => window.rail.show(id);
  const page = document.createElement('iframe');
  page.allow = 'camera; microphone; autoplay; speaker-selection; clipboard-write; fullscreen';
  page.src = addressOf(id);
  pane.append(title, page);
  main.append(pane);
  return { pane, title, page };
}

let before = '';
function showPages(offices) {
  const sideBySide = offices.some((o) => o.shown && !o.active);
  main.className = sideBySide ? 'together' : '';
  together.hidden = offices.filter((o) => o.name).length < 2;
  together.setAttribute('aria-pressed', String(sideBySide));
  for (const { id, name, active, shown, inCall, connected } of offices) {
    if (!pages.has(id)) pages.set(id, newPane(id));
    const { pane, title } = pages.get(id);
    pane.className = `${shown ? 'shown' : ''} ${active ? 'active' : ''}`;
    title.textContent = name + (connected ? '' : ' (not connected)');
    title.title = `Only ${name}`;
    if (inCall) title.append(make('span', 'live', 'LIVE'));
  }
  for (const [id, { pane }] of pages) {
    if (offices.some((o) => o.id === id)) continue;
    pane.remove();
    pages.delete(id);
  }
  const active = offices.find((o) => o.active);
  const now = `${active.id} ${sideBySide}`;
  if (now === before) return;
  before = now;
  const { pane, page } = pages.get(active.id);
  if (sideBySide) pane.scrollIntoView({ inline: 'nearest' });
  setTimeout(() => page.focus());
}

window.rail.onOffices((offices) => {
  known = offices;
  document.getElementById('offices').replaceChildren(...offices.map(row));
  if (settings.open) listOffices();
  dispatchEvent(new Event('offices'));
  showPages(offices);
});
window.rail.onReload((id) => { pages.get(id).page.src = addressOf(id); });
document.getElementById('add').onclick = () => window.rail.add();
together.onclick = () => window.rail.sideBySide(together.getAttribute('aria-pressed') !== 'true');
