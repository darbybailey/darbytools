'use strict';
const query = document.querySelector('#query');
const cards = [...document.querySelectorAll('.grid a')];
function filter(){
  const words = query.value.toLowerCase().trim().split(/\s+/);
  let visible = 0;
  for (const card of cards){
    card.hidden = !words.every(w=>card.textContent.toLowerCase().includes(w));
    if(!card.hidden)visible++;
  }
  for (const section of document.querySelectorAll('#everyday,#studio')){
    section.hidden = !section.querySelector('a:not([hidden])');
  }
  document.querySelector('#count').textContent = visible
    ? visible + (visible===1?' tool':' tools') + ' available'
    : 'No matches. Try another word or clear the search.';
}
query.closest('.finder').hidden=false;
query.addEventListener('input',filter);
for(const link of document.querySelectorAll('nav a:not([href="#privacy"])')){
  link.addEventListener('click',()=>{query.value='';filter()});
}
window.addEventListener('pageshow',filter);
filter();
