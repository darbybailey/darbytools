'use strict';
const byId = id => document.getElementById(id);
const query = byId('query'), count = byId('count'), category = byId('category');
const empty = document.querySelector('.empty'), privacy = byId('privacy');
const favorites = byId('saved-only'), storageKey = 'darbytools.favorites.1';
const notice = byId('pin-status');
const normalize = text => text.normalize('NFKD').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const cards = [...document.querySelectorAll('.card')].map(card => ({
  card, id:card.getAttribute('href'), title:card.querySelector('h2').textContent,
  words: normalize([card.querySelector('h2').textContent,card.querySelector('p').textContent,card.dataset.words,card.dataset.category].join(' '))
}));
const known = new Set(cards.map(c=>c.id));
let pinned = new Set(), pinnedOnly = false;
function loadPins() {
  try {
    const list = JSON.parse(localStorage.getItem(storageKey)||'[]');
    if (Array.isArray(list)) pinned = new Set(list.filter(id=>known.has(id)));
  } catch { /* Storage may be disabled on local files. */ }
}
loadPins();
const categories = [...new Set(cards.map(c=>c.card.dataset.category))].sort();
for (const name of categories) category.add(new Option(name, name));
for (const entry of cards) {
  const {card,id,title} = entry;
  const tile = document.createElement('div');
  tile.className = 'tile';
  const pin = entry.pin = document.createElement('button');
  pin.className='pin';
  pin.type='button';
  pin.setAttribute('aria-label','Favorite '+title);
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const path = document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d','M12 2l3 6.6 7 .8-5 5 1.2 7L12 18l-6.2 3.4 1.2-7-5-5 7-.8Z');
  svg.append(path);
  pin.append(svg);
  pin.addEventListener('click', () => {
    if (pinned.has(id)) pinned.delete(id);
    else pinned.add(id);
    try {
      if (pinned.size) localStorage.setItem(storageKey, JSON.stringify([...pinned]));
      else localStorage.removeItem(storageKey);
      notice.textContent='';
    } catch { notice.textContent='Favorites are available until you leave this page. Your browser has disabled storage.'; }
    const matches=filter();
    if (tile.hidden) (matches[0] || favorites).focus();
  });
  card.replaceWith(tile);
  tile.append(card,pin);
}

function filter() {
  const terms = normalize(query.value).split(' ').filter(Boolean);
  const matches = [];
  for (const {card,id,words,pin} of cards) {
    const saved = pinned.has(id);
    pin.setAttribute('aria-pressed',String(saved));
    pin.title = saved ? 'Remove from My tools' : 'Save to My tools';
    card.parentElement.hidden = (pinnedOnly && !saved) ||
      (category.value && card.dataset.category!==category.value) || !terms.every(term=>words.includes(term));
    if (!card.parentElement.hidden) matches.push(card);
  }
  favorites.setAttribute('aria-pressed',String(pinnedOnly));
  byId('saved-count').textContent=String(pinned.size);
  const n = matches.length;
  count.textContent = n === 1 ? '1 tool · Press Enter to open' : (n===cards.length?'':n+' of ')+cards.length+' tools';
  empty.hidden = n!==0;
  const noPins = pinnedOnly && !pinned.size;
  empty.querySelector('h2').textContent = noPins?'No favorites yet':'No matching tools';
  empty.querySelector('p').textContent = noPins?'Use the star on a tool to find it here.':'Try “audio”, “CSV” or “dinner”, or clear the filters.';
  return matches;
}

function reset() {
  query.value='';category.value='';pinnedOnly=false;
  filter();
  query.focus();
}
category.addEventListener('change',filter);
favorites.addEventListener('click',()=>{pinnedOnly=!pinnedOnly;filter();});
byId('shelves').hidden=false;
query.closest('.finder').hidden=false;
query.addEventListener('input',filter);
query.addEventListener('keydown',e=>{
  if (e.isComposing) return;
  if (e.key==='Escape') reset();
  if (e.key==='Enter') {
    e.preventDefault();
    const matches=filter();
    if (matches.length===1) matches[0].click();
    else if (matches.length) matches[0].focus();
    else byId('clear').focus();
  }
});
byId('clear').addEventListener('click',reset);
document.querySelector('a[href="#privacy"]').addEventListener('click',()=>{
  privacy.open=true;
  privacy.querySelector('summary').focus();
});
if (location.hash==='#privacy') privacy.open=true;
window.addEventListener('pageshow',()=>{loadPins();filter();});
window.addEventListener('storage',()=>{loadPins();filter();});
filter();
