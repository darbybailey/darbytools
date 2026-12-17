/* Clicked Mic Check flow with synthetic permission/device events; no live hardware. */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const root=path.resolve(__dirname,'..'),A=require(path.join(root,'shared/audio-core.js')),checks=[];
async function test(name,fn){try{await fn();checks.push({name,status:'passed'});}catch(e){checks.push({name,status:'failed',error:e.stack});}}
const settle=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
function harness(options={}) {
 const nodes=[],events={},timers=new Map(),stats={permission:0,stopped:0,closed:0},processors=[],trackEvents={};let timerId=0,definition,permission=async()=>stream;
 class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;this.hidden=false;this.classList={toggle(){}};nodes.push(this);}
  setAttribute(k,v){this[k]=v;}
  appendChild(node){this.children.push(node);return node;}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;this.textContent='';}
  addEventListener(name,fn){(this.events[name]||(this.events[name]=[])).push(fn);}
 }
 const track={stop(){stats.stopped++;},addEventListener(name,fn){trackEvents[name]=fn;},removeEventListener(name,fn){if(trackEvents[name]===fn)delete trackEvents[name];}};
 const stream={getTracks:()=>[track]};
 class AudioContext {
  constructor(){if(options.constructorFailure)throw Error('AudioContext setup failed');this.sampleRate=1000;this.state=options.resumeFailure?'suspended':'running';this.audioWorklet={addModule:()=>options.workletWait?options.workletWait.promise:Promise.reject(Error('Fallback test'))};}
  async resume(){throw Error('AudioContext resume failed');}
  createMediaStreamSource(){return {connect(){},disconnect(){}};}
  createGain(){return {gain:{value:1},connect(){},disconnect(){}};}
  createScriptProcessor(){if(options.processorFailure)throw Error('No audio capture processor');const node={connect(){},disconnect(){},onaudioprocess:null};processors.push(node);return node;}
  close(){stats.closed++;return Promise.resolve();}
 }
 const document={currentScript:{src:'http://localhost/shared/kit.js'},hidden:false,createElement:tag=>new Element(tag),createTextNode:text=>({textContent:String(text),children:[]}),addEventListener:(name,fn)=>{events[name]=fn;}};
 const context={console,Float32Array,Uint8Array,ArrayBuffer,Math,Date,Map,Set,URL,Blob,Promise,AbortController,Number,String,Object,Error,document,navigator:{mediaDevices:{getUserMedia:()=>{stats.permission++;return permission();}}},AudioContext,DarbyKeep:{},DarbyAI:{},DarbyShell:{},DarbyAudio:A,DARBY_SITE:{tools:[]},setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id),addEventListener:(name,fn)=>{events[name]=fn;}};
 context.window=context;vm.createContext(context);vm.runInContext(fs.readFileSync(path.join(root,'shared/kit.js'),'utf8'),context);
 const kit=context.DarbyKit,rootNode=new Element('main');kit.tool=def=>{definition=def;};kit.panel=(title,kids)=>{const panel=new Element('section');panel.append(...kids);rootNode.append(panel);return panel;};
 vm.runInContext(fs.readFileSync(path.join(root,'tools/mic-check.js'),'utf8'),context);definition.mount(rootNode,kit);
 const byId=id=>nodes.find(n=>n.id===id),text=node=>node.textContent+node.children.map(text).join(' ');
 return {context,kit,stats,events,timers,trackEvents,stream,processors,byId,text,definition,setPermission:fn=>{permission=fn;},click:id=>byId(id).events.click[0](),feed(samples){const node=processors[processors.length-1];node.onaudioprocess({inputBuffer:{getChannelData:()=>samples}});},noise(seconds){this.feed(new Float32Array(seconds*1000));},signal(seconds,amp=.15){this.feed(Float32Array.from({length:seconds*1000},(_,i)=>Math.sin(i*2*Math.PI*70/1000)*amp));}};
}
async function start(h){await h.click('micStart');await settle();}
(async()=>{
 await test('Opening Mic Check does not request a microphone or fabricate a result',()=>{const h=harness();assert.equal(h.stats.permission,0);assert.equal(h.byId('micStart').disabled,false);assert.equal(h.byId('micCancel').disabled,true);assert.equal(h.text(h.byId('micResults')),'');h.definition.check();assert.equal(h.stats.permission,0);assert.equal(h.text(h.byId('micResults')),'');});
 await test('Clicked flow counts captured samples, prompts at two seconds and stops at eight',async()=>{
  const h=harness();await start(h);assert.equal(h.stats.permission,1);assert(h.byId('micStatus').textContent.includes('Stay quiet'));h.noise(1);assert(h.byId('micStatus').textContent.includes('1 seconds'));h.noise(1);assert(h.byId('micStatus').textContent.includes('Speak naturally'));assert.equal(h.byId('micProgress').value,2);h.signal(6);assert.equal(h.stats.stopped,1);assert.equal(h.stats.closed,1);assert.equal(h.byId('micProgress').value,8);assert(h.text(h.byId('micResults')).includes('Detected'));assert(h.text(h.byId('micResults')).includes('8.0 seconds'));assert.equal(h.byId('micStart').disabled,false);assert.equal(h.byId('micCancel').disabled,true);assert.equal(h.timers.size,0);
 });
 await test('Double-click cannot open two simultaneous microphone requests',async()=>{const h=harness(),p=deferred();h.setPermission(()=>p.promise);const first=h.click('micStart');h.click('micStart');assert.equal(h.stats.permission,1);p.resolve(h.stream);await first;h.click('micCancel');assert.equal(h.stats.stopped,1);});
 await test('Permission denial is visible and a later retry succeeds',async()=>{
  const h=harness();h.setPermission(async()=>{const e=Error('denied');e.name='NotAllowedError';throw e;});await start(h);assert(h.byId('micStatus').textContent.includes('not allowed'));assert.equal(h.byId('micStart').disabled,false);assert.equal(h.stats.stopped,0);h.setPermission(async()=>h.stream);await start(h);h.noise(2);h.signal(6);assert(h.byId('micStatus').textContent.includes('Check complete'));assert.equal(h.stats.permission,2);
 });
 await test('Cancel while permission is pending releases a late grant without starting capture',async()=>{
  const h=harness(),p=deferred();h.setPermission(()=>p.promise);const request=h.click('micStart');h.click('micCancel');assert(h.byId('micStatus').textContent.includes('Cancelled'));p.resolve(h.stream);await request;await settle();assert.equal(h.stats.stopped,1);assert.equal(h.processors.length,0);assert.equal(h.text(h.byId('micResults')),'');assert.equal(h.byId('micStart').disabled,false);
 });
 await test('Cancel mid-capture stops tracks once and discards late samples',async()=>{const h=harness();await start(h);h.noise(1);h.click('micCancel');h.signal(6);assert.equal(h.stats.stopped,1);assert.equal(h.stats.closed,1);assert.equal(h.byId('micProgress').value,0);assert.equal(h.text(h.byId('micResults')),'');assert.equal(h.timers.size,0);});
 await test('Leaving the page releases the microphone',async()=>{const h=harness();await start(h);h.events.pagehide();assert.equal(h.stats.stopped,1);assert.equal(h.stats.closed,1);assert.equal(h.timers.size,0);});
 await test('Hiding the tab cancels instead of producing a mistimed sample',async()=>{const h=harness();await start(h);h.context.document.hidden=true;h.events.visibilitychange();assert.equal(h.stats.stopped,1);assert(h.byId('micStatus').textContent.includes('tab was hidden'));assert.equal(h.text(h.byId('micResults')),'');});
 await test('AudioContext construction failure releases the acquired microphone',async()=>{const h=harness({constructorFailure:true});await start(h);assert.equal(h.stats.stopped,1);assert.equal(h.stats.closed,0);assert.equal(h.byId('micStart').disabled,false);assert.equal(h.byId('micCancel').disabled,true);});
 await test('AudioContext resume failure closes its context and microphone',async()=>{const h=harness({resumeFailure:true});await start(h);assert.equal(h.stats.stopped,1);assert.equal(h.stats.closed,1);assert(h.byId('micStatus').textContent.includes('resume failed'));});
 await test('Worklet and fallback failure closes all resources',async()=>{const h=harness({processorFailure:true});await start(h);assert.equal(h.stats.stopped,1);assert.equal(h.stats.closed,1);assert.equal(h.timers.size,0);assert.equal(h.byId('micStart').disabled,false);});
 await test('Cancel during worklet loading never creates a late fallback',async()=>{const wait=deferred(),h=harness({workletWait:wait});const request=h.click('micStart');await settle();h.click('micCancel');wait.reject(Error('load failed'));await request;assert.equal(h.stats.stopped,1);assert.equal(h.stats.closed,1);assert.equal(h.processors.length,0);});
 await test('A stalled capture times out and releases resources',async()=>{const h=harness();await start(h);assert.equal(h.timers.size,1);const timer=[...h.timers.values()][0];assert.equal(timer.ms,13000);timer.fn();assert.equal(h.stats.stopped,1);assert.equal(h.stats.closed,1);assert(h.byId('micStatus').textContent.includes('stalled'));assert.equal(h.text(h.byId('micResults')),'');});
 await test('Device disconnection fails without an incomplete result',async()=>{const h=harness();await start(h);h.noise(1);h.trackEvents.ended();assert.equal(h.stats.stopped,1);assert(h.byId('micStatus').textContent.includes('disconnected'));assert.equal(h.text(h.byId('micResults')),'');});
 await test('Short or invalid samples are rejected even if a recorder reports completion',async()=>{
  for(const invalid of [false,true]){const h=harness();let opts,stops=0;h.kit.record=async x=>{opts=x;const samples=new Float32Array(invalid?8000:3000);if(invalid)samples[500]=NaN;return {stop(){stops++;return {sampleRate:1000,channels:[samples]};}};};await start(h);opts.onFull();assert.equal(h.text(h.byId('micResults')),'');assert(h.byId('micStatus').textContent.includes(invalid?'invalid samples':'Not enough'));assert(stops>=1);assert.equal(h.byId('micStart').disabled,false);}
 });
 await test('Silence reports missing activity with a practical retry instruction',async()=>{const h=harness();await start(h);h.noise(8);const text=h.text(h.byId('micResults'));assert(text.includes('Not detected'));assert(text.includes('unmuted'));assert.equal(h.stats.stopped,1);});
 await test('Clipping produces a gain-reduction instruction',async()=>{const h=harness();await start(h);h.noise(2);h.feed(new Float32Array(6000).fill(.999));const text=h.text(h.byId('micResults'));assert(text.includes('Clipping'));assert(text.includes('Lower the microphone input level'));});
 await test('A second complete check replaces old results and stops its new stream',async()=>{const h=harness();await start(h);h.noise(2);h.signal(6);await start(h);assert.equal(h.text(h.byId('micResults')),'');h.noise(8);assert.equal(h.stats.permission,2);assert.equal(h.stats.stopped,2);assert.equal(h.stats.closed,2);assert(h.text(h.byId('micResults')).includes('Not detected'));assert.equal(h.timers.size,0);});
 const out={tested_at_utc:new Date().toISOString(),passed:checks.filter(x=>x.status==='passed').length,failed:checks.filter(x=>x.status==='failed').length,scope:'Clicked Mic Check workflow with synthetic microphone permission, AudioContext, samples and device events. No real microphone or browser permission prompt was exercised.',checks};fs.writeFileSync(path.join(__dirname,'mic-flow-verification.json'),JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out,null,2));process.exitCode=out.failed?1:0;
})();
