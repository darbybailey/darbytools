"use strict";
for(const [id,n,name,text,topic,shape] of tools){
  const svg=doc.createElementNS("http://www.w3.org/2000/svg","svg");
  const p=doc.createElementNS(svg.namespaceURI,"path");
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
  p.setAttribute("d",shape);svg.append(p);
  $('cards').append(el('a',{href:'#'+id,class:'card'},[
   el('div',{class:'rowtop'},[el('span',{class:'icon'},[svg]),el('small',{text:topic})]),
   el('h2',{text:name}),el('p',{text}),el('div',{class:'launch'},['Open tool',el('span',{text:'→'})])]))
}
$('record').onclick=()=>{if($('minutes').value===''||!$('minutes').reportValidity())return;times.set(key,$('minutes').valueAsNumber);meter();$('confirm').textContent='Estimate updated for this tab.'};
$('erase').onclick=()=>{if(confirm('Clear all fields, kept values and time estimates for this session?')){remembered.clear(); times.clear(); meter();location.hash=''; route()}};
window.addEventListener('hashchange',route);route();
