// New local page using the supplied audio pause/trim engine.
DarbyKit.tool({
 did:'The long pauses are trimmed.',minutes: 0,by:'math',
 notes:[['What is trimmed','Quiet stretches longer than your threshold are shortened. Review the output. Quiet speech can sound like silence.'],['Your original','The source file is never overwritten. A new WAV download is made.']],
 mount(root,kit){
  const def=this;
  kit.audioFlow({optionsTitle:'Keep the breathing room',fields:()=>[{id:'minimum',label:'Shorten pauses longer than (seconds)',type:'number',min:.3,max:30,value:1.5},{id:'keep',label:'Keep this much of each pause (seconds)',type:'number',min:.1,max:5,value:.6}],go:'Trim the silence',working:'Measuring the pauses.',run:async(v,ctx)=>{
   const minimum=Number(v.minimum),keep=Number(v.keep);if(!(minimum>0&&keep>=0&&keep<minimum))throw Error('Keep less than the minimum pause length.');
   const p=await ctx.jobs.call('pauses');const gaps=DarbyAudio.findPauses(p.frames,p.frameSec,{thresholdDb:p.thresholdDb,minPauseSec:minimum});
   const plan=DarbyAudio.planTrim(gaps,p.durationSec,{keepSec:keep,trimEnds:true});
   const out=await ctx.jobs.call('trim',{cuts:plan.cuts});
   return {title:'Your recording',suffix:'trimmed',wav:out.wav,did:def.did,say:[plan.cuts.length?'Removed '+DarbyShell.spoken(Math.max(0,p.durationSec-out.durationSec))+'. Listen to the result before using it.':'No clear pauses met the criteria. This WAV keeps the full duration.']};
  }});
 }
});
