/* Run node tests/catalog.cjs --write when changing module metadata. No dependencies. */
const fs = require('node:fs');
const path = require('node:path');
const folder = path.resolve(__dirname,'..','public');
const index = path.join(folder,'index.html');
const html = fs.readFileSync(index,'utf8');
const start = '<!-- catalog start -->';
const end = '<!-- catalog end -->';
if(!html.includes(start) || !html.includes(end)) throw Error('Missing catalog markers');
const keys = new Set();
const tools = [];
const esc = v => v.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const art = {
  note:'M9 18V5L21 3V15M9 18a3 3 0 1 1-6 0a3 3 0 1 1 6 0M21 15a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
  mic:'M9 6a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4M9 22h6',
  wave:'M2 11v2m4-6v10m4-14v18m4-13v8m4-11v14m4-9v4',
  scissors:'M9 6a3 3 0 1 1-6 0a3 3 0 1 1 6 0M9 18a3 3 0 1 1-6 0a3 3 0 1 1 6 0M8 8l13 13M8 16L21 3',
  play:'M3 5h18v14H3ZM10 9l5 3-5 3Z',
  picture:'M3 4h18v16H3ZM3 17l6-6 4 4 3-3 5 5M14 8h1',
  map:'M2 6l7-3 6 3 7-3v15l-7 3-6-3-7 3ZM9 3v15M15 6v15',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1ZM12 6v14',
  message:'M4 4h16v13h-9l-6 4v-4H3V4ZM7 9h10M7 13h6',
  calendar:'M3 6h18v15H3ZM7 3v5m10-5v5M3 11h18M7 16h2m5 0h2',
  clock:'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0M12 7v6l4 2',
  food:'M2 12h20Q20 20 12 20Q4 20 2 12ZM8 21h8M7 8c-2-2 2-3 0-5m5 5c-2-2 2-3 0-5m5 5c-2-2 2-3 0-5',
  plant:'M12 21v-8Q2 14 3 5q9 0 9 8 0-10 9-10 0 9-9 10M5 21h14',
  check:'M14 4H3v17h17V10M7 11l4 4 10-11',
  pen:'M4 16L17 3l4 4L8 20l-5 1ZM14 6l4 4M4 16l4 4',
  paper:'M5 3h10l4 4v14H5ZM14 3v5h5M9 12h6M9 16h4',
  people:'M11 8a3 3 0 1 1-6 0a3 3 0 1 1 6 0M2 20a6 6 0 0 1 12 0M15 5q6 3 0 6M17 14q4 1 5 6',
  star:'M12 2l3 6.6 7 .8-5 5 1.2 7L12 18l-6.2 3.4 1.2-7-5-5 7-.8Z',
  moon:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z',
  money:'M2 5h20v14H2ZM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0M5 12h.5m13 0h.5',
  folder:'M2 5h7l3 3h10v12H2ZM2 11h20',
  camera:'M2 7h5l2-3h6l2 3h5v13H2ZM16 13a4 4 0 1 1-8 0a4 4 0 1 1 8 0',
  chart:'M3 3v18h18M7 16V9m5 7V4m5 12v-5',
  globe:'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
  heart:'M12 21C-8 8 7-1 12 7c5-8 20 1 0 14Z',
  phone:'M4 3h5l2 5-3 3q1 3 5 5l3-3 5 2v5Q6 23 4 3Z'
};
function register(tool) {
  const {id,name,description,icon,category,keywords}=tool;
  if(!/^[a-z0-9-]+$/.test(id)||keys.has(id)||!name||!description||!category||!art[icon])
    throw Error('Check '+id+' metadata and icon '+icon);
  keys.add(id);
  tools.push({id,name,description,icon,category,keywords:keywords||''});
}
global.window={};
global.Darby={add:register,form:register};
const modules=[...fs.readFileSync(path.join(folder,'workshop.html'),'utf8').matchAll(/<script src="([a-z-]+\.js)"/g)].map(m=>m[1]).filter(f=>f!=='workshop.js');
for (const filename of modules) require(path.join(folder,filename));
const picks = ['level-audio','show-on-autopilot','clip-cutter','picture-show','flyover-video','captions','reply-helper','lesson-handout','invoice-reminders','a-week-of-posts','recipe-card-reader','garden-notes'];
const order = id => picks.includes(id)?picks.indexOf(id):picks.length;
tools.sort((a,b)=>order(a.id)-order(b.id)||a.category.localeCompare(b.category,'en')||a.name.localeCompare(b.name,'en'));
const generated=tools.map(t=>`    <a class="card" href="workshop.html#${t.id}" data-category="${esc(t.category)}" data-words="${esc(t.keywords)}">
      <span class="icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${art[t.icon]}"/></svg></span>
      <h2>${esc(t.name)}</h2>
      <p>${esc(t.description)}</p>
      <span class="open">Open tool <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h14m-6-5 6 5-6 5"/></svg></span>
    </a>`).join('\n');
const updated=html.slice(0,html.indexOf(start)+start.length)+'\n'+generated+'\n    '+html.slice(html.indexOf(end));
if (process.argv.includes('--write')) fs.writeFileSync(index,updated);
else if (html!==updated) throw Error('Out of date. Run node tests/catalog.cjs --write');
console.log(tools.length,'project tools,', updated.match(/<a class="card"/g).length, 'total');
if(process.argv.includes('--list'))console.log(JSON.stringify(tools));

// A static discovery file. It never reads user inputs or browser preferences.
const attr = (html,name) => new RegExp('(?:^| )'+name+'="([^"]+)"').exec(html)[1];
const unescapeText = s => s.replaceAll('&quot;','"').replaceAll('&gt;','>').replaceAll('&lt;','<').replaceAll('&amp;','&');
const cards = [...updated.matchAll(/<a class="card" ([^>]+)>[\s\S]*?<h2>([^<]+)<\/h2>\s*<p>([^<]+)<\/p>/g)];
const entries = cards.map(([,tag,name,description])=>{
  const href = attr(tag,'href');
  const id = href.includes('#') ? href.split('#')[1] : href.split('/')[0];
  const project = href.startsWith('workshop.') ? 'darby-tools/1' : href.startsWith('everyday/') ? 'darby-everyday/1' : null;
  return {id,name:unescapeText(name),category:attr(tag,'data-category'),description:unescapeText(description),href,project};
});
const ids = new Set(entries.map(t=>t.id));
if (entries.length!==updated.match(/<a class="card"/g).length || ids.size!==entries.length)
  throw Error('Catalog IDs or markup mismatch');
for (const entry of entries) {
  const file=entry.href.split('#')[0];
  if(!/^[a-z0-9-]+$/.test(entry.id)|| !/^(?:[a-z-]+\/)?[a-z-]+\.html$/.test(file) ||
      !fs.existsSync(path.join(folder,file))) throw Error('Check link '+entry.href);
}
const manifest = path.join(folder,'tools.json');
const json=JSON.stringify({format:'darby-catalog/1',license:'Apache-2.0',tools:entries},null,2)+'\n';
if (process.argv.includes('--write')) fs.writeFileSync(manifest,json);
else if (!fs.existsSync(manifest)||fs.readFileSync(manifest,'utf8')!==json)
  throw Error('Update tools.json with node tests/catalog.cjs --write');
