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

function row(office, i) {
  const name = office.name || 'New office';
  const about = [name, office.connected ? 'connected' : 'not connected', office.inCall && 'in a call', office.unread > 0 && `${office.unread} new`].filter(Boolean).join(', ');
  const item = make('div', `office${office.active ? ' active' : ''}${office.inCall ? ' in-call' : ''}`);
  item.dataset.office = name;

  const button = make('button', 'round', office.name ? initials(name) : '…');
  button.style.background = colorOf(office.id);
  button.title = [about, office.server, i < 9 && `${key}${i + 1}`].filter(Boolean).join('\n');
  button.setAttribute('aria-label', about);
  if (office.active) button.setAttribute('aria-current', 'true');
  button.onclick = () => window.rail.show(office.id);
  item.append(button);

  if (office.connected) item.append(make('i', 'dot'));
  if (office.unread > 0) item.append(make('b', 'badge', office.unread > 99 ? '99+' : String(office.unread)));
  if (office.inCall) item.append(make('span', 'live', 'LIVE'));
  const remove = make('button', 'remove', '×');
  remove.title = `Remove ${name}…`;
  remove.setAttribute('aria-label', `Remove ${name}`);
  remove.onclick = () => ask(office.id, name);
  item.append(remove);
  return item;
}

const dialog = document.getElementById('ask');
function ask(id, name) {
  dialog.querySelector('p').textContent = `Remove ${name}? You leave it, and this computer forgets how to sign in.`;
  dialog.returnValue = '';
  dialog.onclose = () => { if (dialog.returnValue === 'remove') window.rail.remove(id); };
  dialog.showModal();
}

// Every office is a page of its own that keeps running behind the others.
const pages = new Map();
const addressOf = (id) => `${location.protocol}//${location.host}:${id}/`;
function showPages(offices) {
  for (const { id, active } of offices) {
    let page = pages.get(id);
    if (!page) {
      page = document.createElement('iframe');
      page.allow = 'camera; microphone; autoplay; speaker-selection; clipboard-write; fullscreen';
      page.src = addressOf(id);
      pages.set(id, page);
      document.getElementById('pages').append(page);
    }
    if (active && page.className !== 'active') setTimeout(() => page.focus());
    page.className = active ? 'active' : '';
  }
  for (const [id, page] of pages) {
    if (offices.some((o) => o.id === id)) continue;
    page.remove();
    pages.delete(id);
  }
}

window.rail.onOffices((offices) => {
  document.getElementById('offices').replaceChildren(...offices.map(row));
  showPages(offices);
});
window.rail.onReload((id) => { pages.get(id).src = addressOf(id); });
document.getElementById('add').onclick = () => window.rail.add();
