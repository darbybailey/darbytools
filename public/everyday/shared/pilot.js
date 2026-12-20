"use strict";
const $=id=>doc.getElementById(id);
const tools=[
 ['this-weeks-food',49,"This Week’s Food","Plan five or seven dinners and combine ingredients into a shopping list.","Kitchen","M3 11h18c0 5-4 9-9 9s-9-4-9-9ZM7 7C5 5 9 5 7 3M12 7c-2-2 2-2 0-4M17 7c-2-2 2-2 0-4"],
 ['phone-call-helper',51,"Phone Call Helper","Prepare an opening line and a checklist for a call you’ve been putting off.","Personal","M6 3H4C0 9 11 23 19 21L22 17L16 14L14 16Q10 14 8 10L10 8L7 3Z"],
 ['ask-my-files',73,"Ask My Files","Find a passage in your notes, CSV or Markdown files, with the source beside it.","Files","M14 19H3V3h11l4 4v2M7 8h5M7 12h2M19 15a4 4 0 1 1-8 0a4 4 0 1 1 8 0M18 18l4 4"],
 ['volunteer-schedule',62,"Volunteer Schedule","Rotate duties across a group and draft one reminder for each person.","Community","M4 5h16v16H4zM8 3v4M16 3v4M4 10h16M9 15l2 2 4-4"],
 ['bulletin-maker',61,"Bulletin Maker","Enter announcements once for a printable bulletin and a script to read aloud.","Community","M4 3h16v18H4zM8 7h8M8 11h3v5H8zM14 11h2M14 15h2"],
 ['trim-silence',2,"Trim the Silence","Shorten long pauses in a recording, listen back and save a new WAV file.","Audio","M2 11v2M5 8v8M8 3v18M11 7v10M14 11v2M17 6v12M20 8v8M23 11v2"],
 ['resume-helper',81,"Resume Helper","Add a resume and a job description. The tailored resume output is coming soon.","Personal","M6 3h9l3 3v15H6zM9 10h6M9 13h6M9 16h4"]
];
const defs=new Map(), remembered=new Map(), times=new Map();
let key='',version=0,media=[];
const DarbyKeep={get:(k,f)=>remembered.get(k)||f,erase:k=>remembered.delete(k)};
const DarbyShell={spoken:s=>s.toFixed(2)+' seconds'};
function finish(){ $('estimate').hidden=false; }
function status(){return el('p',{class:'status',role:'status'})}
function fields(list){
 const node=el('div',{class:'fields'}),inputs={};
 for(const f of list){
  const id='f-'+f.id, c=control(f,id); inputs[f.id]=c;
  if(f.need||f.type==='number') c.node.required=true;
  const label=el('label',{for:f.type==='rows'?null:id,text:f.label+(f.need?' *':'')});
  node.append(el('div',{class:'field'},[label,f.hint?el('p',{class:'hint',text:f.hint}):null,c.node]));
 }
 return {node,read:()=>Object.fromEntries(list.map(f=>[f.id,inputs[f.id].read()])),write:v=>list.forEach(f=>{if(v[f.id]!=null)inputs[f.id].write(v[f.id])})}
}
function keptNote(erase){
 return btn('Forget saved values',()=>{erase();route()},true)
}
function keepLine(into,getValue,k,word){
 const note=status(), id=k||key;
 const keep=btn(word||'Keep in this tab',()=>{
  remembered.set(id,getValue());say(note,'Kept in this tab until you reload or clear the session.');remove.hidden=false;
 },true);
 const remove=btn('Forget',()=>{remembered.delete(id);remove.hidden=true;say(note,'Saved values removed.')},true);
 remove.hidden=!remembered.has(id);into.append(el('div',{class:'actions'},[keep,remove]),note)
}
function paper(text,o){
 $('result')?.remove();
 const area=el('textarea',{'aria-label':'Editable result',value:text,rows:Math.min(24,text.split('\n').length+1)});
 const result=panel(o.title||'Your draft',[area],{id:'result'}),note=status();
 const copy=btn('Copy',async()=>{try{await navigator.clipboard.writeText(area.value);say(note,'Copied.')}catch{area.select();say(note,'Selected. Use your device’s copy command.')}},true);
 const download=btn('Save text',()=>{const a=el('a',{href:URL.createObjectURL(new Blob([area.value],{type:'text/plain;charset=utf-8'})),download:o.file+'.txt'});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)});
 const print=btn('Print',()=>{const page=el('pre',{id:'printing',text:area.value});doc.body.append(page);window.print();page.remove()},true);
 result.append(el('div',{class:'actions'},[download,copy,print]),note);
 finish();result.scrollIntoView({block:'start'});
 return {panel:result,text:()=>area.value,set:t=>{area.value=t;area.rows=Math.min(24,t.split('\n').length+1)}}
}
function mountForm(d){
 const set=fields(d.fields), note=status(), prior=remembered.get(key);
 if(prior)set.write(prior);
 const go=btn(d.go,()=>{
   const v=set.read();
   for (const f of d.fields){
    const ctl=$('f-'+f.id);
    if(ctl&&!ctl.reportValidity())return;
    if(f.need&&!v[f.id].length){ctl.focus();say(note,'Please fill out the required fields.',true);return}
   }
   if(v.names&&new Set(v.names.map(n=>n.normalize('NFKC').replace(/\s+/g,' ').toLowerCase())).size!==v.names.length){say(note,'Duplicate names found. Add a distinct initial or label for each person.',true);return}
   say(note,'');
   const out=paper(d.write(v,H),{file:d.file,title:d.did});
   if(d.after)d.after(v,out,DarbyKit);
   if(d.keep)keepLine(out.panel,()=>Array.isArray(d.keep)?Object.fromEntries(d.keep.map(k=>[k,v[k]])):v,key,d.keepWord)
 });
 const example=btn('Use an example',()=>{set.write(d.sample);say(note,'Example loaded. Edit any field before continuing.');$('result')?.remove()},true);
 panel(d.ask,[el('p',{class:'hint',text:'* Required fields'}),el('div',{class:'actions'},[example,prior?keptNote(()=>remembered.delete(key)):null]),set.node,el('div',{class:'actions'},[go]),note])
}
function release(){
  for(const url of media)URL.revokeObjectURL(url);
  media=[];
}
function audioFlow(o){
 const turn=version, specs=o.fields().map(x=>({...x,step:'any'})), set=fields(specs), note=status();
 const file=el('input',{type:'file',id:'recording',accept:'audio/*'});
 const run=btn(o.go,async()=>{
  if(!file.files.length){say(note,'Choose a short recording first.',true);return}
  const input=file.files[0];
  if(input.size>16*1024*1024){say(note,'Please choose a file under 16 MiB.',true);return}
  if(!specs.every(x=>$('f-'+x.id).reportValidity()))return;
  run.disabled=file.disabled=true; say(note,o.working); $('result')?.remove(); release();
  try{
   const context=new OfflineAudioContext(2,1,44100);
   const audio=await context.decodeAudioData(await input.arrayBuffer());
   if(turn!==version)return;
   if(audio.duration>300||audio.numberOfChannels>2)throw Error('Choose a mono or stereo recording up to five minutes long.');
   const A=DarbyAudio,fs=audio.sampleRate,channels=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i));
   const jobs={call(kind,data){
     if(kind==='pauses'){const frames=A.frameLevelsDb(channels,fs,10);return {frames,frameSec:0.01,durationSec:audio.duration,thresholdDb:A.autoPauseThresholdDb(frames)}}
     const trimmed=A.trimPauses(channels,fs,data.cuts,{fadeMs:12});
     return {wav:A.wavChunks(trimmed.channels,fs),durationSec:trimmed.durationSec}
   }};
   const res=await o.run(set.read(),{jobs});
   if(turn!==version)return;
   const url=URL.createObjectURL(new Blob(res.wav,{type:'audio/wav'}));media.push(url);
   const output=panel(res.title,[el('p',{text:res.say.join(' ')}),el('audio',{controls:true,src:url}),el('a',{class:'btn',href:url,download:'recording-trimmed.wav',text:'Save WAV'})],{id:'result'});
   say(note,''); finish(); output.scrollIntoView();
  }catch(e){say(note,e.name==='EncodingError'?'This recording could not be decoded. Try a WAV file.':e.message,true)}
  finally{run.disabled=file.disabled=false}
 });
 panel(o.optionsTitle,[el('label',{text:'Recording',for:'recording'}),file,el('p',{class:'hint',text:'Mono or stereo, up to 5 minutes and 16 MiB. Use WAV for best compatibility. Quiet ends are shortened automatically.'}),set.node,run,note])
}
const DarbyKit={el,H,control,say,fields,btn,panel,paper,keepLine,keptNote,finish,audioFlow,
  tool:d=>defs.set(doc.currentScript.dataset.key,d),
  form:d=>defs.set(doc.currentScript.dataset.key,{...d,mount:()=>mountForm(d)})};
function meter(){ $('meter').textContent=[...times.values()].reduce((a,b)=>a+b,0)+' min saved · estimate' }
function route(){
 version++; release();root.replaceChildren();$('estimate').hidden=true;$('confirm').textContent='';
 key=location.hash.slice(1);
 const d=defs.get(key),item=tools.find(t=>t[0]===key);
 $('page').hidden=!d;$('home').hidden=!!d;
 if(d){
  $('title').replaceChildren(el('small',{text:item[4]+' / '+String(item[1]).padStart(3,'0')}),el('h1',{text:item[2]}),el('p',{text:item[3]}));
  doc.title=item[2]+' · DarbyTools';
  $('minutes').value=times.get(key)||0;
  d.mount(root,DarbyKit);
  if(d.notes)root.append(el('details',{},[el('summary',{text:'How it works'}),...d.notes.map(n=>el('p',{},[el('strong',{text:n[0]+'. '}),n[1]]))]))
 }else doc.title='DarbyTools · Take an hour back';
 const focusTarget=$(d?'title':'home').querySelector('h1');
 focusTarget.tabIndex=-1;focusTarget.focus({preventScroll:true}); window.scrollTo(0,0)
}
