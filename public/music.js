/* Darby Tools · browser instruments. Each score uses beats from zero.
   Only the rendered mix goes into a WAV. MIDI contains pitches and timing. */
(() => {
  'use strict';
  const RATE = 22050;
  const TWO_PI = Math.PI * 2;
  const NAMES = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
  const DIATONIC = [60,62,64,65,67,69,71,72];
  const KEYS = 'asdfghjk';
  const pitch = n => NAMES[n % 12] + (Math.floor(n / 12) - 1);
  const need = (ok, text) => { if (!ok) throw Error(text); };
  const tempoField = (ui, value) => ui.field('tempo', 'Beats per minute', {
    type:'number', min:60, max:180, step:1, value, required:true
  });
  const timbreField = ui => ui.field('voice', 'Instrument', {
    type:'select', options:[['pluck','Plucked strings'],['chime','Chime'],['flute','Soft flute']]
  });
  const tiles = (ui, ...items) => ui.el('div', {class:'tiles'}, items.map(x => x.group));
  const hint = (ui, text) => ui.el('p', {class:'hint',text});

  function tone(note, seconds, voice) {
    const data = new Float32Array(Math.round(seconds * RATE));
    const step = TWO_PI * 440 * Math.pow(2, (note - 69) / 12) / RATE;
    for (let i = 0; i < data.length; i++) {
      const t = i / RATE, x = i * step;
      const shape = Math.min(1, t * 110, (data.length - 1 - i) / (RATE * .052));
      let wave;
      if (voice === 'chime') {
        wave = (Math.sin(x) + .25 * Math.sin(2.01*x) + .12 * Math.sin(3.94*x)) * Math.exp(-3*t);
      } else if (voice === 'flute') {
        wave = (Math.sin(x + .05 * Math.sin(TWO_PI*5*t)) + .09 * Math.sin(2*x)) * Math.exp(-.45*t);
      } else {
        wave = (Math.sin(x) + (.35 * Math.sin(2*x) + .15 * Math.sin(3*x)) * Math.exp(-8*t)) * Math.exp(-4*t);
      }
      data[i] = shape * wave * .56;
    }
    return data;
  }

  function render(song) {
    const seconds = 60 / song.tempo;
    const frames = Math.ceil(song.beats * RATE * seconds);
    need(Number.isFinite(frames) && frames > 0 && frames <= 96 * RATE, 'Shorten the arrangement to 96 seconds or less.');
    const pcm = new Float32Array(frames);
    const cache = new Map();
    for (const event of song.notes) {
      const [beat, length, n, level = 1] = event;
      const key = n + '-' + length;
      if (!cache.has(key)) cache.set(key, song.pads ? song.pads[n] : tone(n, seconds * length, song.voice));
      const audio = cache.get(key);
      const start = Math.round(beat * RATE * seconds);
      const end = Math.min(frames - start, audio.length);
      for (let j = 0; j < end; j++) pcm[start+j] += level * audio[j];
    }
    let peak = 0;
    for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
    need(peak > .0001, 'No sound in this pattern. Add a note or choose another sample.');
    const gain = Math.min(1, .85 / peak);
    const wav = new DataView(new ArrayBuffer(44 + frames * 2));
    const label = (at, s) => [...s].forEach((c,i) => wav.setUint8(at + i, c.charCodeAt(0)));
    label(0,'RIFF'); wav.setUint32(4, wav.byteLength - 8, true); label(8,'WAVEfmt ');
    wav.setUint32(16,16,true); wav.setUint16(20,1,true); wav.setUint16(22,1,true);
    wav.setUint32(24,RATE,true); wav.setUint32(28,RATE*2,true);
    wav.setUint16(32,2,true); wav.setUint16(34,16,true); label(36,'data');
    wav.setUint32(40,frames*2,true);
    for (let i = 0; i < frames; i++) {
      const release = Math.min(1, (frames - 1 - i) / 200);
      wav.setInt16(44 + i*2, Math.round(pcm[i] * gain * release * 32767), true);
    }
    return new Blob([wav.buffer], {type:'audio/wav'});
  }

  // Standard MIDI, one track, 480 pulses per quarter note.
  function midi(song) {
    const bytes = (v,n) => Array.from({length:n}, (_,i) => v >>> ((n-1-i)*8) & 255);
    const delta = value => {
      const out = [value & 127];
      while ((value >>>= 7)) out.unshift(128 | (value & 127));
      return out;
    };
    const track = [0,255,81,3,...bytes(Math.round(60000000 / song.tempo),3),
      0,192,({chime:10,pluck:24,flute:73})[song.voice] || 0];
    const list = [];
    for (const [beat,length,n,volume=1] of song.notes) {
      list.push([Math.round(beat*480),144,n,Math.round(90*volume)]);
      list.push([Math.round((beat+length)*480),128,n,0]);
    }
    list.sort((a,b) => a[0]-b[0] || a[1]-b[1]);
    let t = 0;
    for (const [tick,...event] of list) {
      track.push(...delta(tick-t),...event);
      t = tick;
    }
    track.push(...delta(Math.max(0,Math.round(song.beats*480)-t)),255,47,0);
    return new Blob([new Uint8Array([77,84,104,100,0,0,0,6,0,0,0,1,1,224,77,84,114,107,
      ...bytes(track.length,4),...track])], {type:'audio/midi'});
  }

  // The score follows the audio element, including native pause, seek and speed changes.
  function player(ui, name, tempo, compose, options={}) {
    const {el,button,panel,actions,status,say,download} = ui;
    const message = status();
    const audio = el('audio', {controls:true,hidden:true,'aria-label':'Rendered music'});
    const score = el('div',{class:'music-score','aria-label':'Playing order'});
    let mix, uri, song, active = -1, frame;
    function paint() {
      if (!song) return;
      const beat = audio.currentTime * song.tempo / 60;
      const index = song.parts.findLastIndex(part => part[0] <= beat);
      if (active !== index) {
        score.children[active]?.removeAttribute('aria-current');
        score.children[index]?.setAttribute('aria-current','true');
        active = index;
      }
    }
    function animate() {
      paint();
      if (!audio.paused && !audio.ended) frame = requestAnimationFrame(animate);
    }
    function reset() {
      audio.pause();
      cancelAnimationFrame(frame);
      if (uri) {
        audio.removeAttribute('src');
        audio.load();
        URL.revokeObjectURL(uri);
      }
      song = mix = uri = null;
      audio.hidden = true;
      active = -1;
      score.replaceChildren();
      say(message,'');
    }
    function run(callback) {
      return () => {
        try {
          if (!song) {
            const beat = Number(tempo.value);
            need(Number.isInteger(beat) && beat >= 60 && beat <= 180, 'Choose a whole tempo from 60 to 180.');
            const built = compose(beat);
            need(built.notes.length, 'Add at least one note to play.');
            song = {...built,tempo:beat};
            score.replaceChildren(...song.parts.map(([,text]) => el('span',{text})));
            say(message, (song.beats * 60 / beat).toFixed(1) + ' seconds at ' + beat + ' beats per minute.');
          }
          callback(song);
        } catch (error) { say(message,error.message,true); }
      };
    }
    audio.addEventListener('play', () => { cancelAnimationFrame(frame); animate(); });
    audio.addEventListener('pause', () => cancelAnimationFrame(frame));
    audio.addEventListener('seeked',paint);
    const play = button('Play',run(track => {
      if (!uri) {
        mix ||= render(track);
        uri = URL.createObjectURL(mix);
        audio.src = uri;
      }
      audio.hidden = false;
      audio.currentTime = 0;
      audio.play().catch(error => {
        if (ui.alive() && error.name !== 'AbortError') say(message,'Press play on the audio control or save the WAV to listen.',true);
      });
    }));
    const stop = button('Stop',() => {
      audio.pause();
      if (uri) audio.currentTime = 0;
      score.children[active]?.removeAttribute('aria-current');
      active = -1;
    },true);
    const wav = button('Save WAV',run(track => download(name+'.wav',mix ||= render(track))),true);
    const mid = options.percussion ? null : button('Save MIDI',run(track => download(name+'.mid',midi(track))),true);
    const extras = (options.exports || []).map(([label,fn]) => button(label,run(fn),true));
    panel(options.heading || 'Listen and save',actions(play,stop,wav,mid,...extras),message,score,audio,
      hint(ui, options.hint || 'WAV keeps the sound you hear. MIDI lets you edit the notes in a music app.'));
    ui.root.addEventListener('input',reset);
    ui.root.addEventListener('change',reset);
    ui.onRestore(reset);
    ui.cleanup(() => {
      ui.root.removeEventListener('input',reset);
      ui.root.removeEventListener('change',reset);
      reset();
    });
    return reset;
  }

  // Character shortcuts stay inside the pad group to avoid capturing text entry.
  function keyboard(ui, labels, sound, record) {
    let context;
    const error = ui.status();
    const voices = new Set();
    function hit(i) {
      ui.say(error,'');
      record(i);
      try {
        context ||= new AudioContext();
        if (context.state === 'suspended') context.resume().catch(() => ui.say(error,'Press Play to hear the full pattern.',true));
        const pcm = sound(i);
        const buffer = context.createBuffer(1,pcm.length,RATE);
        buffer.copyToChannel(pcm,0);
        const voice = context.createBufferSource();
        const volume = context.createGain();
        volume.gain.value = .26;
        voice.buffer = buffer;
        voice.connect(volume).connect(context.destination);
        if (voices.size >= 6) voices.values().next().value.stop();
        voices.add(voice);
        voice.onended = () => { voices.delete(voice); voice.disconnect(); volume.disconnect(); };
        voice.start();
      } catch (_) { ui.say(error,'Pad sound is unavailable. Press Play to hear your pattern.',true); }
    }
    const pads = labels.map((label,i) => {
      const key = KEYS[i].toUpperCase();
      const b = ui.button(label + ' · ' + key, () => hit(i),true);
      b.setAttribute('aria-keyshortcuts',key);
      return b;
    });
    const buttons = ui.el('div',{class:'music-pads',role:'group','aria-label':'Playable pads'},pads);
    buttons.addEventListener('keydown', event => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat || event.isComposing) return;
      const i = KEYS.indexOf(event.key.toLowerCase());
      if (i >= 0) { event.preventDefault(); hit(i); }
    });
    ui.cleanup(() => {
      for (const voice of voices) voice.stop();
      if (context) context.close().catch(()=>{});
    });
    return {buttons,pads,error};
  }

  const split = s => s.trim() ? s.trim().split(/\s+/) : [];
  function change(field,value) {
    field.value = value;
    field.dispatchEvent(new Event('input',{bubbles:true}));
  }
  function edits(ui,field) {
    return ui.actions(
      ui.button('Add rest',() => change(field,[...split(field.value),'.'].join(' ')),true),
      ui.button('Undo last',() => change(field,split(field.value).slice(0,-1).join(' ')),true),
      ui.button('Clear pattern',() => change(field,''),true)
    );
  }

  Darby.add({
    id:'play-an-instrument', name:'Play an Instrument', category:'Music', icon:'note',
    description:'Learn an eight-note tune, then play and save your own melody on a one-octave keyboard.',
    keywords:'piano lesson practice melody flute MIDI synth',
    mount(ui) {
      const names = DIATONIC.map(pitch), tune = [0,2,4,5,4,1,2,0];
      const voice = timbreField(ui), tempo = tempoField(ui,104);
      const pattern = ui.field('melody','Your notes',{type:'textarea',rows:2,maxlength:300,
        hint:'One beat per note. Use C4 through C5, or a period for a rest. Up to 64 beats.'});
      const prompt = ui.status(), notice = ui.status();
      let step = 0;
      const keys = keyboard(ui,names, i => tone(DIATONIC[i],.65,voice.value), i => {
        const current = split(pattern.value);
        if (current.length < 64) {
          change(pattern,[...current,names[i]].join(' '));
          ui.say(notice,'');
        } else ui.say(notice,'64 beats recorded. Clear some beats to add more.',true);
        if (tune[step] === i) {
          step++;
          guide();
        } else if (step < tune.length) guide('Try again. ');
      });
      function guide(prefix='') {
        keys.pads.forEach((pad,i) => {
          if (i === tune[step]) pad.setAttribute('aria-current','true');
          else pad.removeAttribute('aria-current');
        });
        ui.say(prompt,step === tune.length ? 'Tune complete. Keep playing or start a new melody.' :
          prefix + 'Step ' + (step+1) + ' of 8. Play ' + names[tune[step]] + '.');
      }
      ui.panel('Learn a short tune',hint(ui,'Tap a pad or focus one and use A S D F G H J K. Every tap adds one beat.'),
        ui.el('strong',{text:tune.map(i=>names[i]).join('  ')}),prompt,keys.buttons,keys.error,
        ui.actions(ui.button('Restart lesson',()=>{step=0;guide();},true),
          ui.example({melody:tune.map(i => names[i]).join(' '),tempo:104,voice:'pluck'})));
      ui.panel('Make a melody',tiles(ui,voice,tempo),pattern.group,edits(ui,pattern),notice);
      guide();
      player(ui,'melody',tempo,() => {
        const bars = split(pattern.value.toUpperCase());
        need(bars.length <= 64,'Keep your melody to 64 beats.');
        const notes = [];
        bars.forEach((word,i) => {
          if (word === '.') return;
          const index = names.indexOf(word);
          need(index >= 0,'Beat '+(i+1)+' needs a note on the keyboard or a period.');
          notes.push([i,.91,DIATONIC[index]]);
        });
        return {notes,voice:voice.value,beats:bars.length,parts:bars.map((word,i) => [i,word])};
      });
    }
  });

  Darby.add({
    id:'song-starter', name:'Song Starter', category:'Music', icon:'pen',
    description:'Set your words to a chord progression. Hear a backing track and download a chord sheet.',
    keywords:'songwriting chords accompaniment lyrics progression transpose MIDI',
    mount(ui) {
      const moods = {
        Bright:[[0,4],[7,4],[9,3],[5,4]],
        Quiet:[[9,3],[5,4],[0,4],[7,4]],
        Restless:[[2,3],[7,4],[4,3],[9,3]],
        Open:[[0,4],[5,4],[2,3],[7,4]]
      };
      const title = ui.field('song-title','Song title',{maxlength:120,placeholder:'Untitled'});
      const mood = ui.field('mood','Mood',{type:'select',options:Object.keys(moods)});
      const key = ui.field('song-key','Major key',{type:'select',options:NAMES});
      const tempo = tempoField(ui,96);
      const style = ui.field('playing','Playing style',{type:'select',options:['Broken chords','Sustained chords']});
      const words = ui.field('lyrics','Your lyrics',{type:'textarea',maxlength:4000,rows:5,
        placeholder:'Start with one line',hint:'One line per four-beat bar, up to 16 bars. Leave a line blank for an instrumental bar. The chords repeat every four bars.'});
      const summary = ui.el('p',{class:'metric'});
      function chords() {
        const index = NAMES.indexOf(key.value);
        need(index >= 0 && Object.hasOwn(moods,mood.value),'Choose a mood and key.');
        return moods[mood.value].map(([offset,third]) => {
          const root = (index + offset) % 12;
          return {root:48+root,third,name:NAMES[root]+(third===3?'m':'')};
        });
      }
      function preview() { summary.textContent = chords().map(chord=>chord.name).join('   /   '); }
      ui.panel('Build a backing track',ui.example({'song-title':'Open the window',mood:'Quiet','song-key':'D',tempo:88,
        playing:'Broken chords',lyrics:'Light on my shoulder\nA bird in the rain\nI open the window\nAnd start once again'}),
        title.group,tiles(ui,mood,key,style,tempo),summary,words.group);
      preview();
      for (const item of [mood,key]) item.addEventListener('change',preview);
      ui.onRestore(preview);
      player(ui,'song-starter',tempo, bpm => {
        const lines = words.value.trimEnd().split('\n');
        need(lines.length <= 16 && words.value.length <= 4000, 'Use up to 16 lines and 4,000 characters.');
        const progression = chords();
        const count = Math.max(4,lines.length);
        const notes = [], parts = [], sheet = [title.value.trim() || 'Untitled', key.value+' major · '+bpm+' BPM · 4/4',style.value,''];
        for (let i=0;i<count;i++) {
          const {root,third,name} = progression[i%4], at = i*4;
          const tones = [root,root+third,root+7,root+12];
          if (style.value === 'Broken chords') {
            [0,1,2,3,2,1,2,1].forEach((n,j)=>notes.push([at+j*.5,.5,tones[n]]));
          } else tones.slice(0,3).forEach(n=>notes.push([at,3.94,n,.6]));
          notes.push([at,1.9,root-12,.6],[at+2,1.9,root-5,.42]);
          const line = '[' + name + '] ' + (lines[i]?.trim() || 'Instrumental');
          sheet.push(line);
          parts.push([at,line]);
        }
        return {notes,beats:count*4,parts,sheet:sheet.join('\n'),voice:style.value === 'Broken chords' ? 'pluck':'flute'};
      }, {exports:[['Save chord sheet',s=>ui.download('chord-sheet.txt',s.sheet)]],
        hint:'The backing track plays the chords. Your lyrics appear on screen and in the chord sheet. MIDI keeps the notes editable.'});
    }
  });

  // Generate eight short, repeatable drum strikes without a sample library.
  function drums() {
    let seed = 73;
    const random = () => ((seed = Math.imul(1664525,seed)+1013904223 >>> 0) / 2147483648) - 1;
    return Array.from({length:8},(_,k) => {
      const data = new Float32Array(Math.floor(.55*RATE));
      let last = 0;
      for (let i=0;i<data.length;i++) {
        const t = i/RATE, x = TWO_PI*t;
        const noise = random(), high = (noise - last)*.5;
        last = noise;
        const wave = [
          Math.sin(54*x + 22*(1-Math.exp(-39*t))) * Math.exp(-11*t),
          (noise + .38*Math.sin(183*x)) * Math.exp(-15*t),
          high * Math.exp(-47*t),
          high * Math.exp(-13*t),
          noise * Math.exp(-14*t) * (.65+.5*Math.cos(54*x)),
          Math.sin(117*x + 10*(1-Math.exp(-22*t))) * Math.exp(-12*t),
          Math.sin(199*x + 7*(1-Math.exp(-25*t))) * Math.exp(-14*t),
          (Math.sin(x*740)+.45*Math.sin(x*1100)) * Math.exp(-8*t)
        ][k];
        data[i] = .58*wave*Math.min(1,t*900,(data.length-1-i)/150);
      }
      return data;
    });
  }

  // Read only uncompressed, little-endian 16-bit PCM. Check all bounds
  // before allocating a small mono preview or reading the first frame.
  function sampleWav(bytes) {
    const v = new DataView(bytes);
    const id = n => String.fromCharCode(...new Uint8Array(bytes,n,4));
    const u16 = n => v.getUint16(n,true), u32 = n => v.getUint32(n,true);
    const warning = 'Use a 16-bit PCM WAV with one or two channels at 8 to 96 kHz.';
    need(bytes.byteLength >= 44 && id(0)==='RIFF' && id(8)==='WAVE' && u32(4)+8===bytes.byteLength,warning);
    let rate,channels,start,size;
    for (let i=12; i+8<=bytes.byteLength;) {
      const code = id(i), length = u32(i+4);
      i += 8;
      need(length <= bytes.byteLength-i,warning);
      if (code==='fmt ') {
        need(!rate && length>=16 && u16(i)===1 && u16(i+14)===16,warning);
        channels = u16(i+2);
        rate = u32(i+4);
        need([1,2].includes(channels) && rate>=8000 && rate<=96000 && u16(i+12)===2*channels,warning);
      }
      if (code==='data') {
        need(!start,warning);
        start = i;
        size = length;
      }
      i += length + (length%2);
    }
    need(rate && start && size && size % (2*channels)===0,warning);
    const frames = size / (2*channels);
    const duration = Math.min(2,frames/rate);
    need(duration >= .02,'Use a sample at least 20 milliseconds long.');
    const pcm = new Float32Array(Math.floor(duration * RATE));
    for (let j=0;j<pcm.length;j++) {
      const pos = start + Math.floor(j*rate/RATE)*2*channels;
      const sample = v.getInt16(pos,true) + (channels===2 ? v.getInt16(pos+2,true) : 0);
      pcm[j] = sample / (32768*channels) * Math.min(1,j/50,(pcm.length-1-j)/120);
    }
    return pcm;
  }

  Darby.add({
    id:'sound-keyboard',name:'Sound Keyboard',category:'Music',icon:'wave',
    description:'Tap a beat on eight drum pads. Swap in your own WAV sounds and save a loop.',
    keywords:'drum machine beat maker rhythm kick snare sample pads keyboard',
    mount(ui) {
      const labels = ['Kick','Snare','Tick','Hat','Clap','Tom','Tap','Bell'];
      const sounds = drums(), pads = sounds.slice();
      const tempo = tempoField(ui,112);
      const pattern = ui.field('rhythm','Drum pattern',{type:'textarea',rows:2,maxlength:640,
        hint:'Each space starts a new half beat. For example, 13 plays pads 1 and 3 together. Use a period for silence. Up to 64 steps.'});
      const repeats = ui.field('repeats','Repeat pattern',{type:'select',options:[['1','Once'],['2','Twice'],['4','Four times']],value:'2'});
      const slot = ui.field('slot','Pad to replace',{type:'select',options:labels.map((label,i)=>[String(i),i+1+' · '+label])});
      const file = ui.field('sample','Your WAV',{type:'file',accept:'.wav,audio/wav',
        hint:'Use a 16-bit PCM WAV up to 4 MiB. Only the first two seconds play. Stereo mixes to mono.'});
      const fileStatus = ui.status(), patternStatus = ui.status();
      const loaded = ui.el('div',{class:'stack'});
      const overrides = new Map();
      let job = 0;
      const keys = keyboard(ui,labels.map((label,i)=>i+1+' '+label),i=>pads[i],i => {
        const tokens = split(pattern.value);
        if (tokens.length < 64) {
          change(pattern,[...tokens,String(i+1)].join(' '));
          ui.say(patternStatus,'');
        } else ui.say(patternStatus,'64 steps recorded. Clear some steps to add more.',true);
      });
      const custom = ui.el('details',{},ui.el('summary',{text:'Use your own samples'}),slot.group,file.group,
        hint(ui,'A saved project keeps the pattern. Reattach your samples when reopening it.'),fileStatus,loaded);
      ui.panel('Drum pads',hint(ui,'Tap to add a sound, or focus a pad and use A S D F G H J K.'),keys.buttons,keys.error,custom);
      const sample = ui.example({rhythm:'13 3 23 4 13 16 235 3',tempo:112,repeats:'2'});
      ui.panel('Build a loop',sample,pattern.group,edits(ui,pattern),patternStatus,tiles(ui,tempo,repeats));
      const invalidate = player(ui,'beat',tempo,() => {
        const tokens = split(pattern.value), times = Number(repeats.value);
        const beats = tokens.length * times / 2;
        need(tokens.length<=64 && beats<=96,'Shorten the pattern to 64 steps and no more than 96 beats including repeats.');
        const notes = [], parts = [];
        for (let j=0;j<times;j++) {
          tokens.forEach((token,i) => {
            const at = (j*tokens.length+i)/2;
            need(token==='.' || (/^[1-8]{1,8}$/.test(token) && new Set(token).size===token.length),
              'Step '+(i+1)+' must be a period or distinct numbers from 1 to 8.');
            parts.push([at,token]);
            if (token !== '.') for (const pad of token) notes.push([at,.5,Number(pad)-1]);
          });
        }
        return {notes,parts,beats,pads};
      }, {percussion:true,hint:'The WAV ends on the last half beat. Add rests at the end for longer samples to ring out.'});
      function showKit() {
        loaded.replaceChildren();
        for (let i=0;i<8;i++) {
          keys.pads[i].textContent = (i+1)+' '+(overrides.has(i)?'WAV':labels[i])+' · '+KEYS[i].toUpperCase();
          if (overrides.has(i)) {
            loaded.append(ui.actions(ui.el('span',{text:'Pad '+(i+1)+' · '+overrides.get(i)}),
              ui.button('Restore '+labels[i],()=>{pads[i]=sounds[i];overrides.delete(i);showKit();},true)));
          }
        }
        invalidate();
      }
      file.addEventListener('change',async () => {
        const chosen = file.files[0], i = Number(slot.value), ticket = ++job;
        if (!chosen) return;
        file.value = '';
        try {
          need(chosen.size <= 4*1024*1024,'Choose a WAV smaller than 4 MiB.');
          const bytes = await chosen.arrayBuffer();
          if (job!==ticket || !ui.alive()) return;
          pads[i] = sampleWav(bytes);
          overrides.set(i,chosen.name);
          ui.say(fileStatus,'');
          showKit();
        } catch (err) {
          if (ticket===job && ui.alive()) ui.say(fileStatus,err.message,true);
        }
      });
      ui.onRestore(() => {
        job++;
        overrides.clear();
        pads.splice(0,pads.length,...sounds);
        showKit();
        ui.say(fileStatus,'');
      });
    }
  });

  Darby.add({
    id:'say-my-name',name:'Say My Name',category:'Music',icon:'heart',
    description:'Turn the letters of a name into a melody and make a pronunciation card.',
    keywords:'name music melody pronunciation spelling phonetic gift second verse MIDI',
    mount(ui) {
      const name = ui.field('display-name','Name',{maxlength:60,required:true,autocomplete:'off',placeholder:'Mira'});
      const spoken = ui.field('pronunciation','How to say it',{maxlength:100,placeholder:'MEE-rah',
        hint:'Write the sound in your own words. This appears on the card.'});
      const voice = timbreField(ui), tempo = tempoField(ui,104);
      const ending = ui.field('answer','Second phrase',{type:'select',
        options:[['mirror','Answer the first phrase'],['repeat','Repeat the first phrase'],['once','One phrase only']]});
      ui.panel('A musical signature',ui.example({'display-name':'Mira','pronunciation':'MEE-rah',tempo:104,voice:'chime',answer:'mirror'}),
        name.group,spoken.group,tiles(ui,voice,tempo,ending),
        hint(ui,'Each letter or number picks a note from a five-note scale across two octaves. Punctuation is skipped. The optional answer reverses the phrase and ends on C.'));
      player(ui,'name-melody',tempo,bpm => {
        const raw = name.value.trim();
        const letters = [...raw.normalize('NFKC')].filter(c=>/[\p{L}\p{N}]/u.test(c));
        need(letters.length>0 && letters.length<=40,'Enter a name with 1 to 40 letters or numbers.');
        const scale = [60,62,64,67,69,72,74,76,79,81];
        const first = letters.map(c=>[c,scale[c.toLowerCase().codePointAt(0)%10]]);
        const parts = [], notes = [], card = [raw,spoken.value.trim(),'',bpm+' BPM'];
        const phrases = [first];
        if (ending.value==='repeat') phrases.push(first);
        if (ending.value==='mirror') phrases.push([...first].reverse().concat([['End',60]]));
        let beat = 0;
        for (const phrase of phrases) {
          const line = [];
          for (const [letter,note] of phrase) {
            const length = /[aeiou]/i.test(letter) ? 1 : .5;
            const label = letter+' · '+pitch(note);
            line.push(label);
            parts.push([beat,label]);
            notes.push([beat,length*.96,note]);
            beat += length;
          }
          beat += 1;
          card.push(line.join('   '));
        }
        return {notes,parts,beats:beat,voice:voice.value,card:card.join('\n')};
      },{exports:[['Make name card',song => ui.output('Your pronunciation card',song.card,'name-card.txt')]],
        hint:'Listen to the instrumental melody. Edit your spelling before printing or saving the text card.'});
    }
  });

  const timestamp = seconds => new Date(Math.round(seconds*1000)).toISOString().slice(11,23).replace('.',',');
  Darby.add({
    id:'sing-along',name:'Sing Along',category:'Music',icon:'mic',
    description:'Fit your own words to a tune. Follow the highlighted words and save a timed lyric file.',
    keywords:'karaoke subtitles SRT sing practice words lyrics soundtrack',
    mount(ui) {
      const lyric = ui.field('verse','Words to sing',{type:'textarea',rows:4,maxlength:1500,
        hint:'One word per beat, up to 80 words. Separate syllables with spaces to stretch a word.'});
      const tune = ui.field('tune','Tune',{type:'select',options:['Window seat','Open sky','Lanterns']});
      const tempo = tempoField(ui,90);
      const register = ui.field('register','Starting note',{type:'select',options:[['48','C3'],['55','G3'],['60','C4'],['67','G4']],value:'60'});
      const melodies = {
        'Window seat':[0,4,2,5,7,4,2,0,4,5,9,7,5,4,2,0],
        'Open sky':[0,7,9,7,4,7,2,0,2,4,5,4,9,7,4,0],
        'Lanterns':[0,2,3,7,5,3,2,5,7,8,7,3,2,5,3,0]
      };
      ui.panel('Set words to music',ui.example({verse:'Little boat with amber sails\nFollow where the moonlight trails\nMorning finds you safe home again',
        tempo:90,register:'60',tune:'Window seat'}),lyric.group,tiles(ui,tune,tempo,register));
      player(ui,'sing-along',tempo,bpm => {
        const words = split(lyric.value);
        need(words.length>0 && words.length<=80,'Enter 1 to 80 words.');
        need(!/[<>]/.test(lyric.value),'Remove angle brackets so captions stay plain text.');
        const notes = [], parts = [], srt = [], melody = melodies[tune.value];
        const seconds = 60 / bpm;
        words.forEach((word,i) => {
          const n = Number(register.value) + (i===words.length-1?0:melody[i%melody.length]);
          parts.push([i,word]);
          notes.push([i,.94,n]);
          if (i%4===0) notes.push([i,Math.min(4,words.length-i),Number(register.value)-12,.36]);
          srt.push((i+1)+'\n'+timestamp(i*seconds)+' --> '+timestamp((i+1)*seconds)+'\n'+word+'\n');
        });
        return {notes,parts,voice:'flute',beats:words.length,srt:srt.join('\n')};
      }, {exports:[['Save lyrics (.srt)',song=>ui.download('lyrics.srt',song.srt)]],
        hint:'The instrumental track follows one word per beat. Sing along yourself. The SRT file contains your words and their start and end times.'});
    }
  });
})();
