// Captured-sample-timed microphone check. Nothing leaves this tab.
DarbyKit.tool({
 did:'Your microphone check is complete.', minutes:0, by:'math',
 notes:[['How it works','Two captured seconds measure the quiet room, followed by six seconds while you speak. The microphone stops automatically.'],['Limits','Signal activity, level, clipping and relative room noise are measured. This does not recognize words, certify studio quality or diagnose hearing.']],
 mount(root,kit){
  const status=kit.el('p',{id:'micStatus',role:'status','aria-live':'polite'}),results=kit.el('div',{id:'micResults'});
  const progress=kit.el('progress',{id:'micProgress',max:8,value:0,'aria-label':'Captured seconds, out of eight'});
  const meter=kit.el('p',{id:'micMeter',class:'hint',text:'Microphone is off.'});
  let active=null;
  function current(run){return active===run&&!run.cancelled;}
  function finishUi(run){if(active!==run)return;active=null;button.disabled=false;cancelButton.disabled=true;meter.textContent='Microphone is off.';}
  function cancel(message,quiet){
   const run=active;if(!run)return;run.cancelled=true;
   if(run.controller)run.controller.abort();
   if(run.recorder){try{run.recorder.stop();}catch(_){}}
   finishUi(run);progress.value=0;
   if(!quiet)kit.say(status,message||'Cancelled. No recording was kept. You can try again.');
  }
  function failure(run,error){
   if(!current(run))return;
   if(run.controller)run.controller.abort();
   if(run.recorder){try{run.recorder.stop();}catch(_){}}
   finishUi(run);progress.value=0;results.replaceChildren();
   kit.say(status,error.message||'The microphone check could not finish. Please try again.',true);
  }
  function completed(run){
   if(!current(run))return;
   if(!run.recorder){run.full=true;return;}
   try {
    const take=run.recorder.stop(),samples=take.channels&&take.channels[0],rate=take.sampleRate;
    if(!samples||!Number.isFinite(rate)||rate<=0||samples.length<8*rate-2)throw Error('Not enough microphone audio was captured. Keep this tab visible and try again.');
    if(!samples.every(Number.isFinite))throw Error('The microphone returned invalid samples. Reconnect it and try again.');
    const cut=Math.round(2*rate),last=Math.min(samples.length,Math.round(8*rate));
    const measured=DarbyAudio.assessMic(samples.subarray(0,cut),samples.subarray(cut,last),rate);
    finishUi(run);progress.value=8;render(measured,last/rate);
   }catch(error){failure(run,error);}
  }
  const button=kit.btn('Check my microphone',async()=>{
   if(active)return;
   const run={cancelled:false,recorder:null,full:false,controller:typeof AbortController==='function'?new AbortController():null};
   active=run;button.disabled=true;cancelButton.disabled=false;progress.value=0;results.replaceChildren();
   try {
    kit.say(status,'Allow the microphone, then stay quiet until the prompt changes.');
    meter.textContent='Waiting for microphone permission…';
    run.recorder=await kit.record({
     maxSec:8,signal:run.controller?run.controller.signal:undefined,
     onTime(seconds){
      if(!current(run))return;
      progress.value=Math.min(8,Math.max(0,seconds));
      if(seconds<2)kit.say(status,'Stay quiet — '+Math.max(1,Math.ceil(2-seconds))+' seconds of room sound left.');
      else if(seconds<8)kit.say(status,'Speak naturally — '+Math.max(1,Math.ceil(8-seconds))+' seconds left.');
     },
     onLevel(db){if(current(run))meter.textContent=Number.isFinite(db)?'Input peak: '+Math.round(db)+' dBFS.':'Waiting for audio samples…';},
     onFull(){completed(run);},onError(error){failure(run,error);}
    });
    if(!current(run)){run.recorder.stop();return;}
    kit.say(status,'Stay quiet — 2 seconds of room sound left.');
    if(run.full)completed(run);
   }catch(error){failure(run,error);}
  });
  button.id='micStart';
  const cancelButton=kit.btn('Cancel check',()=>cancel(),true);cancelButton.id='micCancel';cancelButton.disabled=true;
  function render(r,duration){
   results.replaceChildren(kit.el('h3',{text:'Your measured result'}));
   const levels={good:'Comfortable',low:'Too low',hot:'High — lower your input gain',clipping:'Clipping — lower your input gain',none:'Too little activity to measure'};
   const rooms={quiet:'Quiet relative to the measured activity',some:'Some background noise',noisy:'Background noise is strong',unknown:'Not enough activity to compare'};
   const rows=[['Captured',duration.toFixed(1)+' seconds'],['Activity above room level',r.heard?'Detected':'Not detected'],['Input level',levels[r.level]||'Not measured'],['Room',rooms[r.room]||'Not measured']];
   rows.forEach(([k,v])=>results.append(kit.el('p',{text:k+': '+v+'.'})));
   if(!r.heard)results.append(kit.el('p',{text:'Check your microphone is unmuted, speak a little closer, and repeat the check.'}));
   else if(r.level==='clipping'||r.level==='hot')results.append(kit.el('p',{text:'Lower the microphone input level or move slightly farther away, then check again.'}));
   else if(r.room==='noisy')results.append(kit.el('p',{text:'Try a quieter room or move the microphone closer to your voice, then check again.'}));
   kit.say(status,'Check complete. Nothing was uploaded.');
  }
  kit.panel('Before you record',[kit.el('p',{text:'Use your usual microphone position. Keep this tab visible. Stay quiet for two seconds, then speak for six. You can cancel at any time.'}),button,cancelButton,status,progress,meter,results]);
  window.addEventListener('pagehide',()=>cancel('Check stopped because you left the page.',true));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel('Check cancelled because the tab was hidden. Keep this page visible and try again.');});
  this.check=()=>{const fs=48000,n=new Float32Array(fs),s=Float32Array.from({length:fs*2},(_,i)=>Math.sin(i*2*Math.PI*220/fs)*.15);const r=DarbyAudio.assessMic(n,s,fs);if(!r.heard)throw Error('Signal measurement failed');return 'Deterministic activity measurement passed. This does not click Start or use a real microphone.';};
 }
});
