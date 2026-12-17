'use strict';
const query = document.querySelector('#query');
const count = document.querySelector('#count');
const empty = document.querySelector('.empty');
const privacy = document.querySelector('#privacy');
const normalize = text => text.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const cards = [...document.querySelectorAll('.card')].map(card => ({
  card, words: normalize([card.querySelector('h2').textContent, card.querySelector('p').textContent, card.dataset.words].join(' '))
}));

function filter() {
  const terms = normalize(query.value).split(' ').filter(Boolean);
  const matches = [];
  for (const {card, words} of cards) {
    card.hidden = !terms.every(term => words.includes(term));
    if (!card.hidden) matches.push(card);
  }
  const n = matches.length;
  count.textContent = n === 1 ? '1 tool · Press Enter to open' :
    (terms.length ? n + ' of ' : '') + cards.length + ' tools';
  empty.hidden = n !== 0;
  return matches;
}

function reset() {
  query.value = '';
  filter();
  query.focus();
}

query.closest('.finder').hidden = false;
query.addEventListener('input', filter);
query.addEventListener('keydown', event => {
  if (event.isComposing) return;
  if (event.key === 'Escape') reset();
  if (event.key === 'Enter') {
    event.preventDefault();
    const matches = filter();
    if (matches.length === 1) matches[0].click();
    else if (matches.length) matches[0].focus();
    else document.querySelector('#clear').focus();
  }
});
document.querySelector('#clear').addEventListener('click', reset);
document.querySelector('a[href="#privacy"]').addEventListener('click', () => {
  privacy.open = true;
  privacy.querySelector('summary').focus();
});
if (location.hash === '#privacy') privacy.open = true;
window.addEventListener('pageshow', filter);
filter();
