/* Shop Music. Only a file chosen by the listener or a built-in demo can become an audio source.
   A playlist is a list of filenames. Its entries are never interpreted as URLs. */
(() => {
  'use strict';

  const maxTracks = 100;
  const suffix = /\.(mp3|wav|m4a|flac|ogg|opus|aac)$/i;
  const digits = n => String(n).padStart(2, '0');
  const clock = t => Math.floor(t / 60) + ':' + digits(Math.floor(t % 60));

  function checkName(name) {
    if (typeof name !== 'string' || name.length > 255 || name !== name.trim() ||
        !suffix.test(name) || /^[.#]/.test(name) ||
        /[\x00-\x1f\x7f<>\\/:?*|"%\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(name)) {
      throw Error('Use plain audio filenames only. Remove links, folders, hidden files and special characters.');
    }
    return name;
  }

  function readList(text) {
    const names = text.replace(/^\uFEFF/,'').split(/\r\n?|\n/)
      .filter(line => line.trim() && !line.startsWith('#')).map(checkName);
    if (!names.length || names.length > maxTracks) throw Error('A playlist needs 1 to 100 tracks.');
    if (new Set(names).size !== names.length) throw Error('Use each filename only once in a playlist.');
    return names;
  }

  // Check signatures before giving the media element any local bytes. The browser
  // still decides whether the codec is playable on this device.
  async function verify(file) {
    checkName(file.name);
    if (file.size < 12 || file.size > 256 * 1024 * 1024) {
      throw Error('Choose nonempty audio files up to 256 MiB each.');
    }
    const b = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const head = String.fromCharCode(...b);
    const kind = file.name.split('.').pop().toLowerCase();
    const ok = {
      mp3:head.startsWith('ID3') || (b[0] === 255 && (b[1] & 224) === 224),
      wav:head.startsWith('RIFF') && head.slice(8,12) === 'WAVE',
      m4a:head.slice(4,8) === 'ftyp',
      flac:head.startsWith('fLaC'),
      ogg:head.startsWith('OggS'), opus:head.startsWith('OggS'),
      aac:head.startsWith('ID3') || (b[0] === 255 && (b[1] & 246) === 240)
    };
    if (!ok[kind]) throw Error('The audio header does not match the filename of ' + file.name + '.');
    return {name:file.name, file};
  }

  // Three short, quiet synthesized instrument phrases. No bundled recordings.
  function phrase(name, frequencies) {
    const rate = 22050, samples = rate * 5;
    const bytes = new ArrayBuffer(44 + samples * 2), view = new DataView(bytes);
    const tag = (i,s) => {for (const ch of s) view.setUint8(i++,ch.charCodeAt(0));};
    tag(0,'RIFF'); view.setUint32(4,bytes.byteLength-8,true); tag(8,'WAVEfmt ');
    view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
    view.setUint32(24,rate,true); view.setUint32(28,rate*2,true);
    view.setUint16(32,2,true); view.setUint16(34,16,true);
    tag(36,'data'); view.setUint32(40,samples*2,true);
    for (let i = 0; i < samples; i++) {
      const t = i / rate;
      let sound = 0;
      frequencies.forEach((f,k) => {
        const dt = t - k * .56;
        if (dt < 0) return;
        const phase = 2 * Math.PI * f * dt;
        const a = Math.min(1,dt * 55) * Math.exp(-2.8 * dt);
        sound += a * (Math.sin(phase) + .27 * Math.sin(phase * 2.003));
      });
      view.setInt16(44 + 2*i,sound * Math.min(1,(5-t)*4) * 5300,true);
    }
    return {name:name + '.wav', file:new Blob([bytes],{type:'audio/wav'}), demo:true};
  }

  function mount(ui) {
    const {field, el, button, panel, actions, status, say} = ui;
    const hint = text => el('p',{class:'hint',text});
    const tiles = (...children) => el('div',{class:'tiles'},children);
    const title = field('playlist-title','Playlist name',{maxlength:80,value:'Shop floor'});
    const files = field('playlist-audio','Add audio files',{
      type:'file',multiple:true,accept:'.mp3,.wav,.m4a,.flac,.ogg,.opus,.aac',
      hint:'Choose or drop up to 100 tracks. MP3, WAV, M4A, FLAC, Ogg, Opus or AAC, up to 256 MiB each. Playback depends on your browser.'
    });
    const listFile = field('playlist-file','Open M3U or M3U8',{
      type:'file',accept:'.m3u,.m3u8',
      hint:'Opening a list replaces the queue. Use unique filenames in UTF-8, one per line. Folders and URLs are rejected. Comments are ignored.'
    });
    const order = field('playlist-names','Saved filenames',{type:'textarea',readonly:true,rows:4,maxlength:26000,
      hint:'A project also keeps your playlist name, volume and repeat choice. Reselect the audio to play it again.'});
    const consent = field('music-rights','I have permission to play these tracks in this setting.',{
      type:'checkbox','data-skip':true,
      hint:'For a business or public space, check that your permission covers that use. This player provides no music license.'
    });
    const repeat = field('music-repeat','Repeat',{type:'select',options:[
      ['off','Stop at the end'],['all','Repeat playlist'],['one','Repeat track']
    ]});
    const volume = field('music-volume','Volume',{type:'range',min:0,max:100,value:50});
    const level = el('output',{for:volume.id});
    volume.group.append(level);
    const seek = field('music-time','Position',{type:'range',min:0,max:1000,value:0,'data-skip':true});
    const time = el('output',{for:seek.id});
    seek.group.append(time);
    const tracks = field('music-queue','Select a track',{type:'select',size:5,'data-skip':true});
    const alert = status(), notice = status();
    const label = el('p',{class:'metric','aria-live':'polite'});
    const total = el('p',{class:'hint'});
    const slot = el('div',{hidden:true});
    const sample = button('Try example',demo,true);
    const play = button('Play',toggle);
    const previous = button('Previous',() => move(-1),true);
    const next = button('Next',() => move(1),true);
    const stop = button('Stop',() => {release(); say(notice,'Stopped.');},true);
    const shuffle = button('Shuffle order',mix,true);
    const up = button('Move up',() => shift(-1),true), down = button('Move down',() => shift(1),true);
    const remove = button('Remove track',removeTrack,true);
    const clear = button('Clear queue',() => replace([],0,'Queue cleared.'),true);
    const save = button('Save M3U8',() => {
      ui.download('shop-music.m3u8','#EXTM3U\n' + order.value + '\n','audio/x-mpegurl;charset=utf-8');
      say(alert,'Saved the ordered filenames. Keep the original audio files.');
    });

    panel('Your music',actions(sample,hint('Try three short synthetic chimes without choosing files.')),
      files.group,alert,consent.group);
    panel('Player',label,slot,actions(play,previous,next,stop),seek.group,tiles(volume.group,repeat.group),notice);
    panel('Play order',title.group,total,tracks.group,actions(up,down,shuffle),actions(remove,clear),
      hint('Moving a track changes its place in the queue. Shuffle keeps a playing or paused track first.'),
      actions(save,hint('Saves filenames only. No audio is copied.')),listFile.group,
      el('details',{},el('summary',{text:'What gets saved?'}),order.group));

    let queue = [], cursor = 0;
    let audio = null, url = null, version = 0, waiting = false, ticket = 0;
    const current = () => queue[cursor];
    const allDemo = () => queue.length > 0 && queue.every(track => track.demo);
    const allowed = () => !!current()?.file && (allDemo() || consent.checked);
    const playing = () => !!audio && !audio.paused && !audio.ended;

    function updateTime() {
      const length = Number.isFinite(audio?.duration) ? audio.duration : 0;
      const at = Number.isFinite(audio?.currentTime) ? audio.currentTime : 0;
      seek.disabled = !length;
      seek.value = length ? Math.min(1000,Math.round(1000 * at / length)) : 0;
      time.textContent = clock(at) + ' / ' + clock(length);
      seek.setAttribute('aria-valuetext',time.textContent);
    }
    function updateVolume() {
      if (audio) audio.volume = Number(volume.value) / 100;
      level.textContent = volume.value + '%';
      volume.setAttribute('aria-valuetext',level.textContent);
    }
    function refresh() {
      const count = queue.length, missing = queue.filter(t => !t.file).length;
      label.textContent = count ? (cursor + 1) + ' / ' + count + ' · ' + current().name : 'Choose a track to begin';
      total.textContent = count + (count === 1 ? ' track' : ' tracks') +
        (missing ? ' · ' + missing + ' waiting for audio files' : '');
      consent.group.hidden = !count || allDemo();
      play.textContent = playing() ? 'Pause' : 'Play';
      play.disabled = waiting || !allowed();
      stop.disabled = !audio;
      previous.disabled = up.disabled = waiting || cursor <= 0;
      next.disabled = down.disabled = waiting || cursor + 1 >= count;
      clear.disabled = remove.disabled = tracks.disabled = save.disabled = waiting || !count;
      shuffle.disabled = waiting || count < 2 || (!!audio && count === 2);
      sample.disabled = files.disabled = listFile.disabled = waiting;
      updateTime();
    }
    function list() {
      order.value = queue.map(t => t.name).join('\n');
      tracks.replaceChildren(...queue.map((t,i) => el('option',{
        value:i,selected:i === cursor,text:(i + 1) + '. ' + t.name + (t.file ? '' : ' · choose file')
      })));
      tracks.value = String(cursor);
      refresh();
    }
    function release() {
      version++;
      if (audio) {
        audio.onplay = audio.onpause = audio.onended = audio.onerror = null;
        audio.ontimeupdate = audio.onloadedmetadata = audio.ondurationchange = null;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        audio.remove();
        audio = null;
      }
      if (url) URL.revokeObjectURL(url);
      url = null;
      refresh();
    }
    function replace(items, first, message) {
      ticket++;
      waiting = false;
      release();
      queue = items;
      cursor = first;
      consent.checked = false;
      list();
      say(alert,message);
      say(notice,'');
    }
    function demo() {
      title.value = 'Five o’clock chimes';
      replace([
        phrase('Opening bell',[330,392,494,659,587,494,392]),
        phrase('Afternoon',[294,440,494,587,494,440,370]),
        phrase('Last light',[392,494,587,740,659,494,392])
      ],0,'Demo ready. Press Play to listen. Adding your files replaces the example.');
    }
    function select(index, resume) {
      if (!queue[index]) return;
      release();
      cursor = index;
      tracks.value = String(cursor);
      refresh();
      if (!current().file) {
        say(notice,'Select ' + current().name + ' under Add audio files.',true);
      } else if (resume && allowed()) start();
      else say(notice,'');
    }
    function move(by) { select(cursor + by,playing()); }
    function end() {
      if (repeat.value === 'one') select(cursor,true);
      else if (cursor + 1 < queue.length) select(cursor + 1,true);
      else if (repeat.value === 'all') select(0,true);
      else { release(); say(notice,'End of playlist.'); }
    }
    function start() {
      if (!allowed() || !ui.alive()) return;
      if (!audio) {
        const file = current().file;
        url = URL.createObjectURL(file);
        audio = el('audio',{preload:'metadata','aria-label':'Local playback'});
        slot.replaceChildren(audio);
        updateVolume();
        audio.onloadedmetadata = audio.ontimeupdate = audio.ondurationchange = updateTime;
        audio.onplay = audio.onpause = refresh;
        audio.onended = end;
        audio.onerror = () => {
          release();
          say(notice,'This track could not be played. Try a different file or choose Next.',true);
        };
        audio.src = url;
      }
      const own = ++version;
      say(notice,'');
      audio.play().catch(() => {
        if (own !== version || !ui.alive()) return;
        release();
        say(notice,'Playback did not start. Check the audio format or try Play again.',true);
      });
      refresh();
    }
    function toggle() {
      if (playing()) { version++; audio.pause(); refresh(); }
      else start();
    }
    function shift(by) {
      if (!queue[cursor + by]) return;
      [queue[cursor],queue[cursor+by]] = [queue[cursor+by],queue[cursor]];
      cursor += by;
      list();
    }
    function mix() {
      const fixed = audio ? 1 : 0;
      if (fixed) queue.unshift(...queue.splice(cursor,1));
      const old = queue.slice();
      for (let i = queue.length - 1; i > fixed; i--) {
        const j = fixed + Math.floor(Math.random() * (i + 1 - fixed));
        [queue[i],queue[j]] = [queue[j],queue[i]];
      }
      if (queue.every((t,i) => t === old[i])) queue.push(...queue.splice(fixed,1));
      cursor = 0;
      list();
      say(notice,'New order ready.');
    }
    function removeTrack() {
      release();
      queue.splice(cursor,1);
      cursor = Math.max(0,Math.min(cursor,queue.length - 1));
      if (!queue.length) consent.checked = false;
      list();
      say(notice,'Track removed from this queue.');
    }

    // Validate a whole batch first. A bad selection leaves the queue intact.
    async function add(batch, playlist) {
      if (!batch.length || waiting) return;
      const own = ++ticket;
      waiting = true;
      refresh();
      say(alert,'Checking files…');
      try {
        if (playlist) {
          if (batch.length !== 1 || batch[0].size > 128 * 1024) throw Error('Choose one M3U or M3U8 file up to 128 KiB.');
          const contents = new TextDecoder('utf-8',{fatal:true}).decode(await batch[0].arrayBuffer());
          if (ticket !== own || !ui.alive()) return;
          const existing = new Map(queue.map(t => [t.name,t]));
          const ordered = readList(contents).map(name => existing.get(name) || {name});
          const missing = ordered.filter(t => !t.file).length;
          replace(ordered,0,missing ? 'Playlist opened. Select the missing audio files by name.' : 'Playlist matched your selected files.');
          return;
        }
        if (batch.length > maxTracks) throw Error('Choose up to 100 audio files at a time.');
        const selected = new Map();
        for (const file of batch) {
          if (selected.has(file.name)) throw Error('Choose files with unique names.');
          selected.set(file.name,await verify(file));
          if (ticket !== own || !ui.alive()) return;
        }
        const base = allDemo() ? [] : queue;
        const missing = base.filter(t => !t.file);
        if (missing.length && batch.some(f => !missing.some(t => t.name === f.name))) {
          throw Error('Choose only the missing filenames exactly as shown, or clear the queue to start over.');
        }
        const combined = base.map(t => {
          if (!selected.has(t.name)) return t;
          if (t.file) throw Error('A file named ' + t.name + ' is already in the queue.');
          const item = selected.get(t.name);
          selected.delete(t.name);
          return item;
        }).concat([...selected.values()]);
        if (combined.length > maxTracks) throw Error('Keep the playlist to 100 tracks or fewer.');
        if (allDemo() && title.value === 'Five o’clock chimes') title.value = 'Shop floor';
        replace(combined,base.length ? cursor : 0,'Audio added. Check your permission before pressing Play.');
      } catch (err) {
        if (own === ticket && ui.alive()) say(alert,err.message,true);
      } finally {
        if (own === ticket && ui.alive()) {waiting = false; refresh();}
      }
    }
    for (const picker of [files,listFile]) picker.addEventListener('change',() => {
      const batch = Array.from(picker.files);
      picker.value = '';
      add(batch,picker === listFile);
    });
    function drop(e) {
      if (!Array.from(e.dataTransfer?.types || []).includes('Files') || e.target.id === 'open-project') return;
      e.preventDefault();
      if (e.type === 'drop') {
        if (files.group.contains(e.target)) add(Array.from(e.dataTransfer.files),false);
        if (listFile.group.contains(e.target)) add(Array.from(e.dataTransfer.files),true);
      }
    }
    document.addEventListener('dragover',drop);
    document.addEventListener('drop',drop);
    tracks.addEventListener('change',() => select(Number(tracks.value),false));
    consent.addEventListener('change',() => {
      if (!consent.checked) release();
      refresh();
    });
    volume.addEventListener('input',updateVolume);
    seek.addEventListener('input',() => {
      if (Number.isFinite(audio?.duration)) audio.currentTime = audio.duration * Number(seek.value) / 1000;
    });
    // The shared project loader calls the restore hook again after rolling back a
    // rejected project. Keep the existing File objects and playing track intact.
    let rollingBack = false;
    ui.onRestore(() => {
      if (rollingBack) { rollingBack = false; return; }
      let restored;
      try {
        restored = order.value ? readList(order.value).map(name => ({name})) : [];
      } catch (err) {
        rollingBack = true;
        throw err;
      }
      replace(restored,0,'Project opened. Reselect your audio files in any order.');
      updateVolume();
    });
    ui.cleanup(() => {
      ticket++;
      release();
      queue = [];
      document.removeEventListener('dragover',drop);
      document.removeEventListener('drop',drop);
    });
    updateVolume();
    list();
  }

  Darby.add({
    id:'shop-music', name:'Shop Music', category:'Music', icon:'note',
    description:'Play your own audio in order or shuffle it. Save the queue and reconnect your files later.',
    keywords:'playlist shop store background tracks local mp3 player queue shuffle repeat m3u wav',
    mount
  });
})();
