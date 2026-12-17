/* Clicked local studio flow using synthetic media elements and a fake encoder. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict'),C=require('../shared/audio-video-core.js');
const root=path.resolve(__dirname,'..'),checks=[];
async function test(name,fn){try{await fn();checks.push({name,status:'passed'});}catch(e){checks.push({name,status:'failed',error:e.stack});}}
async function settle(){for(let i=0;i<18;i++)await Promise.resolve();}
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
function harness(opts={}) {
 const nodes=[],images=[],windowEvents={},documentEvents={},timers=new Map(),rafs=new Map(),revoked=[],stats={plays:0,contexts:0,closes:0,streams:0,trackStops:0,recorders:0};let next=0,urlNumber=0;
 const drawing={fillRect(){},drawImage(image){drawing.lastImage=image;},fillText(){},measureText:s=>({width:String(s).length*9}),beginPath(){},moveTo(){},lineTo(){},stroke(){}};
 function track(){return {stop(){stats.trackStops++;},clone(){if(opts.cloneFailure)throw Error('Audio clone failed');return track();}};}
 class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.events={};this.style={};this.textContent='';this.value='';this.checked=false;this.files=[];this.disabled=false;this.currentTime=0;this.duration=3;this.naturalWidth=100;this.naturalHeight=100;nodes.push(this);}
  appendChild(child){this.children.push(child);return child;}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;this.textContent='';}
  setAttribute(k,v){this[k]=v;}
  removeAttribute(k){delete this[k];}
  addEventListener(name,fn){(this.events[name]||(this.events[name]=[])).push(fn);}
  removeEventListener(name,fn){this.events[name]=(this.events[name]||[]).filter(f=>f!==fn);}
  dispatch(name){for(const fn of [...(this.events[name]||[])])fn();}
  load(){if(this.src)queueMicrotask(()=>this.dispatch('loadedmetadata'));}
  play(){stats.plays++;return opts.playWait?opts.playWait.promise:Promise.resolve();}
  pause(){}
  getContext(){return drawing;}
  captureStream(){stats.streams++;const tracks=[track()];return {getTracks:()=>tracks,addTrack:t=>tracks.push(t)};}
 }
 class AudioContext {
  constructor(){stats.contexts++;this.destination={};}
  createAnalyser(){return {connect(){if(opts.graphFailure)throw Error('Graph connection failed');},disconnect(){},getByteTimeDomainData:array=>array.fill(128)};}
  createMediaStreamDestination(){const t=track();return {stream:{getAudioTracks:()=>[t],getTracks:()=>[t]}};}
  createMediaElementSource(){return {connect(){},disconnect(){}};}
  resume(){return opts.resumeWait?opts.resumeWait.promise:Promise.resolve();}
  close(){stats.closes++;return Promise.resolve();}
 }
 class MediaRecorder {
  static isTypeSupported(){return !opts.unsupported;}
  constructor(stream,options){stats.recorders++;if(opts.recorderFailure)throw Error('Encoder refused');this.state='inactive';this.mimeType=options.mimeType;}
  start(){this.state='recording';}
  stop(){this.state='inactive';queueMicrotask(()=>{this.ondataavailable({data:new Blob(['synthetic-encoder-fixture'])});this.onstop();});}
 }
 const E=(tag,attrs={},children=[])=>{const n=new Element(tag);Object.assign(n,attrs);if('text'in attrs)n.textContent=attrs.text;for(const c of Array.isArray(children)?children:[children])n.append(typeof c==='string'?{textContent:c,children:[]}:c);return n;};
 const parent=E('main'),k={el:E,say:(node,text)=>{node.textContent=text;},btn:(text,fn)=>{const n=E('button',{text});n.click=fn;return n;},panel:(title,children)=>{const n=E('section',{},children);parent.append(n);return n;},saveBlob(){}};
 const context={DarbyAVCore:C,document:{hidden:false,addEventListener:(name,fn)=>{documentEvents[name]=fn;}},AudioContext,MediaRecorder,Image:class extends Element{constructor(){super('img');images.push(this);}},Blob,File,Uint8Array,URL:{createObjectURL:()=> 'blob:fixture-'+(++urlNumber),revokeObjectURL:url=>revoked.push(url)},setTimeout:(fn,ms)=>{const id=++next;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id),requestAnimationFrame:fn=>{const id=++next;rafs.set(id,fn);return id;},cancelAnimationFrame:id=>rafs.delete(id),addEventListener:(name,fn)=>{windowEvents[name]=fn;}};
 context.window=context;vm.createContext(context);vm.runInContext(fs.readFileSync(path.join(root,'shared/audio-video.js'),'utf8'),context);context.DarbyAudioVideo.mount(parent,k);
 const text=node=>(node.textContent||'')+(node.children||[]).map(text).join(' '),button=label=>nodes.find(n=>n.tagName==='button'&&n.textContent===label),audio=nodes.find(n=>n.tagName==='audio'),status=nodes.find(n=>n.role==='status');
 return {nodes,images,context,drawing,stats,revoked,timers,rafs,windowEvents,documentEvents,audio,status,parent,text,button,field:label=>nodes.find(n=>n['aria-label']===label),click:label=>button(label).click(),testTone:()=>button('Try a three-second test tone').click(),finish(){audio.currentTime=3;audio.dispatch('ended');}};
}
(async()=>{
 await test('Opening the local studio creates no audio graph or export',()=>{const h=harness();assert.equal(h.stats.contexts,0);assert.equal(h.stats.streams,0);assert.equal(h.stats.recorders,0);assert.equal(h.stats.plays,0);});
 await test('Explicit synthetic input renders through the complete button flow',async()=>{const h=harness();await h.testTone();assert(h.text(h.parent).includes('synthesized test input'));const promise=h.click('Render my video');await settle();assert.equal(h.stats.recorders,1);assert.equal(h.stats.plays,1);h.finish();await promise;assert(h.text(h.parent).includes('Your video is ready'));assert(h.text(h.parent).includes('WEBM'));assert.equal(h.stats.trackStops,2);});
 await test('Cancel while audio graph resumes cannot restart the cancelled attempt',async()=>{const wait=deferred(),h=harness({resumeWait:wait});await h.testTone();const old=h.click('Render my video');await settle();h.click('Cancel playback or export');const replacement=h.click('Render my video');wait.resolve();await settle();assert.equal(h.stats.plays,1);assert.equal(h.stats.recorders,1);h.finish();await Promise.all([old,replacement]);assert(h.text(h.parent).includes('Your video is ready'));});
 await test('Cancelling a live export never offers its unfinished bytes',async()=>{const h=harness();await h.testTone();const rendering=h.click('Render my video');await settle();h.click('Cancel playback or export');await rendering;assert(!h.text(h.parent).includes('Your video is ready'));assert.equal(h.stats.trackStops,2);assert.equal(h.button('Render my video').disabled,false);});
 await test('A hidden page cancels an active recording instead of offering frozen frames',async()=>{const h=harness();await h.testTone();const rendering=h.click('Render my video');await settle();h.context.document.hidden=true;h.documentEvents.visibilitychange();await rendering;assert(h.status.textContent.includes('page was hidden'));assert.equal(h.stats.trackStops,2);assert(!h.text(h.parent).includes('Your video is ready'));});
 await test('Partial graph setup failure closes context and destination tracks',async()=>{const h=harness({graphFailure:true});await h.testTone();await h.click('Render my video');assert.equal(h.stats.closes,1);assert.equal(h.stats.trackStops,1);assert.equal(h.stats.streams,0);assert.equal(h.button('Render my video').disabled,false);await h.click('Render my video');assert(h.status.textContent.includes('Reload this page'));assert.equal(h.stats.contexts,1);});
 await test('Audio-track clone failure releases the new canvas stream',async()=>{const h=harness({cloneFailure:true});await h.testTone();await h.click('Render my video');assert.equal(h.stats.streams,1);assert.equal(h.stats.trackStops,1);assert.equal(h.stats.plays,0);assert(h.status.textContent.includes('Audio clone failed'));});
 await test('Encoder construction failure stops tracks before playback',async()=>{const h=harness({recorderFailure:true});await h.testTone();await h.click('Render my video');assert.equal(h.stats.trackStops,2);assert.equal(h.stats.plays,0);assert(h.status.textContent.includes('Encoder refused'));});
 await test('Unsupported video codecs fail before acquiring graph or streams',async()=>{const h=harness({unsupported:true});await h.testTone();await h.click('Render my video');assert.equal(h.stats.contexts,0);assert.equal(h.stats.streams,0);assert(h.status.textContent.includes('cannot export'));});
 await test('Image loading blocks rendering; an older image cannot replace the newer choice',async()=>{
  const h=harness();await h.testTone();const input=h.field('Choose an optional still image');const file={size:100,type:'image/png',slice:()=>({arrayBuffer:async()=>Uint8Array.from([0x89,0x50,0x4e,0x47]).buffer})};
  input.files=[file];const first=input.onchange();await settle();await h.click('Render my video');assert(h.status.textContent.includes('finish loading'));input.files=[file];const second=input.onchange();await settle();assert.equal(h.images.length,2);h.images[1].dispatch('load');await second;h.images[0].dispatch('load');await first;assert.equal(h.drawing.lastImage,h.images[1]);assert(h.revoked.includes('blob:fixture-2'));
 });
 await test('Removing a pending still image prevents it from returning later',async()=>{const h=harness();await h.testTone();const input=h.field('Choose an optional still image');input.files=[{size:100,type:'image/png',slice:()=>({arrayBuffer:async()=>Uint8Array.from([0x89,0x50,0x4e,0x47]).buffer})}];const loading=input.onchange();await settle();h.click('Use a solid background');h.images[0].dispatch('load');await loading;assert.equal(h.drawing.lastImage,undefined);assert(h.revoked.includes('blob:fixture-2'));});
 await test('Starting another render removes the previous output promptly',async()=>{const h=harness();await h.testTone();const first=h.click('Render my video');await settle();h.finish();await first;assert(h.text(h.parent).includes('Your video is ready'));h.audio.currentTime=0;const second=h.click('Render my video');assert(!h.text(h.parent).includes('Your video is ready'));await settle();h.click('Cancel playback or export');await second;});
 await test('Minimum clip duration is checked after source-end clamping',()=>{assert.throws(()=>C.clip(.905,1.005,1));assert.equal(C.clip(.8,1.005,1).end,1);});
 await test('Replacing synthetic or previously approved input requires fresh rights confirmation',async()=>{
  const h=harness();await h.testTone();const consent=h.nodes.filter(n=>n.tagName==='input'&&n.type==='checkbox')[1];assert.equal(consent.checked,true);
  const source=h.field('Choose your audio');source.files=[{size:100,name:'my-own-track.wav',type:'audio/wav'}];await source.onchange();assert.equal(consent.checked,false);await h.click('Render my video');assert(h.status.textContent.includes('Confirm'));assert.equal(h.stats.streams,0);
 });
 await test('A synthetic tone never pre-confirms rights for a user-selected image',async()=>{
  const h=harness(),image=h.field('Choose an optional still image'),consent=h.nodes.filter(n=>n.tagName==='input'&&n.type==='checkbox')[1];image.files=[{size:100,type:'image/png',slice:()=>({arrayBuffer:async()=>Uint8Array.from([0x89,0x50,0x4e,0x47]).buffer})}];const loading=image.onchange();await settle();h.images[0].dispatch('load');await loading;await h.testTone();assert.equal(consent.checked,false);
 });
 await test('How-it-works notes use label and detail tuples',()=>{
  let spec;vm.runInNewContext(fs.readFileSync(path.join(root,'tools/audio-to-video.js'),'utf8'),{DarbyKit:{tool:x=>{spec=x;}}});assert(spec.notes.length>0);for(const entry of spec.notes){assert(Array.isArray(entry));assert.equal(entry.length,2);assert(entry[0].length>1&&entry[1].length>1);}
 });
 const out={tested_at_utc:new Date().toISOString(),passed:checks.filter(x=>x.status==='passed').length,failed:checks.filter(x=>x.status==='failed').length,scope:'Clicked studio workflow and async resource/race tests with synthetic DOM, audio, images and fake encoder chunks. Actual container export and browser codec compatibility are separate browser checks.',checks};fs.writeFileSync(path.join(__dirname,'audio-video-flow-verification.json'),JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out,null,2));process.exitCode=out.failed?1:0;
})();
