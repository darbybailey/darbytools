/* Explicit microphone sessions. A late permission response belongs only to its original request. */
(() => {
  'use strict';
  const clock = seconds => Math.floor(seconds / 60).toString().padStart(2, '0') + ':' +
    Math.floor(seconds % 60).toString().padStart(2, '0');
  const now = () => performance.now() / 1000;
  const release = stream => stream?.getTracks().forEach(track => track.stop());
  const maxBytes = 16 * 1024 * 1024;
  const types = [
    ['audio/webm;codecs=opus', 'webm'], ['audio/mp4', 'm4a'],
    ['audio/ogg;codecs=opus', 'ogg'], ['audio/webm', 'webm']
  ];

  // Pick the first strong periodic match, ignoring very quiet and irregular frames.
  // The range and the quality of the dominant tone both limit this estimate.
  function analyze(samples, rate) {
    let sum = 0, squares = 0;
    for (const x of samples) { sum += x; squares += x * x; }
    const average = sum / samples.length;
    const rms = Math.sqrt(Math.max(0, squares / samples.length - average * average));
    const db = Math.round(20 * Math.log10(Math.max(1e-5, rms)));
    if (db < -55) return {db, hz:null};
    const stride = Math.max(1, Math.round(rate / 12000));
    const longest = Math.ceil(rate / (70 * stride));
    const window = Math.min(Math.floor(samples.length / stride) - longest, 420);
    if (window < longest) return {db, hz:null};
    let before = -1, previous = -1;
    for (let lag = Math.max(1, Math.floor(rate / (550 * stride))); lag <= longest; lag++) {
      let a = 0, b = 0, ab = 0;
      for (let i = 0; i < window; i++) {
        const x = samples[i * stride] - average, y = samples[(i + lag) * stride] - average;
        a += x * x; b += y * y; ab += x * y;
      }
      const score = ab / Math.sqrt(a * b || 1);
      if (previous > .8 && score < previous && before >= -1 && before <= previous && lag > 1) {
        // A parabola through the neighboring scores refines the sub-sample period.
        const shift = .5 * (before - score) / (before - 2 * previous + score);
        const hz = Math.round(rate / ((lag - 1 + shift) * stride));
        return {db, hz: hz >= 70 && hz <= 500 ? hz : null};
      }
      before = previous; previous = score;
    }
    return {db, hz:null};
  }

  function meter(ui) {
    const {el} = ui;
    const trace = el('canvas', {width:960, height:240, role:'img', 'aria-label':'Microphone waveform'});
    const ctx = trace.getContext('2d');
    const reading = el('p', {class:'metric'});
    const bar = el('progress', {max:60, value:0, 'aria-label':'Relative input level from -60 to 0 dBFS'});
    const panel = el('div',{class:'stack'},trace,reading,bar);
    function paint(data, label) {
      reading.textContent = label;
      if (!ctx) return;
      ctx.fillStyle = '#0b0e1c'; ctx.fillRect(0, 0, 960, 240);
      ctx.fillStyle = '#343955';
      for (let y = 40; y < 240; y += 40) ctx.fillRect(0, y, 960, 1);
      for (let x = 0; x < 960; x += 80) ctx.fillRect(x, 0, 1, 240);
      if (!data) return;
      ctx.lineWidth = 3; ctx.strokeStyle = '#e0b33a'; ctx.beginPath();
      for (let x = 0; x < 960; x++) {
        const y = 120 - data[Math.floor(data.length * x / 960)] * 112;
        if (x) ctx.lineTo(x,y); else ctx.moveTo(x,y);
      }
      ctx.stroke();
    }
    function reset() { bar.value = 0; paint(null,'Ready to measure'); }
    function update(data, rate, demo = false) {
      const {db,hz} = analyze(data,rate);
      bar.value = Math.max(0, Math.min(60, db + 60));
      const label = (demo ? 'Example · ' : '') + (hz ? hz + ' Hz' : 'No steady pitch') +
        ' · ' + (db <= -100 ? 'Quiet' : db + ' dBFS');
      paint(data.subarray(0, Math.round(.025 * rate)),label);
      return {db,hz};
    }
    reset();
    return {panel,reset,update};
  }

  function capture(ui, config) {
    const {el,field,button,panel,actions,status,say,download} = ui;
    const {id,scope,limit} = config;
    const live = Boolean(scope);
    const consent = field('voice-permission', live ? 'I want to use this microphone for a live display.' :
      'Everyone who may be heard has agreed to this recording.', {type:'checkbox','data-skip':'true',autocomplete:'off'});
    consent.checked = false;
    const message = status(), timer = el('p',{class:'metric',role:'timer'});
    const bar = el('progress',{max:limit,value:0,'aria-label':'Elapsed session time'});
    const start = button(live ? 'Start live display' : 'Start recording', begin);
    const stop = button(live ? 'Stop display' : 'Stop recording', () => end(active));
    const discard = button(live ? 'Clear readings' : 'Discard recording', () => reset(
      live ? 'Readings cleared. Microphone off.' : 'Recording discarded. Microphone off.'), true);
    const review = el('div',{class:'stack', hidden:true});
    const mark = config.marker && button(config.marker, () => {
      if (active?.phase !== 'running' || active.marks.length >= 100) return;
      const text = clock(now() - active.origin) + ' · ' + config.markText(active.marks.length + 1);
      active.marks.push(text);
      markers.append(el('li',{text}));
      if (active.marks.length === 100) mark.disabled = true;
    }, true);
    const markers = el('ol',{'aria-label':'Time markers'});
    const demo = live && button('Try example', () => {
      if (active) return;
      const tone = Float32Array.from({length:4096}, (_, i) => .6 * Math.sin(2 * Math.PI * 220 * i / 48000));
      scope.update(tone,48000,true);
      say(message,'Synthetic 220 Hz tone, drawn silently. Microphone off.');
    }, true);
    const cap = clock(limit);
    const extra = live ? 'Only numerical measurements can be saved. Audio is never recorded.' :
      'Up to 16 MiB. Save the audio separately. Projects contain text and settings only.';
    panel(live ? 'Live microphone' : 'Recorder', el('p',{class:'hint',text:
      'Keep this tab visible. Hiding it stops the microphone. ' + extra}),
      consent.group, actions(start,stop,mark,demo,discard),timer,bar,scope?.panel,message,markers,review);
    let active = null;

    function show(seconds) {
      bar.value = Math.min(limit,seconds);
      timer.textContent = clock(Math.min(limit,seconds)) + ' / ' + cap;
    }
    function render() {
      const phase = active?.phase;
      consent.disabled = Boolean(phase);
      start.hidden = Boolean(phase);
      stop.hidden = phase !== 'running';
      discard.hidden = !phase;
      discard.textContent = phase === 'waiting' ? 'Cancel request' : live ? 'Clear readings' : 'Discard recording';
      if (demo) demo.hidden = Boolean(phase);
      if (mark) mark.hidden = phase !== 'running';
      markers.hidden = !mark || (phase !== 'running' && phase !== 'review');
      if (config.example) config.example.disabled = Boolean(phase);
    }
    const valid = s => active === s && ui.alive();
    function releaseInput(s) {
      clearTimeout(s.deadline); clearInterval(s.interval);
      release(s.stream); s.stream = null;
      if (s.context && s.context.state !== 'closed') s.context.close().catch(() => {});
      s.context = null;
    }
    function reset(text = '', bad = false) {
      const s = active;
      active = null;
      if (s) {
        clearTimeout(s.finishTimer);
        if (s.recorder?.state === 'recording') { try { s.recorder.stop(); } catch {} }
        releaseInput(s);
        s.parts.length = 0;
        if (s.player) {
          s.player.pause(); s.player.removeAttribute('src'); s.player.load();
          URL.revokeObjectURL(s.url);
        }
      }
      consent.checked = false;
      review.hidden = true; review.replaceChildren();
      scope?.reset(); markers.replaceChildren();
      if (mark) mark.disabled = false;
      show(0); render(); say(message,text,bad);
    }

    function end(s, reason = '') {
      if (!s || !valid(s) || s.phase !== 'running') return;
      s.phase = 'finishing';
      s.reason = reason;
      s.seconds = Math.min(limit, now() - s.origin);
      show(s.seconds); render();
      if (live) {
        releaseInput(s);
        const lines = ['Microphone readings', 'Time ' + clock(s.seconds),
          'Peak frame RMS ' + (s.maxDB == null ? 'unavailable' : s.maxDB + ' dBFS'),
          'Estimated pitch range ' + (s.pitches.length ? Math.min(...s.pitches) + ' to ' +
            Math.max(...s.pitches) + ' Hz' : 'unavailable'), 'Device-relative measurements only.'];
        review.replaceChildren(el('p',{text:lines.slice(2,4).join('. ')}),
          actions(button('Save readings',()=>download(id+'.txt',lines.join('\n')))));
        review.hidden = false; s.phase = 'review'; render();
        say(message,reason || 'Microphone off. Only the readings remain in this tab.');
        return;
      }
      try {
        if (s.recorder.state !== 'inactive') s.recorder.stop();
        releaseInput(s);
        say(message,'Microphone off. Preparing the recording…');
        s.finishTimer = setTimeout(() => {
          if (valid(s)) reset('The audio encoder did not finish. Please try another browser.',true);
        }, 6500);
      } catch { reset('Could not finish the recording. The microphone has been released.',true); }
    }

    function complete(s) {
      if (!valid(s)) return;
      clearTimeout(s.finishTimer);
      releaseInput(s);
      if (s.phase !== 'finishing' || !s.bytes || s.seconds < .25) {
        reset('No usable take. Record for at least one second and try again.',true); return;
      }
      const type = s.parts[0].type || s.recorder.mimeType;
      const extension = types.find(([mime]) => mime.split(';')[0] === type.split(';')[0])?.[1];
      if (!extension) { reset('This recording format is unavailable. Try another browser.',true); return; }
      const blob = new Blob(s.parts,{type});
      s.parts.length = 0;
      s.url = URL.createObjectURL(blob);
      s.player = el('audio',{src:s.url, controls:true, 'aria-label':'Recorded take'});
      s.phase = 'review'; render();
      const name = id + '-' + s.stamp.replace(/[:.]/g,'-');
      const save = button('Save recording', () => download(name + '.' + extension,blob));
      const sheet = button(config.sheetLabel, () => download(name + '.txt',
        [config.sheet(), 'Recorded ' + s.stamp, 'Elapsed ' + clock(s.seconds),
          'Audio file ' + name + '.' + extension, ...s.marks].join('\n')));
      review.replaceChildren(el('h3',{text:'Listen before saving'}), s.player,
        el('p',{class:'hint',text:extension.toUpperCase() + ' · ' + (blob.size / 1048576).toFixed(2) + ' MiB'}),
        actions(save,sheet));
      review.hidden = false;
      say(message, s.reason || 'Microphone off. Save your files before leaving or discarding this take.');
    }

    function record(s, mime) {
      const recorder = s.recorder = new MediaRecorder(s.stream,{mimeType:mime, audioBitsPerSecond:96000});
      recorder.ondataavailable = e => {
        if (!valid(s) || !e.data?.size) return;
        s.bytes += e.data.size;
        if (s.bytes > maxBytes) { reset('Recording exceeded 16 MiB. Take discarded. Try a shorter session.',true); return; }
        s.parts.push(e.data);
      };
      recorder.onerror = () => { if (valid(s)) reset('Audio capture failed. Microphone off.',true); };
      recorder.onstop = () => complete(s);
      recorder.start(500);
    }

    async function begin() {
      if (active || document.hidden) return;
      if (!consent.checked) { say(message,'Confirm permission before starting.',true); consent.focus(); return; }
      if (!navigator.mediaDevices?.getUserMedia) {
        say(message,'Microphone unavailable. Use HTTPS or localhost in a compatible browser.',true); return;
      }
      const mime = !live && window.MediaRecorder?.isTypeSupported &&
        types.find(([type]) => MediaRecorder.isTypeSupported(type))?.[0];
      if (!live && !mime) { say(message,'This browser cannot save a supported audio format.',true); return; }
      const s = active = {phase:'waiting', parts:[], bytes:0, marks:[], pitches:[], maxDB:null};
      show(0); render(); scope?.reset(); say(message,'Waiting for microphone permission…');
      s.deadline = setTimeout(() => {
        if (valid(s)) reset('Microphone request timed out. Try again when ready.',true);
      },30000);
      try {
        if (live) s.context = new AudioContext();
        const stream = await navigator.mediaDevices.getUserMedia({audio:true,video:false});
        if (!valid(s)) { release(stream); return; }
        s.stream = stream;
        if (document.hidden || !stream.getAudioTracks().some(t => t.readyState === 'live')) {
          reset('No active microphone. Return to the page and try again.',true); return;
        }
        const tick = () => {
          if (!valid(s) || s.phase !== 'running') return;
          const elapsed = now() - s.origin;
          show(elapsed);
          if (elapsed >= limit) { end(s,'Time limit reached. Microphone off.'); return; }
          if (live) {
            s.analyser.getFloatTimeDomainData(s.frame);
            const {db,hz} = scope.update(s.frame,s.context.sampleRate);
            s.maxDB = Math.max(s.maxDB ?? -100,db);
            if (hz) s.pitches.push(hz);
          }
        };
        if (live) {
          await s.context.resume();
          if (!valid(s)) return;
          s.analyser = s.context.createAnalyser();
          s.analyser.fftSize = Math.min(32768, 2 ** Math.ceil(Math.log2(s.context.sampleRate * .08)));
          s.frame = new Float32Array(s.analyser.fftSize);
          s.context.createMediaStreamSource(stream).connect(s.analyser);
        } else record(s,mime);
        clearTimeout(s.deadline);
        s.phase = 'running'; s.origin = now(); s.stamp = new Date().toISOString();
        for (const track of stream.getAudioTracks())
          track.addEventListener('ended', () => end(s,'Microphone disconnected.'), {once:true});
        s.interval = setInterval(tick,live ? 100 : 200);
        s.deadline = setTimeout(() => end(s,'Time limit reached. Microphone off.'),limit * 1000);
        render(); say(message,live ? 'Microphone on. Measuring this device’s input.' : 'Recording now. Microphone on.');
        stop.focus({preventScroll:true});
      } catch (error) {
        if (valid(s)) reset(error.name === 'NotAllowedError' ? 'Microphone permission denied. Nothing was saved.' :
          'Could not start the microphone. Check device support and permissions.', true);
      }
    }

    const hidden = () => {
      if (!document.hidden) return;
      if (active?.phase === 'waiting') reset('Microphone request cancelled while this tab was hidden.');
      else if (active?.phase === 'running') end(active,'Microphone off because this tab was hidden.');
      else active?.player?.pause();
    };
    document.addEventListener('visibilitychange',hidden);
    ui.onRestore(() => reset('Project opened without audio. Confirm permission for a new session.'));
    ui.cleanup(() => { document.removeEventListener('visibilitychange',hidden); reset(); });
    show(0); render(); say(message,'Microphone off.');
  }

  Darby.add({
    id:'walk-and-talk', name:'Walk and Talk', category:'Audio', icon:'clock',
    description:'Time a walking voice memo and mark moments to revisit. Save your recording and timestamps.',
    keywords:'outside field recorder notebook walking ideas',
    mount(ui) {
      const title = ui.field('walk-title','Walk title',{maxlength:120,placeholder:'Along the river'});
      const marker = ui.field('walk-marker','Next marker label',{maxlength:100,placeholder:'Optional', 'data-skip':'true'});
      const sample = ui.example({'walk-title':'A short loop','walk-marker':'Robins at the bend'});
      ui.panel('Your walk', ui.el('p',{text:'No location tracking. Stop somewhere safe before using the controls.'}),
        title.group,marker.group,ui.actions(sample));
      capture(ui,{id:'walk-and-talk',limit:600,example:sample,marker:'Mark this moment',
        markText:n=>{const label=marker.value.trim();marker.value='';return label || 'Moment '+n;},
        sheetLabel:'Save walk markers',sheet:()=>title.value.trim() || 'Walk notes'});
    }
  });

  Darby.add({
    id:'record-a-relative', name:'Record a Relative', category:'Home', icon:'people',
    description:'Guide a short family interview with prompts. Keep a recording and a timed question list.',
    keywords:'family oral history voice recording memory interview',
    mount(ui) {
      const title=ui.field('interview-title','Story title',{maxlength:150,placeholder:'The summer at the farm'});
      const prompts=['What did your childhood kitchen sound like?','Who taught you something you still use?',
        'What small tradition do you remember most?','When did a plan take an unexpected turn?',
        'What would you like remembered about this time?'];
      const question=ui.field('interview-question','Ask in your own words',{type:'textarea',rows:2,maxlength:480,value:prompts[0]});
      let index=0;
      const next=ui.button('Next question',()=>{index=(index+1)%prompts.length; question.value=prompts[index];},true);
      const sample=ui.example({'interview-title':'A family recipe','interview-question':prompts[0]});
      ui.panel('Interview guide', ui.el('p',{text:'Agree on what stays private before recording. Ask again before sharing.'}),
        title.group,question.group,ui.actions(next,sample));
      capture(ui,{id:'record-a-relative',limit:600,example:sample,marker:'Mark question',
        markText:n=>question.value.trim() || 'Question '+n,sheetLabel:'Save interview index',
        sheet:()=>title.value.trim() || 'Interview'});
    }
  });

  Darby.add({
    id:'voice-journal', name:'Voice Journal', category:'Home', icon:'book',
    description:'Write a dated entry or record a short reflection. Save the text and audio separately.',
    keywords:'journal diary voice memo typed notes private',
    mount(ui) {
      const date = new Date();
      const day=ui.field('journal-day','Entry date',{type:'date',value:new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,10)});
      const title=ui.field('journal-title','Title',{maxlength:150});
      const note=ui.field('journal-note','Your entry',{type:'textarea',rows:5,maxlength:30000,
        placeholder:'What is worth remembering from today?'});
      const sample=ui.example({'journal-title':'First bloom','journal-note':'The peach tree opened three flowers this morning.'});
      const text=()=>[day.value,title.value.trim(),note.value.trim()].filter(Boolean).join('\n\n');
      const status=ui.status();
      const save=ui.button('Save entry',()=>{
        if (!title.value.trim()&&!note.value.trim()) {ui.say(status,'Write a title or entry first.',true); return;}
        ui.download('journal-'+(day.value || 'entry')+'.txt',text()); ui.say(status,'Text prepared for download.');
      });
      const clear=ui.button('Clear text',()=>{
        title.value='';note.value='';ui.say(status,'Text cleared. Use Discard recording to remove any take.');
      },true);
      ui.panel('Journal entry', ui.el('p',{class:'hint',text:'Text works without a microphone. No transcription or automatic saving.'}),
        day.group,title.group,note.group,ui.actions(save,clear,sample),status);
      capture(ui,{id:'voice-journal',limit:300,example:sample,sheetLabel:'Save entry with audio filename',sheet:text});
    }
  });

  Darby.add({
    id:'speech-you-can-see', name:'Speech You Can See', category:'Audio', icon:'wave',
    description:'Watch a live waveform and estimate pitch and sound level. Save a summary without audio.',
    keywords:'microphone pitch loudness frequency voice waveform meter volume',
    mount(ui) {
      ui.panel('Reading the display', ui.el('p',{text:'Hold one steady vowel. The line shows 25 milliseconds of input. Pitch is estimated between 70 and 500 Hz. The level is relative to this device’s digital range.'}),
        ui.el('p',{class:'hint',text:'Room noise, automatic microphone adjustments and multiple voices can change the readings.'}));
      capture(ui,{id:'speech-you-can-see',scope:meter(ui),limit:60});
    }
  });
})();
