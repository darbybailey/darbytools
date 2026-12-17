'use strict';
const byId = id => document.getElementById(id);
const query = byId('query'), count = byId('count'), category = byId('category');
const empty = document.querySelector('.empty'), privacy = byId('privacy');
const favorites = byId('saved-only'), storageKey = 'darbytools.favorites.1';
const notice = byId('pin-status');
const normalize = text => text.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const cards = [...document.querySelectorAll('.card')].map(card => ({
  card, id:card.getAttribute('href'), title:card.querySelector('h2').textContent,
  words: normalize([card.querySelector('h2').textContent,card.querySelector('p').textContent,card.dataset.words,card.dataset.category].join(' '))
}));
const known = new Set(cards.map(c=>c.id));

// Use task descriptions only after literal search has found nothing.
// Hints are local vocabulary, never user queries or instructions to run a tool.
const hints = new Map([
  ['Audio to Video','convert voice song photo image cover artwork'],
  ['Noise Cleaner','remove clean background buzz recording microphone mic'],
  ['Trim the Silence','delete reduce silent sections recording'],
  ['Level My Audio','normalize uneven loudness speech recording'],
  ['What Changed?','spot differences changes versions spreadsheet'],
  ['Memory Keeper','duplicate copies identical photos'],
  ['Kokeshi','check inspect assistant privileges allowed actions'],
  ['Flyover Video','gps path draw trip'],
  ['Record a Relative','story memories parents grandparents'],
  ['Fan Chart','draw relatives'],
  ['Picture Show','change convert movie slideshow'],
  ['Meeting Time Finder','meet timezone across different countries'],
  ['Study Cards','flash cards practice'],
  ['This Week’s Food','plan meals shopping weekly']
]);
const filler = new Set(('a an and are can do does for from has have help how i in into is it me my need of on out please '+
  'that the to want what with you your make create turn find get').split(' '));
const taskWords = text => text.split(' ').filter(t=>t && !filler.has(t));
for (const entry of cards) {
  entry.name = normalize(entry.title);
  entry.task = taskWords(entry.name).join('');
  entry.terms = new Set((entry.words+' '+(hints.get(entry.title)||'')).split(' '));
}

// One insertion, deletion, substitution or adjacent swap in a longer word.
function near(a,b) {
  if (a.length < 4 || b.length < 4 || Math.abs(a.length-b.length)>1 ||
      !/^[a-z ]+$/.test(a) || !/^[a-z ]+$/.test(b)) return false;
  if (a.length>b.length) [a,b]=[b,a];
  let i=0;
  while (i<a.length && a[i]===b[i]) i++;
  if (a.length!==b.length) return a.slice(i)===b.slice(i+1);
  return a.slice(i+1)===b.slice(i+1) ||
    (a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2));
}

function search(text) {
  const exact = cards.filter(c=>c.name===text);
  if (exact.length) return {results:exact};
  const terms = [...new Set(text.split(' ').filter(Boolean))];
  const direct = cards.filter(c=>terms.every(term=>c.words.includes(term)));
  // A short typo can match an unrelated substring, e.g. “ot” in “photo”
  // for “audio ot video”. Keep title prefixes and full keyword matches.
  const neighbors = cards.filter(c=>near(text,c.name));
  if (neighbors.length && !direct.some(c=>c.name.startsWith(text) || terms.every(t=>c.terms.has(t))))
    return {results:neighbors,suggested:true};
  if (direct.length) return {results:direct};
  const task = taskWords(text);
  if (!task.length || task.length>12) return {results:[]};
  const phrase = task.join('');
  const titles = cards.filter(c=>c.task===phrase || near(phrase,c.task));
  if (titles.length) return {results:titles,suggested:true};
  // Prefer complete word matches, then allow one approximate word per query.
  const close=[], guesses=[];
  for (const entry of cards) {
    const missing=task.filter(t=>!entry.terms.has(t));
    if (!missing.length) close.push(entry);
    else if (missing.length===1 && [...entry.terms].some(w=>near(missing[0],w))) guesses.push(entry);
  }
  return {results:close.length ? close : guesses, suggested:true};
}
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
    const {matches}=filter();
    if (tile.hidden) (matches[0] || favorites).focus();
  });
  card.replaceWith(tile);
  tile.append(card,pin);
}

function filter() {
  const {results,suggested} = search(normalize(query.value));
  const visible = new Set(results);
  const matches = [];
  for (const entry of cards) {
    const {card,id,pin} = entry;
    const saved = pinned.has(id);
    pin.setAttribute('aria-pressed',String(saved));
    pin.title = saved ? 'Remove from My tools' : 'Save to My tools';
    card.parentElement.hidden = (pinnedOnly && !saved) ||
      (category.value && card.dataset.category!==category.value) || !visible.has(entry);
    if (!card.parentElement.hidden) matches.push(card);
  }
  favorites.setAttribute('aria-pressed',String(pinnedOnly));
  byId('saved-count').textContent=String(pinned.size);
  const n = matches.length;
  count.textContent = n === 1 ? '1 tool · Press Enter to open' : (n===cards.length?'':n+' of ')+cards.length+' tools';
  if (n && suggested) count.textContent = n+(n===1?' suggestion':' suggestions')+' · Enter to focus';
  empty.hidden = n!==0;
  const noPins = pinnedOnly && !pinned.size;
  empty.querySelector('h2').textContent = noPins?'No favorites yet':'No matching tools';
  empty.querySelector('p').textContent = noPins?'Use the star on a tool to find it here.':'Try “audio”, “CSV” or “dinner”, or clear the filters.';
  return {matches,suggested};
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
    const {matches,suggested}=filter();
    if (matches.length===1 && !suggested) matches[0].click();
    else if (matches.length) matches[0].focus();
    else byId('clear').focus();
  }
});
byId('tools').addEventListener('keydown',e=>{
  if (e.key==='Escape' && !e.isComposing) reset();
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
