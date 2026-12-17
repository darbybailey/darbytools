/* Browser program compositor. Input and output stay in the tab; no X API calls. */
(function(g){
 'use strict';
 const base=document.currentScript.src.replace(/[^/]*$/,'');
 const dependency=()=>g.DarbyAVCore?Promise.resolve():new Promise((ok,bad)=>{const s=document.createElement('script');s.src=base+'audio-video-core.js';s.onload=ok;s.onerror=()=>bad(Error('The shared video recorder could not load.'));document.head.append(s);});
 async function mount(root,k,hooks={}){
  const E=k.el, note=t=>E('p',{class:'hint',text:t}), row=(label,input)=>E('label',{class:'field'},[E('span',{text:label}),input]);
  const status=E('p',{role:'status','aria-live':'polite',text:'Program output is local. Nothing is broadcasting.'});
  const title=E('input',{type:'text',maxlength:90,value:'My live desk','aria-label':'Program title'});
  const subtitle=E('input',{type:'text',maxlength:140,value:'','aria-label':'Program subtitle'});
  const scene=E('select',{'aria-label':'Program picture'},['title','camera','screen','clip'].map(v=>E('option',{value:v,text:({title:'Title card',camera:'Camera',screen:'Shared screen',clip:'Selected clip'})[v]})));
  const color=E('input',{type:'color',value:'#233c52','aria-label':'Program background'});
  const micVolume=E('input',{type:'range',min:0,max:1,step:.05,value:.8,'aria-label':'Microphone level'});
  const clipVolume=E('input',{type:'range',min:0,max:1,step:.05,value:.5,'aria-label':'Clip level'});
  const canvas=E('canvas',{width:1280,height:720,'aria-label':'Local program preview'});canvas.style.cssText='width:100%;max-width:960px;aspect-ratio:16/9;background:#233c52;border-radius:14px';
  const ctx=canvas.getContext('2d'), result=E('div'), meter=E('p',{class:'hint',text:'Microphone and screen audio are off.'});
  const camera=E('video',{muted:true,playsinline:true}), screen=E('video',{muted:true,playsinline:true}), clip=E('video',{controls:true,playsinline:true,preload:'metadata'});clip.style.maxWidth='100%';clip.hidden=true;camera.muted=true;screen.muted=true;
  let disposed=false,ac=null,bus=null,clipSource=null,clipGain=null,micSource=null,micGain=null,screenSource=null,screenGain=null;
  let camStream=null,micStream=null,screenStream=null,clipURL=null,outputURL=null,animation=0,capture=null,starting=false,recordRevision=0,recordStart=0,recordTimer=null,autoStop=null,testTone=null,testToneGain=null,revision=0,clipRevision=0,pending=new Set();
  const clipWaits=new Set();
  let core;
  const draw=()=>{
   if(disposed)return;
   const w=canvas.width,h=canvas.height;ctx.fillStyle=color.value;ctx.fillRect(0,0,w,h);
   const element=scene.value==='camera'?camera:scene.value==='screen'?screen:scene.value==='clip'?clip:null;
   if(element?.readyState>=2&&element.videoWidth){
    const scale=Math.min(w/element.videoWidth,h/element.videoHeight);const rw=element.videoWidth*scale,rh=element.videoHeight*scale;
    ctx.drawImage(element,(w-rw)/2,(h-rh)/2,rw,rh);
   }else if(scene.value!=='title'){
    ctx.fillStyle='#ffffff';ctx.font='24px sans-serif';ctx.fillText('Choose or enable this source first.',60,260);
   }
   ctx.fillStyle=scene.value==='title'?'rgba(0,0,0,.05)':'rgba(0,0,0,.70)';ctx.fillRect(0,h-166,w,166);
   ctx.fillStyle='#ffffff';ctx.font='bold 46px sans-serif';ctx.fillText(title.value.slice(0,90),54,h-96,w-108);
   ctx.font='26px sans-serif';ctx.fillText(subtitle.value.slice(0,140),56,h-45,w-112);
   if(capture?.active){ctx.fillStyle='#8e2530';ctx.fillRect(40,30,180,44);ctx.fillStyle='#fff';ctx.font='22px monospace';ctx.fillText('REC '+core.clock((performance.now()-recordStart)/1000),52,59);}
   animation=requestAnimationFrame(draw);
  };
  const stopTracks=s=>s?.getTracks().forEach(t=>t.stop());
  const disconnect=n=>{try{n?.disconnect();}catch(_){}};
  async function audio(){
   if(disposed)throw Error('The desk is closed.');
   if(!ac){const A=g.AudioContext||g.webkitAudioContext;if(!A)throw Error('This browser has no Web Audio support.');ac=new A();bus=ac.createMediaStreamDestination();}
   if(ac.state==='suspended')await ac.resume();
   if(ac.state!=='running')throw Error('Audio is paused. Press the button again to resume it.');
   if(disposed)throw Error('The desk is closed.');
   return ac;
  }
  const stopCamera=()=>{stopTracks(camStream);camStream=null;camera.srcObject=null;};
  const stopMic=()=>{disconnect(micSource);disconnect(micGain);micSource=micGain=null;stopTracks(micStream);micStream=null;meter.textContent='Microphone is off.';};
  const stopScreen=()=>{disconnect(screenSource);disconnect(screenGain);screenSource=screenGain=null;stopTracks(screenStream);screenStream=null;screen.srcObject=null;};
  function stopTone(){if(testTone){try{testTone.stop();}catch(_){}disconnect(testTone);testTone=null;}disconnect(testToneGain);testToneGain=null;}
  function cleanup(){if(disposed)return;disposed=true;revision++;recordRevision++;clipRevision++;starting=false;clearInterval(recordTimer);clearTimeout(autoStop);cancelAnimationFrame(animation);capture?.cancel();stopTone();stopCamera();stopMic();stopScreen();clipWaits.forEach(cancel=>cancel());clipWaits.clear();clip.pause();clip.removeAttribute('src');clip.load();result.querySelectorAll('video').forEach(v=>{v.pause();v.removeAttribute('src');v.load();});disconnect(clipSource);disconnect(clipGain);[clipURL,outputURL].filter(Boolean).forEach(u=>URL.revokeObjectURL(u));clipURL=outputURL=null;if(bus)stopTracks(bus.stream);if(ac)ac.close().catch(()=>{});document.removeEventListener('visibilitychange',hidden);}
  hooks.registerCleanup?.(cleanup);g.addEventListener('pagehide',cleanup,{once:true});
  async function acquire(kind,fn,apply){
   if(disposed||document.hidden||pending.has(kind))return;pending.add(kind);const rev=revision,valid=()=>!disposed&&!document.hidden&&rev===revision;
   const release=stream=>{if(kind==='camera'&&camStream===stream)stopCamera();else if(kind==='microphone'&&micStream===stream)stopMic();else if(kind==='screen'&&screenStream===stream)stopScreen();else stopTracks(stream);};
   try{const stream=await fn();if(!valid()){stopTracks(stream);return;}try{await apply(stream,valid);if(!valid())release(stream);}catch(e){release(stream);throw e;}}
   catch(e){if(valid())k.say(status,e.name==='NotAllowedError'?'Permission was not granted. You can still use the title card.':e.message,true);}
   finally{pending.delete(kind);}
  }
  async function micOn(){if(micStream){stopMic();return;}await acquire('microphone',()=>navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false}),async (stream,valid)=>{
   await audio();if(!valid())return;micStream=stream;micSource=ac.createMediaStreamSource(stream);micGain=ac.createGain();micGain.gain.value=Number(micVolume.value);micSource.connect(micGain).connect(bus);meter.textContent='Microphone is in the program mix. Local monitor is off to prevent feedback.';k.say(status,'Microphone ready; nothing is being sent to X.');
  });}
  async function cameraOn(){if(camStream){stopCamera();return;}await acquire('camera',()=>navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720}},audio:false}),async (stream,valid)=>{camStream=stream;camera.srcObject=stream;await camera.play();if(!valid())return;scene.value='camera';k.say(status,'Camera ready in the local program.');});}
  async function screenOn(){if(!navigator.mediaDevices?.getDisplayMedia){k.say(status,'Screen capture is unavailable in this browser.',true);return;}
   await acquire('screen',()=>navigator.mediaDevices.getDisplayMedia({video:true,audio:true}),async (stream,valid)=>{stopScreen();screenStream=stream;screen.srcObject=stream;await screen.play();if(!valid())return;scene.value='screen';if(stream.getAudioTracks().length){await audio();if(!valid())return;screenSource=ac.createMediaStreamSource(stream);screenGain=ac.createGain();screenGain.gain.value=.8;screenSource.connect(screenGain).connect(bus);}const track=stream.getVideoTracks()[0];if(!track)throw Error('The browser supplied no screen video track.');track.addEventListener('ended',()=>{if(screenStream===stream){stopScreen();if(scene.value==='screen')scene.value='title';}},{once:true});k.say(status,'Shared screen selected. '+(stream.getAudioTracks().length?'Its audio is in the mix.':'The browser supplied no screen audio.'));});
  }
  async function openClip(file){if(disposed)return;if(capture||starting)throw Error('Finish the recording before replacing its clip.');if(!core)throw Error('The shared recorder is still loading. Try again shortly.');core.fileCheck(file,'audio');if(!/^(audio|video)\//.test(file.type))throw Error('Choose an audio or video file.');const rev=++clipRevision;const url=URL.createObjectURL(file);const old=clipURL;clip.pause();clip.src=url;
   try{await new Promise((ok,bad)=>{let settled=false;const timer=setTimeout(()=>done(Error('The clip could not be decoded.')),10000);const done=error=>{if(settled)return;settled=true;clearTimeout(timer);clip.removeEventListener('loadedmetadata',okOnce);clip.removeEventListener('error',fail);clipWaits.delete(cancel);error?bad(error):ok();};const okOnce=()=>done();const fail=()=>done(Error('This browser cannot decode the selected clip.'));const cancel=()=>done(Error('Clip selection was cancelled.'));clipWaits.add(cancel);clip.addEventListener('loadedmetadata',okOnce);clip.addEventListener('error',fail);clip.load();});if(disposed||rev!==clipRevision){URL.revokeObjectURL(url);return;}if(!Number.isFinite(clip.duration)||clip.duration<=0||clip.duration>3600)throw Error('Use a finite clip up to one hour.');await audio();if(disposed||rev!==clipRevision){URL.revokeObjectURL(url);return;}if(!clipSource){clipSource=ac.createMediaElementSource(clip);clipGain=ac.createGain();clipSource.connect(clipGain).connect(bus);}clipGain.gain.value=Number(clipVolume.value);clipURL=url;if(old)URL.revokeObjectURL(old);clip.hidden=false;scene.value=file.type.startsWith('video/')?'clip':'title';k.say(status,'Clip ready. Use its Play control; audio goes into the program, without local feedback.');}
   catch(e){URL.revokeObjectURL(url);if(!disposed&&rev===clipRevision){clip.removeAttribute('src');clip.load();clip.hidden=true;if(old)URL.revokeObjectURL(old);clipURL=null;}throw e;}
  }
  const clipInput=E('input',{type:'file',accept:'audio/*,video/*','aria-label':'Owned program clip'});
  clipInput.addEventListener('change',async()=>{try{if(clipInput.files[0])await openClip(clipInput.files[0]);}catch(e){if(!disposed)k.say(status,e.message,true);}});
  micVolume.addEventListener('input',()=>{if(micGain)micGain.gain.value=Number(micVolume.value);});clipVolume.addEventListener('input',()=>{if(clipGain)clipGain.gain.value=Number(clipVolume.value);});
  const consent=E('input',{type:'checkbox','aria-label':'Permission for program recording'});
  async function record(test=false){
   if(capture||starting||disposed)return;
   starting=true;const ticket=++recordRevision;let ownedStream=null,current=null;
   const valid=()=>!disposed&&ticket===recordRevision;
   start.disabled=testBtn.disabled=true;stop.disabled=false;
   try{
    if(!core)throw Error('The shared recorder is still loading. Try again shortly.');
    if(!test&&!consent.checked)throw Error('Confirm that you have permission to record the chosen sources.');
    if(!g.MediaRecorder||!canvas.captureStream)throw Error('This browser cannot record the program. You can still use the desk and preview.');
    await audio();
    if(!valid())return;
    const format=core.mimeType(t=>MediaRecorder.isTypeSupported(t));
    if(test){revision++;stopCamera();stopMic();stopScreen();clip.pause();scene.value='title';testTone=ac.createOscillator();testToneGain=ac.createGain();testToneGain.gain.value=.05;testTone.frequency.value=440;testTone.connect(testToneGain).connect(bus);testTone.start();}
    ownedStream=canvas.captureStream(25);for(const track of bus.stream.getAudioTracks())ownedStream.addTrack(track.clone());
    current=core.capture(ownedStream,(s,o)=>new MediaRecorder(s,o),format.mime);capture=current;recordStart=performance.now();current.start();starting=false;
    start.disabled=testBtn.disabled=true;stop.disabled=false;k.say(status,test?'Recording a five-second synthetic test…':'Recording locally. Keep this tab visible.');
    autoStop=setTimeout(()=>current.finish(),test?5000:600000);
    recordTimer=setInterval(()=>k.say(status,'Local recording '+core.clock((performance.now()-recordStart)/1000)+(test?' · synthetic test':' · ten-minute limit')),1000);
    const take=await current.done;const wallSeconds=Number(((performance.now()-recordStart)/1000).toFixed(2));clearInterval(recordTimer);clearTimeout(autoStop);stopTone();if(capture===current)capture=null;ownedStream=null;clip.pause();
    if(!valid())return;
    if(take.cancelled){k.say(status,'Recording cancelled; no output saved.');return;}
    if(take.error)throw Error(take.error);
    if(!take.bytes)throw Error('The browser produced no video bytes.');
    const blob=new Blob(take.parts,{type:format.mime});if(outputURL)URL.revokeObjectURL(outputURL);outputURL=URL.createObjectURL(blob);
    const video=E('video',{controls:true,playsinline:true,src:outputURL,'aria-label':'Recorded program'});video.style.width='100%';
    const receipt={schema_version:1,tool:'X Live Desk',mode:test?'synthetic_browser_test':'local_recording',broadcast_verified:false,mime:format.mime,bytes:blob.size,width:1280,height:720,wall_seconds:wallSeconds,media_duration_verified:false,created_utc:new Date().toISOString()};
    result.replaceChildren(E('h3',{text:'Your local recording'}),video,E('a',{class:'btn',href:outputURL,download:(test?'synthetic-test':'darby-live-desk')+'.'+format.extension,text:'Download program video'}),k.btn('Save recording receipt',()=>k.saveText('live-desk-receipt.json',JSON.stringify(receipt,null,2),'application/json'),true),note('This file has not been broadcast or posted. The download format matches the browser encoder.'));
    k.say(status,'Recorded '+blob.size.toLocaleString()+' bytes. Play it here before sharing.');
   }catch(e){if(current){current.cancel();if(capture===current)capture=null;}if(ownedStream)stopTracks(ownedStream);if(ticket===recordRevision){stopTone();clearInterval(recordTimer);clearTimeout(autoStop);if(valid())k.say(status,e.message,true);}}
   finally{if(ticket===recordRevision){starting=false;start.disabled=testBtn.disabled=disposed||!core;stop.disabled=true;}}
  }
  function cancelStarting(){if(!starting)return;recordRevision++;starting=false;start.disabled=testBtn.disabled=disposed||!core;stop.disabled=true;}
  const start=k.btn('Record my program',()=>record(false)),testBtn=k.btn('Record a five-second test',()=>record(true),true),stop=k.btn('Finish recording',()=>{if(capture)capture.finish();else{cancelStarting();k.say(status,'Recording start cancelled.');}},true);stop.disabled=true;start.disabled=testBtn.disabled=true;
  function releaseSources(message){
   // A completed recording remains available. Late permission grants are discarded.
   revision++;cancelStarting();if(capture)capture.finish();
   stopTone();stopCamera();stopMic();stopScreen();clip.pause();scene.value='title';
   k.say(status,message);
  }
  function hidden(){
   if(!document.hidden)return;
   if(capture||starting||camStream||micStream||screenStream||pending.size){
    releaseSources('Studio sources released because the tab was hidden. Enable them again to resume.');
   }else clip.pause();
  }
  document.addEventListener('visibilitychange',hidden);
  const stopAll=k.btn('Release camera, mic and screen',()=>releaseSources('Devices released. Pending permission requests will be discarded.'),true);
  k.panel('Program studio',[note('Compose a local 720p program, mix a microphone with an owned clip, and keep a recording. Choose sources explicitly; no credentials or cloud service are involved.'),row('Program title',title),row('Subtitle or credit',subtitle),row('Picture',scene),row('Background',color),canvas,k.btn('Full-screen program',()=>{if(canvas.requestFullscreen)canvas.requestFullscreen().catch(e=>k.say(status,e.message,true));else k.say(status,'Fullscreen is unavailable in this browser.',true);},true)]);
  k.panel('Choose your sources',[k.btn('Turn camera on or off',cameraOn,true),k.btn('Turn microphone on or off',micOn,true),k.btn('Choose a screen or tab',screenOn,true),stopAll,row('Microphone gain',micVolume),row('Owned audio or video clip (up to 64 MiB)',clipInput),row('Clip gain',clipVolume),clip,meter]);
  k.panel('Record and hand off',[E('label',{},[consent,E('span',{text:' I have permission to record everyone and every source in this program.'})]),start,stop,k.btn('Cancel recording',()=>{if(capture)capture.cancel();else{cancelStarting();k.say(status,'Recording start cancelled.');}},true),E('details',{},[E('summary',{text:'Test recording without camera or microphone access'}),note('A synthetic tone and title card are generated in this tab. No physical device is used.'),testBtn]),status,result,note('For an actual X broadcast, open X Live Studio/Producer in your own account and use its supported source workflow. This desk does not turn on a broadcast, store a stream key, or claim that X received your video.'),E('a',{class:'btn quiet',href:'https://x.com/i/live-studio',target:'_blank',rel:'noopener noreferrer',text:'Open X Live Studio'}),E('a',{href:'https://help.x.com/en/using-x/how-to-use-live-producer',target:'_blank',rel:'noopener noreferrer',text:'X’s current source and encoder instructions'}),k.btn('Save show plan',()=>{const plan={schema_version:1,created_utc:new Date().toISOString(),title:title.value,subtitle:subtitle.value,picture:scene.value,show:hooks.getShow?.()||{},delivery:'manual_in_X_or_encoder',broadcast_verified:false};k.saveText('darby-live-show-plan.json',JSON.stringify(plan,null,2),'application/json');},true)]);
  try{await dependency();core=g.DarbyAVCore;if(!core)throw Error('The shared recorder did not initialize.');if(!ctx)throw Error('This browser cannot draw the program preview.');if(!disposed){start.disabled=testBtn.disabled=false;draw();}}catch(e){if(!disposed)k.say(status,e.message,true);start.disabled=testBtn.disabled=true;}
  return cleanup;
 }
 g.DarbyLiveDesk={mount};
})(window);
