'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert'),crypto=require('crypto'),cp=require('child_process');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'extensions/x-skin'),read=name=>fs.readFileSync(path.join(dir,name),'utf8');
const S=require(path.join(dir,'settings.js')),checks=[];
async function test(name,fn){try{await fn();checks.push({name,status:'passed'});}catch(e){checks.push({name,status:'failed',error:e.stack});}}
function fakeRoot(){const attrs=new Map(),styles=new Map();return {attrs,styles,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),style:{setProperty:(k,v)=>styles.set(k,v),removeProperty:k=>styles.delete(k)}};}
function content({settings,readError=false,deferred=false,noRoot=false}={}) {
  const html=fakeRoot(),listeners={},ready={};let resolve,reject;
  const pending=deferred?new Promise((yes,no)=>{resolve=yes;reject=no}):readError?Promise.reject(Error('storage unavailable')):Promise.resolve({[S.KEY]:settings});
  const context={DarbyXSkin:S,document:{documentElement:noRoot?null:html,addEventListener:(name,fn)=>{ready[name]=fn;}},chrome:{storage:{local:{get:key=>{assert.equal(key,S.KEY);return pending;}},onChanged:{addListener:fn=>{listeners.changed=fn;}}}}};
  vm.runInNewContext(read('content.js'),context,{filename:'content.js'});
  return {html,context,listeners,ready,resolve,reject};
}
const settle=async()=>{await Promise.resolve();await Promise.resolve();await Promise.resolve();};
(async()=>{
 await test('Manifest V3 uses storage only and exactly the x.com top frame',()=>{
  const m=JSON.parse(read('manifest.json'));assert.equal(m.manifest_version,3);assert.deepEqual(m.permissions,['storage']);assert.deepEqual(m.content_scripts[0].matches,['https://x.com/*']);assert.equal(m.content_scripts[0].all_frames,false);assert.equal(m.content_scripts[0].world,'ISOLATED');assert(!m.background&&!m.host_permissions&&!m.externally_connectable&&!m.web_accessible_resources);assert(m.content_security_policy.extension_pages.includes("connect-src 'none'"));
  for(const f of [...m.content_scripts[0].js,...m.content_scripts[0].css,m.action.default_popup])assert(fs.existsSync(path.join(dir,f)));
 });
 await test('Settings reject extra properties and clamp numeric inputs',()=>{
  const a=S.sanitize({theme:'url(https://invalid.test)',fontScale:100,lineHeight:-100,hideRightRail:'yes',enabled:false,unknown:'ignored'});
  assert.equal(a.theme,'rose');assert.equal(a.fontScale,1.4);assert.equal(a.lineHeight,1.4);assert.equal(a.hideRightRail,false);assert.equal(a.enabled,false);assert(!('unknown'in a));assert.equal(S.sanitize({fontScale:Infinity}).fontScale,1.1);assert.equal(S.sanitize({theme:'__proto__'}).theme,'rose');assert.deepEqual(S.sanitize(null),{...S.DEFAULTS});assert(S.THEMES.lilac);
 });
 await test('Initial local settings affect only own root attributes and styles',async()=>{
  const t=content({settings:{theme:'garden',fontScale:1.2,hideRightRail:true}});t.html.attrs.set('data-owner','keep');t.html.styles.set('--owner-color','pink');await settle();
  assert.equal(t.html.attrs.get('data-darby-x-theme'),'garden');assert.equal(t.html.attrs.get('data-darby-x-quiet-rail'),'true');assert.equal(t.html.styles.get('--darby-x-font'),'18px');assert.equal(t.html.attrs.get('data-owner'),'keep');assert.equal(t.html.styles.get('--owner-color'),'pink');
 });
 await test('Storage updates apply; unrelated or sync changes are ignored',async()=>{
  const t=content();await settle();t.listeners.changed({[S.KEY]:{newValue:{theme:'rose',hideViews:true}}},'local');assert.equal(t.html.attrs.get('data-darby-x-theme'),'rose');assert.equal(t.html.attrs.get('data-darby-x-quiet-views'),'true');
  t.listeners.changed({[S.KEY]:{newValue:{theme:'paper'}}},'sync');assert.equal(t.html.attrs.get('data-darby-x-theme'),'rose');t.listeners.changed({other:{newValue:1}},'local');assert.equal(t.html.attrs.get('data-darby-x-theme'),'rose');
 });
 await test('Turning off removes every extension style and keeps unrelated state',async()=>{
  const t=content();await settle();t.html.attrs.set('data-owner','keep');t.html.styles.set('--owner-color','pink');t.listeners.changed({[S.KEY]:{newValue:{enabled:false}}},'local');assert.deepEqual([...t.html.attrs],[['data-owner','keep']]);assert.deepEqual([...t.html.styles],[['--owner-color','pink']]);
 });
 await test('Storage read failure leaves the page unchanged',async()=>{
  const t=content({readError:true});await settle();assert.equal(t.html.attrs.size,0);assert.equal(t.html.styles.size,0);
 });
 await test('A stale read cannot overwrite a newer settings event',async()=>{
  const t=content({deferred:true});t.listeners.changed({[S.KEY]:{newValue:{theme:'paper'}}},'local');t.resolve({[S.KEY]:{theme:'night'}});await settle();assert.equal(t.html.attrs.get('data-darby-x-theme'),'paper');
 });
 await test('A failing initial read cannot overwrite a later valid change',async()=>{
  const t=content({deferred:true});t.listeners.changed({[S.KEY]:{newValue:{theme:'rose'}}},'local');t.reject(Error('read failed'));await settle();assert.equal(t.html.attrs.get('data-darby-x-theme'),'rose');
 });
 await test('document_start waits safely for the document root',async()=>{
  const t=content({noRoot:true,settings:{theme:'garden'}});await settle();assert.equal(t.html.attrs.size,0);t.context.document.documentElement=t.html;t.ready.DOMContentLoaded();assert.equal(t.html.attrs.get('data-darby-x-theme'),'garden');
 });
 await test('Popup saves validated local settings and Reset restores defaults',async()=>{
  const nodes={},saved=[];
  for(const name of Object.keys(S.DEFAULTS))nodes[name]={type:typeof S.DEFAULTS[name]==='boolean'?'checkbox':typeof S.DEFAULTS[name]==='number'?'range':'select-one',value:'',checked:false,events:{},addEventListener(type,fn){this.events[type]=fn;}};
  for(const name of ['fontValue','lineValue','status','settings','reset'])nodes[name]={value:'',textContent:'',events:{},addEventListener(type,fn){this.events[type]=fn;}};
  const c={DarbyXSkin:S,document:{getElementById:id=>nodes[id]},chrome:{storage:{local:{get:()=>Promise.resolve({[S.KEY]:{theme:'garden'}}),set:async value=>saved.push(value)}}}};
  vm.runInNewContext(read('popup.js'),c);await settle();assert.equal(nodes.theme.value,'garden');nodes.fontScale.value='99';nodes.hideViews.checked=true;nodes.settings.events.submit({preventDefault(){}});await settle();assert.equal(saved[0][S.KEY].fontScale,1.4);assert.equal(saved[0][S.KEY].hideViews,true);nodes.reset.events.click();await settle();assert.deepEqual(saved[1][S.KEY],{...S.DEFAULTS});assert(nodes.status.textContent.includes('Saved locally'));
 });
 await test('Every stylesheet selector requires extension enablement',()=>{
  const css=read('skin.css').replace(/\/\*[\s\S]*?\*\//g,'');for(const match of css.matchAll(/([^{}]+)\{/g))for(const selector of match[1].trim().split(','))assert(selector.trim().startsWith('html[data-darby-x-enabled="true"]'),selector);
 });
 await test('Content code has no network, scraping or account APIs',()=>{
  for(const name of ['settings.js','content.js','popup.js']){const s=read(name);new vm.Script(s,{filename:name});assert(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|eval)\s*\(|\bimport\s*\(|document\.cookie|\.tabs\b|\.webRequest\b|\.sendMessage\(/.test(s),name);}
  assert(!/querySelector|innerText|textContent|innerHTML|outerHTML|localStorage/.test(read('content.js')));
 });
 await test('Extension archive contains exactly the reviewed source with matching bytes',()=>{
  const zip=path.join(root,'downloads/DarbyTools_X_Skin.zip'),receipt=JSON.parse(read('PACKAGE.json'));
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex'),receipt.sha256);
  const info=JSON.parse(cp.execFileSync('python3',['-c','import zipfile,json,sys,hashlib; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n:hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist()}))',zip],{encoding:'utf8'}));
  assert.equal(Object.keys(info).length,receipt.files.length);for(const f of receipt.files)assert.equal(info['DarbyTools_X_Skin/'+f],crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,f))).digest('hex'));assert.equal(receipt.installed,false);assert.equal(receipt.store_published,false);
 });
 await test('Tool page offers local source ZIP and registers a real mount',()=>{
  let def;vm.runInNewContext(fs.readFileSync(path.join(root,'tools/x-skin.js'),'utf8'),{DarbyKit:{tool:x=>{def=x;}}});assert.equal(typeof def.mount,'function');const s=fs.readFileSync(path.join(root,'tools/x-skin.js'),'utf8');assert(s.includes('/downloads/DarbyTools_X_Skin.zip'));assert(s.includes('DarbyXSkin'));assert(!s.includes('DarbyExtras.open'));
 });
 const out={tested_at_utc:new Date().toISOString(),passed:checks.filter(x=>x.status==='passed').length,failed:checks.filter(x=>x.status==='failed').length,scope:'Local settings, permission, cosmetic-scope, failure/retry and source-archive checks. No extension installed or authenticated X session tested.',checks};
 fs.writeFileSync(path.join(__dirname,'x-skin-verification.json'),JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out,null,2));process.exitCode=out.failed?1:0;
})();
