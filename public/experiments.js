/* Darby Tools. Optional sensors stay off until the user starts a turn. */
(() => {
  'use strict';
  const hint = (ui, text) => ui.el('p',{class:'hint',text});

  function motion(ui, steady) {
    const {actions, button, el, panel, say} = ui;
    const msg = ui.status();
    const target = 6;
    const span = 4000;
    const bar = el('progress',{max:100,value:0,'aria-label':steady?'Time held':'Turn progress'});
    const label = el('p',{class:'metric',text:steady?'4 seconds':'0 of 6'});
    const log = el('ol',{'aria-label':'Recent turns'});
    const turns = [];
    let sequence = 0, timer, mode, pointer, baseline, lastRead, start, points, pulses;
    let movement, lastPulse, origin;
    const fallback = steady ? 'Try the pointer.' : 'Try taps.';
    const demo = button('Try example',()=>begin('Demo'),true);
    const sensor = button('Use motion sensor',()=>begin('Sensor'));
    const manual = button(steady?'Use pointer':'Use taps',()=>begin(steady?'Pointer':'Taps'));
    const stop = button('Stop',()=>cancel('Turn canceled.'),true);
    const pad = button(steady?'Press and hold here':'Tap once',()=>{
      if (mode==='Taps') pulse();
    });
    const clear = button('Clear turns',()=>{
      turns.length=0;
      log.replaceChildren();
      cancel('Past turns cleared.');
    },true);
    const save = button('Save turns',()=>{
      const rows = turns.map(({number,kind,result})=>[number,kind,result].join(','));
      ui.download(steady?'hold-still.csv':'shake-together.csv',
        ['turn,mode,'+(steady?'game_points':'pulses'),...rows].join('\r\n'),'text/csv;charset=utf-8');
    },true);

    function controls(active) {
      stop.disabled=!active;
      sensor.disabled=manual.disabled=demo.disabled=active;
      save.disabled=clear.disabled=active || !turns.length;
      pad.hidden=mode!=='Pointer' && mode!=='Taps';
    }
    function release() {
      sequence++;
      mode=null;
      clearInterval(timer);
      window.removeEventListener('devicemotion',read);
      if (pointer!=null && pad.hasPointerCapture(pointer)) pad.releasePointerCapture(pointer);
      pointer=null;
      controls(false);
    }
    function cancel(reason,problem=false) {
      release();
      bar.value=0;
      label.textContent=steady?'4 seconds':'0 of 6';
      say(msg,reason,problem);
    }
    function complete() {
      const kind=mode;
      const result=steady?Math.round(20*points/Math.max(1,movement))*5:pulses;
      const summary=steady?result+' of 100 points':result+' of '+target;
      release();
      bar.value=100;
      label.textContent=summary;
      if (kind==='Demo') return say(msg,'Example complete. Choose a way to play.');
      const entry={number:turns.length+1,kind,result};
      turns.push(entry);
      log.prepend(el('li',{text:'Turn '+entry.number+' · '+kind+' · '+summary}));
      if (log.childElementCount>5) log.lastChild.remove();
      controls(false);
      say(msg,steady?'Round complete. Try another round with the same input.':
        'Turn complete! Ask the next player if they want a turn.');
    }
    function pulse() {
      bar.value=100*(++pulses)/target;
      label.textContent=pulses+' of '+target;
      if (pulses===target) complete();
    }

    function read(event) {
      if (mode!=='Sensor') return;
      const vector=[event.accelerationIncludingGravity,event.acceleration]
        .find(v=>v && [v.x,v.y,v.z].every(Number.isFinite));
      const now=performance.now();
      if (!vector || (baseline && now-lastRead<75)) return;
      const current=[vector.x,vector.y,vector.z];
      if (!baseline) {
        start=now;
        baseline=current;
        say(msg,steady?'Hold the phone still.':'Tilt gently back and forth. Bigger movements earn no extra points.');
      }
      lastRead=now;
      const distance=Math.hypot(...current.map((n,i)=>n-baseline[i]));
      if (steady) {
        movement++;
        points+=Math.max(0,1-distance/1.5);
      } else if (distance>.65 && now-lastPulse>300) {
        baseline=current;
        lastPulse=now;
        pulse();
      }
    }
    function frame() {
      const now=performance.now();
      const elapsed=now-start;
      if (mode==='Sensor' && now-lastRead>(baseline?950:2800)) {
        return cancel('Motion readings unavailable. '+fallback,true);
      }
      if (!steady) {
        if (mode==='Demo' && elapsed>=(pulses+1)*330) pulse();
        else if (elapsed>30000) cancel('Turn ended after 30 seconds. Try again when ready.');
        return;
      }
      if (mode==='Sensor' && !baseline) return;
      if (mode==='Pointer' && pointer==null) {
        if (elapsed>30000) cancel('Start again when ready.');
        return;
      }
      if (mode==='Demo') {
        movement++;
        points+=.84+.13*Math.cos(elapsed/160);
      } else if (mode==='Pointer') {
        movement++;
        points+=Math.max(0,1-origin.distance/24);
      }
      if (elapsed>=span) {
        if (mode==='Sensor' && movement<8) return cancel('Too few readings for a score. '+fallback,true);
        return complete();
      }
      bar.value=100*elapsed/span;
      label.textContent=((span-elapsed)/1000).toFixed(1)+' seconds remaining';
    }

    async function begin(kind) {
      if (mode || document.hidden) return;
      mode=kind;
      const ticket=++sequence;
      baseline=null;
      lastPulse=-Infinity;
      movement=points=pulses=bar.value=0;
      label.textContent=steady?'4 seconds':'0 of 6';
      controls(true);
      if (kind==='Sensor') {
        const support=window.DeviceMotionEvent;
        if (!support) return cancel('Device motion is unavailable. '+fallback,true);
        say(msg,'Waiting for motion access. You can stop at any time.');
        try {
          if (typeof support.requestPermission==='function' && await support.requestPermission()!=='granted')
            throw Error('Motion unavailable');
        } catch {
          if (sequence===ticket) cancel('Motion permission unavailable. '+fallback,true);
          return;
        }
        if (sequence!==ticket || !ui.alive() || document.hidden) return;
        window.addEventListener('devicemotion',read);
        say(msg,'Waiting for a motion reading.');
      } else if (kind==='Demo') {
        say(msg,'Example in progress. This uses a simulated signal.');
      } else {
        say(msg,steady?'Hold down the button with a mouse or finger for four seconds.':'Tap the button six times or focus it and press Enter.');
        pad.focus();
      }
      start=lastRead=performance.now();
      timer=setInterval(frame,80);
    }
    pad.addEventListener('pointerdown',e=>{
      if (mode!=='Pointer' || pointer!=null || e.button!==0) return;
      pointer=e.pointerId;
      pad.setPointerCapture(pointer);
      start=performance.now();
      origin={x:e.clientX,y:e.clientY,distance:0};
      say(msg,'Keep holding.');
    });
    pad.addEventListener('pointermove',e=>{
      if (pointer===e.pointerId) origin.distance=Math.hypot(e.clientX-origin.x,e.clientY-origin.y);
    });
    for (const event of ['pointercancel','pointerup','lostpointercapture']) {
      pad.addEventListener(event,e=>{
        if (mode==='Pointer' && pointer===e.pointerId) cancel('Hold for four seconds to finish a round.');
      });
    }
    function hidden() { if (document.hidden && mode) cancel('Turn stopped when the tab was hidden.'); }
    document.addEventListener('visibilitychange',hidden);
    ui.cleanup(()=>{document.removeEventListener('visibilitychange',hidden);release();});
    controls(false);
    panel(steady?'A four-second challenge':'Pass the phone',
      el('p',{text:steady?'Choose how to play. Keep your phone still or hold a pointer in one spot.':
        'Invite someone to play on this device. Take turns filling the bar with six gentle tilts or six taps. Pass the phone after the turn ends.'}),
      hint(ui,'Stay seated with a secure grip. Use only small movements. Sensor access lasts one turn. No camera or microphone is used.'),
      actions(manual,sensor,demo),label,bar,actions(pad,stop),msg);
    panel('Recent turns',log,actions(save,clear),
      hint(ui,'The five latest turns appear here. Save all completed turns as CSV before leaving. Only scores and input choices are kept in this tab.'),
      el('details',{},el('summary',{text:'How the game works'}),
        hint(ui,steady?'Each sample earns credit for staying near the first reading. Credit falls to zero at a change of 1.5 m/s² or 24 screen pixels. The average rounds to five points. Scores depend on your device and input. This is a game only.':
          'A change of about 0.65 m/s² from the last counted tilt fills one segment. The game counts at most one tilt every 0.3 seconds. Each tap also fills one segment. A turn lasts up to 30 seconds.')));
  }

  Darby.add({id:'shake-together',name:'Shake Together',category:'Science',icon:'people',
    description:'Take turns filling a bar with six taps or gentle tilts. Save a local score sheet.',
    keywords:'phone sensor motion group game party',mount:ui=>motion(ui,false)});
  Darby.add({id:'hold-still',name:'Hold Still',category:'Science',icon:'phone',
    description:'Keep your phone or pointer steady for four seconds and see your game score.',
    keywords:'motion steady sensor balance challenge game',mount:ui=>motion(ui,true)});

  // An illustrative filter. The frequency response and level are for listening,
  // while the onset delay uses a representative low-frequency speed on Mars.
  const rate=22050;
  function marsClip(samples,meters) {
    const padding=Math.round(rate*meters/240);
    const output=new Float32Array(samples.length+padding);
    const cutoff=5000/(1+.41*meters);
    const coefficient=1-Math.exp(-2*Math.PI*cutoff/rate);
    const volume=.82/(1+.075*meters);
    let low=0;
    for (let i=0;i<samples.length;i++) {
      low+=coefficient*(samples[i]-low);
      output[padding+i]=low*volume;
    }
    return output;
  }
  function chime() {
    const samples=new Float32Array(rate*2);
    for (let i=0;i<samples.length;i++) {
      const t=i/rate, time=t%.5, f=[220,330,392,440][Math.floor(t*2)];
      const angle=2*Math.PI*time*f;
      const envelope=Math.min(1,time*100,(.5-time)*100)*Math.exp(-4*time);
      samples[i]=(.27*Math.sin(angle)+.17*Math.sin(angle*5)+.12*Math.sin(angle*10))*envelope;
    }
    return samples;
  }
  function wav(samples) {
    return new Blob(DarbyAudio.wavChunks([samples],rate,{dither:false}),{type:'audio/wav'});
  }
  function player(ui,title) {
    const node=ui.el('audio',{controls:true,'aria-label':title,preload:'metadata'});
    let url;
    function reset(blob) {
      node.pause();
      node.removeAttribute('src');
      if (url) URL.revokeObjectURL(url);
      url=blob?URL.createObjectURL(blob):null;
      if (url) node.src=url;
      node.load();
    }
    return {node,reset,box:ui.el('div',{class:'stack'},ui.el('h3',{text:title}),node)};
  }

  Darby.add({id:'your-voice-on-mars',name:'Your Voice on Mars',category:'Science',icon:'mic',
    description:'Record a short sentence, hear a Mars sound simulation and save the result as WAV.',
    keywords:'planet space voice audio air microphone sound science recording',mount(ui) {
      const {actions,button,el,panel,say}=ui;
      const msg=ui.status();
      const distance=ui.field('mars-distance','Distance from listener (meters)',{
        type:'select',options:[[1,'1 m'],[5,'5 m'],[10,'10 m'],[20,'20 m']],value:10});
      const metric=el('p',{class:'metric'});
      const original=player(ui,'Original');
      const simulation=player(ui,'Mars simulation');
      original.node.addEventListener('play',()=>simulation.node.pause());
      simulation.node.addEventListener('play',()=>original.node.pause());
      let recorder, stream, cap, samples, effect, token=0;
      const example=button('Try example',()=>{
        forget();
        load(chime(),'Example tones ready. The microphone stayed off.');
      },true);
      const record=button('Record a sentence',capture);
      const stop=button('Stop recording',()=>{
        if (stream) release();
        else forget();
      },true);
      const remove=button('Remove recording',()=>{forget();say(msg,'Audio removed from this tab.');},true);
      const save=button('Save simulation WAV',()=>{
        if (effect) ui.download('mars-simulation-'+distance.value+'m.wav',effect);
      });
      function update() {
        const meters=Number(distance.value);
        if (![1,5,10,20].includes(meters)) return;
        metric.textContent='Approximate travel time · '+Math.round(meters*1000/240)+' ms on Mars · '+Math.round(meters*1000/343)+' ms on Earth';
        if (!samples) return;
        effect=wav(marsClip(samples,meters));
        simulation.reset(effect);
      }
      function load(input,description) {
        samples=input;
        original.reset(wav(input));
        update();
        compare.hidden=false;
        remove.disabled=false;
        record.disabled=example.disabled=false;
        say(msg,description);
      }
      function release() {
        clearTimeout(cap);
        stop.disabled=true;
        if (recorder && recorder.state!=='inactive') recorder.stop();
        if (stream) stream.getTracks().forEach(track=>track.stop());
        stream=recorder=null;
      }
      function forget() {
        token++;
        release();
        original.reset();
        simulation.reset();
        samples=effect=null;
        remove.disabled=true;
        compare.hidden=true;
        record.disabled=example.disabled=false;
        say(msg,'');
      }
      async function capture() {
        if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !window.OfflineAudioContext) {
          return say(msg,'Recording is unavailable here. Try the example.',true);
        }
        forget();
        const request=++token;
        const active=()=>token===request && ui.alive() && !document.hidden;
        function failure(message) {
          if (active()) { forget(); say(msg,message,true); }
        }
        record.disabled=example.disabled=true;
        remove.disabled=stop.disabled=false;
        say(msg,'Waiting for microphone access. Stop to cancel.');
        try {
          const device=await navigator.mediaDevices.getUserMedia({audio:true});
          if (!active()) {
            device.getTracks().forEach(track=>track.stop());
            return;
          }
          stream=device;
          const audio=new MediaRecorder(device);
          recorder=audio;
          const chunks=[];
          audio.ondataavailable=e=>{ if (active() && e.data.size) chunks.push(e.data); };
          audio.onerror=()=>failure('Recording failed. Try the example.');
          audio.onstop=async ()=>{
            if (!active()) return;
            release();
            say(msg,'Preparing the comparison.');
            try {
              const raw=new Blob(chunks,{type:audio.mimeType});
              if (!raw.size || raw.size>8*1024*1024) throw Error('Unexpected clip length');
              const context=new OfflineAudioContext(1,1,rate);
              const clip=await context.decodeAudioData(await raw.arrayBuffer());
              if (!active()) return;
              const mono=new Float32Array(Math.min(rate*8,clip.length));
              for (let c=0;c<clip.numberOfChannels;c++) {
                const channel=clip.getChannelData(c);
                for (let i=0;i<mono.length;i++) mono[i]+=channel[i]/clip.numberOfChannels;
              }
              load(mono,'Your clip is ready. Compare the two players or change distance.');
            } catch { failure('Could not read that recording. Try a longer sentence or the example.'); }
          };
          audio.start();
          say(msg,'Recording locally for up to eight seconds.');
          cap=setTimeout(release,8000);
        } catch { failure('Microphone unavailable. Check permission or try the example.'); }
      }
      panel('Listen across a distance',
        el('p',{text:'Try four notes or record up to eight seconds. Get permission from anyone in earshot. Starting a new clip replaces the last one.'}),
        actions(example,record,stop,remove),msg,distance.group,metric,
        hint(ui,'This simulation softens high frequencies and lowers volume with distance. Keep playback at a comfortable level.'),
        el('details',{},el('summary',{text:'About the simulation'}),
          hint(ui,'Sound on Mars travels at about 240 m/s for lower pitches and 250 m/s for higher ones. This example uses 240 m/s for all pitches. Earth timing uses 343 m/s. The original plays without an added delay.'),
          hint(ui,'The filter and gain illustrate the effect. Actual conditions, microphones and frequencies change what a listener hears. Reference · Maurice et al., In situ recording of Mars soundscape, Nature 605 (2022), 653–658.')));
      const compare=panel('Compare clips',el('div',{class:'tiles'},original.box,simulation.box),actions(save),
        hint(ui,'Sound stays in this tab until you download it. Removing a clip here leaves any downloaded files in place.'));
      function hidden() {
        if (!document.hidden) return;
        original.node.pause();
        simulation.node.pause();
        if (record.disabled) {
          forget();
          say(msg,'Recording canceled when this tab was hidden.');
        }
      }
      distance.addEventListener('change',update);
      document.addEventListener('visibilitychange',hidden);
      ui.cleanup(()=>{document.removeEventListener('visibilitychange',hidden);forget();});
      ui.onRestore(()=>{forget();update();});
      forget();
      update();
    }});
})();
