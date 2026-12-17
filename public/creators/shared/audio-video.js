/* Local audio-to-video. Optional input from a same-origin Darby Tools editor. */
(function (g) {
  'use strict';
  const C = g.DarbyAVCore;
  function mount(root, k) {
    const E = k.el, note = s => E('p', { class: 'hint', text: s }), status = E('p', { role: 'status', 'aria-live': 'polite' });
    const say = (s, bad) => k.say(status, s, bad), safe = fn => async () => { try { await fn(); } catch (e) { say(e.message || String(e), true); } };
    const audioPick = E('input', { type: 'file', accept: 'audio/*', 'aria-label': 'Choose your audio' });
    const imagePick = E('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': 'Choose an optional still image' });
    const title = E('input', { type: 'text', maxlength: 100, placeholder: 'Episode or song title', 'aria-label': 'Video title' }), subtitle = E('input', { type: 'text', maxlength: 180, placeholder: 'A subtitle or credit', 'aria-label': 'Video subtitle' });
    const shape = E('select', { 'aria-label': 'Video shape' }, [E('option', { value: 'landscape', text: 'Landscape · 16:9 · 1280 × 720' }), E('option', { value: 'square', text: 'Square · 1:1 · 1080 × 1080' }), E('option', { value: 'portrait', text: 'Portrait · 9:16 · 720 × 1280' })]);
    const color = E('input', { type: 'color', value: '#0b0e1c', 'aria-label': 'Background color' }), wave = E('input', { type: 'checkbox', checked: true }), consent = E('input', { type: 'checkbox' });
    const start = E('input', { type: 'number', min: 0, step: .1, value: 0, 'aria-label': 'Clip start in seconds' }), end = E('input', { type: 'number', min: .1, step: .1, value: 3, 'aria-label': 'Clip end in seconds' });
    const audio = E('audio', { controls: true, preload: 'metadata', 'aria-label': 'Your source audio' }); audio.style.width = '100%';
    const canvas = E('canvas', { width: 1280, height: 720, role: 'img', 'aria-label': 'Your video composition' }); canvas.style.cssText = 'width:100%;max-height:650px;object-fit:contain;display:block';
    const ctx = canvas.getContext('2d'), progress = E('progress', { max: 1, value: 0, 'aria-label': 'Video export progress' }), details = E('p', { class: 'av-message', 'aria-live': 'polite' }), result = E('div', { class: 'av-result' });
    const artwork = E('p', { class: 'av-message', 'aria-live': 'polite' });
    audio.hidden = true;
    let audioUrl = null, imageUrl = null, outputUrl = null, image = null, file = null, duration = 0, ac = null, mediaSource = null, analyser = null, destination = null, capture = null, frame = null, timeout = null, playing = false, busy = false, disposed = false, revision = 0, activeClip = null, created = null, activeControls = [], cancelReason = null;
    let operation = 0, imageRevision = 0, imageLoading = false, graphPromise = null, graphUnavailable = false;
    const bytes = new Uint8Array(512);
    function field(label, node) { return E('label', {}, [E('span', { text: label }), node]); }
    function wrap(value, x, y, width, size, maxLines) {
      ctx.font = '600 ' + size + 'px sans-serif'; const words = String(value).slice(0, 180).split(/\s+/); let line = '', n = 0;
      // Let fillText fit the entire remaining text on the last permitted line.
      for (const word of words) {
        const next = line ? line + ' ' + word : word;
        if (n < maxLines - 1 && line && ctx.measureText(next).width > width) {
          ctx.fillText(line, x, y + n * size * 1.2, width);
          line = word; n++;
        } else line = next;
      }
      ctx.fillText(line, x, y + n * size * 1.2, width);
    }
    function draw() {
      const w = canvas.width, h = canvas.height, margin = Math.round(w * .065), size = Math.round(w * .052);
      ctx.fillStyle = /^#[a-f0-9]{6}$/i.test(color.value) ? color.value : '#0b0e1c'; ctx.fillRect(0, 0, w, h);
      if (image) { const r = C.cover(image.naturalWidth, image.naturalHeight, w, h); ctx.drawImage(image, r.x, r.y, r.width, r.height); ctx.fillStyle = 'rgba(5,14,24,.56)'; ctx.fillRect(0, 0, w, h); }
      ctx.fillStyle = '#fff'; wrap(title.value, margin, h * .31, w - margin * 2, size, 2); ctx.fillStyle = '#dce5e8'; wrap(subtitle.value, margin, h * .49, w - margin * 2, Math.round(size * .48), 3);
      if (wave.checked) { if (analyser && playing) analyser.getByteTimeDomainData(bytes); else bytes.fill(128); ctx.beginPath(); for (let i = 0; i < bytes.length; i++) { const x = margin + i / (bytes.length - 1) * (w - 2 * margin), y = h * .72 + (bytes[i] - 128) / 128 * h * .10; if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y); } ctx.strokeStyle = '#e0b33a'; ctx.lineWidth = Math.max(2, w / 320); ctx.stroke(); }
      ctx.fillStyle = '#e9eef0'; ctx.font = Math.round(size * .35) + 'px sans-serif'; const at = activeClip ? Math.max(0, audio.currentTime - activeClip.start) : audio.currentTime || 0; ctx.fillText(C.clock(at) + (activeClip ? ' / ' + C.clock(activeClip.seconds) : ''), margin, h - margin);
      if (created === 'test-tone') { ctx.font = Math.round(size * .25) + 'px sans-serif'; ctx.fillText('SYNTHETIC COMPATIBILITY TEST TONE', margin, h - margin * .5); }
    }
    function setBusy(value) { busy = value; audio.controls = !value; activeControls.forEach(n => { n.disabled = value; }); }
    function releaseOutput() { if (outputUrl) URL.revokeObjectURL(outputUrl); outputUrl = null; result.replaceChildren(); }
    function stopPlayback() { playing = false; audio.pause(); if (frame) cancelAnimationFrame(frame); frame = null; clearTimeout(timeout); timeout = null; }
    function cancel(reason) { operation++; cancelReason = typeof reason === 'string' ? reason : 'cancelled'; stopPlayback(); if (capture) capture.cancel(); capture = null; setBusy(false); draw(); say(cancelReason === 'cancelled' ? 'Playback or export cancelled. No unfinished file was offered.' : cancelReason); }
    function frameLoop() { if (!playing || disposed) return; draw(); if (activeClip) progress.value = Math.min(1, Math.max(0, (audio.currentTime - activeClip.start) / activeClip.seconds)); if (activeClip && audio.currentTime >= activeClip.end) { stopPlayback(); if (capture) capture.finish(); else { setBusy(false); say('Audio preview finished.'); } return; } frame = requestAnimationFrame(frameLoop); }
    async function graph() {
      if (graphPromise) return graphPromise;
      graphPromise = (async () => {
        if (graphUnavailable) throw Error('Reload this page before another audio graph attempt.');
        if (!ac) {
          const AC = g.AudioContext || g.webkitAudioContext;
          if (!AC) throw Error('This browser cannot create the audio track for a video.');
          let opened, source, analysis, target;
          try {
            opened = new AC(); analysis = opened.createAnalyser(); analysis.fftSize = 1024;
            target = opened.createMediaStreamDestination(); source = opened.createMediaElementSource(audio);
            source.connect(analysis); analysis.connect(opened.destination); analysis.connect(target);
            if (disposed) throw Error('The page was closed.');
            ac = opened; mediaSource = source; analyser = analysis; destination = target;
          } catch (e) {
            [source, analysis].forEach(n => { try { if (n) n.disconnect(); } catch (_) {} });
            if (target) target.stream.getTracks().forEach(t => t.stop());
            if (opened) { try { Promise.resolve(opened.close()).catch(() => {}); } catch (_) {} }
            // A media element can only be bound to one source node. Do not retry a partial binding.
            if (source) graphUnavailable = true;
            throw e;
          }
        }
        let timer;
        try { await Promise.race([ac.resume(), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Audio did not become ready. Try again from this visible page.')), 12000); })]); }
        finally { clearTimeout(timer); }
      })();
      try { return await graphPromise; } finally { graphPromise = null; }
    }
    function event(target, okay, fail, milliseconds) { return new Promise((resolve, reject) => { let timer; const clean = () => { clearTimeout(timer); target.removeEventListener(okay, yes); if (fail) target.removeEventListener(fail, no); }; const yes = () => { clean(); resolve(); }, no = () => { clean(); reject(Error('The selected file could not be opened by this browser.')); }; target.addEventListener(okay, yes, { once: true }); if (fail) target.addEventListener(fail, no, { once: true }); timer = setTimeout(() => { clean(); reject(Error('The browser took too long to open or seek this audio.')); }, milliseconds || 12000); }); }
    async function seek(at) { if (Math.abs(audio.currentTime - at) < .001) return; const waiting = event(audio, 'seeked', 'error'); audio.currentTime = at; await waiting; }
    let dismissOffer = null;
    function receiveEdit() {
      const owner = g.opener;
      if (!owner || !g.isSecureContext || !/^https?:$/.test(location.protocol) ||
          !g.MessageChannel || g.top !== g || location.hash !== '#audio-to-video') return;
      // Only the opener on the workshop route can receive this port. A direct
      // visit never installs a window message listener or asks for any audio.
      try {
        if (owner.location.origin !== location.origin ||
            owner.location.pathname !== new URL('../workshop.html', location.href).pathname) return;
      } catch { return; }
      const {port1: port, port2} = new MessageChannel();
      const prompt = E('div', {hidden: true});
      const info = E('p', {role: 'status'});
      const fallback = 'Use Save WAV in the editor, then choose the file here.';
      let size = 0, expires = 0, accepted = false;
      let timer = setTimeout(() => close(''), 15000);
      function close(text, received = false) {
        if (dismissOffer !== close) return;
        clearTimeout(timer);
        if (!received) port.postMessage('decline');
        port.close();
        dismissOffer = null;
        prompt.remove();
        if (text) say(text);
      }
      dismissOffer = close;
      const accept = k.btn('Use edited WAV', click => {
        if (!click.isTrusted || accepted || !size || dismissOffer !== close) return;
        if (Date.now() >= expires || revision || disposed || busy) return close(fallback);
        accepted = true;
        accept.disabled = true;
        info.textContent = 'Opening the edit on this device…';
        port.postMessage('accept');
      });
      const skip = k.btn('Skip transfer', () => close('Choose a file here whenever you are ready.'), true);
      prompt.append(info, actions(accept, skip));
      audioPick.closest('.av-drop').before(prompt);
      port.onmessageerror = () => close(fallback);
      port.onmessage = event => {
        if (dismissOffer !== close) return;
        const data = event.data;
        if (data === 'cancel' || revision || disposed || busy) return close('Transfer cancelled. ' + fallback);
        if (!size) {
          const now = Date.now();
          if (!Number.isSafeInteger(data?.size) || data.size < 45 || data.size > C.LIMITS.audioBytes ||
              !Number.isSafeInteger(data.expires) || data.expires <= now || data.expires > now + 120000) {
            return close(fallback);
          }
          size = data.size;
          expires = data.expires;
          clearTimeout(timer);
          timer = setTimeout(() => close('Transfer expired. ' + fallback), expires - now);
          info.textContent = 'Use the edited WAV from your other tab? ' +
            (size / 1048576).toFixed(2) + ' MiB. The offer expires in two minutes.';
          prompt.hidden = false;
          return;
        }
        if (!accepted || Date.now() >= expires || !(data instanceof Blob) ||
            data.type !== 'audio/wav' || data.size !== size) return close(fallback);
        close('', true);
        loadAudio(new File([data], 'edited-recording.wav', {type: 'audio/wav'}))
          .catch(() => { if (!disposed) say('Could not open the edit. ' + fallback, true); });
      };
      try {
        owner.postMessage('darby-wav/1', location.origin, [port2]);
        g.opener = null;
      } catch { close(fallback); }
    }

    async function loadAudio(selected, kind) {
      C.fileCheck(selected, 'audio');
      if (selected.type && !selected.type.startsWith('audio/') && !['application/ogg', 'application/octet-stream', 'video/mp4'].includes(selected.type)) {
        throw Error('Choose an audio file such as MP3, WAV or M4A.');
      }
      dismissOffer?.('');
      const wasTest = created === 'test-tone';
      cancel(); say(''); details.textContent = 'Opening audio…'; audio.hidden = true;
      revision++; const mine = revision; releaseOutput(); if (audioUrl) URL.revokeObjectURL(audioUrl); audioUrl = URL.createObjectURL(selected); file = null; duration = 0; created = kind || 'user-file'; consent.checked = false;
      const loaded = event(audio, 'loadedmetadata', 'error'); audio.src = audioUrl; audio.load();
      try { await loaded; }
      catch (error) {
        if (disposed || mine !== revision) return;
        details.textContent = '';
        throw error;
      }
      if (disposed || mine !== revision) return;
      details.textContent = '';
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) throw Error('This audio has no usable duration. Choose a WAV, MP3 or supported M4A file.');
      audio.hidden = false; file = selected; duration = audio.duration; start.value = 0; end.value = Math.min(duration, C.LIMITS.seconds).toFixed(3); start.max = duration; end.max = duration; activeClip = null; progress.value = 0;
      if (kind === 'test-tone') { title.value = 'My browser export test'; subtitle.value = 'Three-second synthesized tone'; consent.checked = !image && !imageLoading; }
      else if (wasTest) {
        if (title.value === 'My browser export test') title.value = '';
        if (subtitle.value === 'Three-second synthesized tone') subtitle.value = '';
      }
      details.textContent = selected.name + ' · ' + (selected.size / 1048576).toFixed(2) + ' MiB · ' + C.clock(duration) + (kind === 'test-tone' ? ' · synthesized test input' : ' · local file'); draw(); say('Audio ready. Review the image, title and clip length, then render.');
    }
    async function loadImage(selected) {
      const mine = ++imageRevision; imageLoading = true; consent.checked = false; let temp = null;
      try {
        C.fileCheck(selected, 'image'); const signature = C.imageSignature(await selected.slice(0, 16).arrayBuffer());
        if (signature !== selected.type) throw Error('The file bytes do not match PNG, JPEG or WebP.');
        if (disposed || mine !== imageRevision) return;
        temp = URL.createObjectURL(selected); const candidate = new Image();
        const loaded = event(candidate, 'load', 'error'); candidate.src = temp; await loaded;
        if (candidate.naturalWidth * candidate.naturalHeight > C.LIMITS.imagePixels) throw Error('Use a still image with no more than 16 million pixels.');
        if (disposed || mine !== imageRevision) { URL.revokeObjectURL(temp); temp = null; return; }
        if (imageUrl) URL.revokeObjectURL(imageUrl); imageUrl = temp; temp = null; image = candidate; artwork.textContent = selected.name; draw(); say('Your local still image is ready.');
      } catch (e) { if (temp) URL.revokeObjectURL(temp); if (!disposed && mine === imageRevision) throw e; }
      finally { if (mine === imageRevision) imageLoading = false; }
    }

    // A native file input keeps the same keyboard and touch path as the drop target.
    function dropZone(input, kind, help, load) {
      const warning = E('span', { class: 'av-message bad', role: 'alert' });
      const zone = E('label', { class: 'drop av-drop' }, [
        E('strong', { text: 'Drop ' + kind + ' here' }),
        E('span', { class: 'hint', text: help }),
        E('span', { class: 'btn', text: 'Choose ' + kind }),
        input, warning
      ]);
      let request = 0;
      async function pick(files) {
        if (busy || disposed || !files || !files.length) return;
        if (files.length !== 1) {
          warning.textContent = 'Choose one file at a time.';
          return;
        }
        const current = ++request;
        const selected = files[0];
        input.value = '';
        warning.textContent = '';
        try { await load(selected); }
        catch (error) {
          if (current === request && !disposed) warning.textContent = error.message;
        }
      }
      input.onchange = () => pick(input.files);
      zone.addEventListener('dragover', event => {
        event.preventDefault();
        if (!busy) zone.classList.add('over');
      });
      zone.addEventListener('dragleave', () => zone.classList.remove('over'));
      zone.addEventListener('drop', event => {
        event.preventDefault();
        zone.classList.remove('over');
        pick(event.dataTransfer.files);
      });
      return zone;
    }
    // Avoid navigating away from a work in progress when a drop misses its target.
    for (const type of ['dragover', 'drop']) {
      document.addEventListener(type, event => {
        if (event.dataTransfer && Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault();
      });
    }
    audio.addEventListener('ended', () => { if (!playing) return; stopPlayback(); if (capture) capture.finish(); else { setBusy(false); draw(); say('Audio preview finished.'); } });
    audio.addEventListener('error', () => { stopPlayback(); if (capture) capture.fail('Audio playback failed; no video was retained.'); else setBusy(false); });
    async function begin(record) {
      if (busy) return; if (!file) throw Error('Choose your audio first.'); if (imageLoading) throw Error('Wait for the selected still image to finish loading.'); if (record && !consent.checked) throw Error('Confirm that you have permission to use the selected audio and image.');
      const range = C.clip(start.value, end.value, duration); let type = null;
      if (record) { if (!g.MediaRecorder || !canvas.captureStream) throw Error('This browser supports preview but not recording export. Try current desktop Chrome, Edge, Firefox or Safari.'); type = C.mimeType(t => MediaRecorder.isTypeSupported(t)); }
      const mine = ++operation, current = () => !disposed && mine === operation && !cancelReason;
      cancelReason = null; stopPlayback(); activeClip = range; setBusy(true); progress.value = 0; let ownCapture = null, ownStream = null;
      if (record) releaseOutput();
      try {
        await graph(); if (!current()) return; await seek(range.start); if (!current()) return; draw();
        if (record) {
          ownStream = canvas.captureStream(24); destination.stream.getAudioTracks().forEach(t => ownStream.addTrack(t.clone()));
          ownCapture = C.capture(ownStream, (s, options) => new MediaRecorder(s, options), type.mime); capture = ownCapture; ownCapture.start();
          if (!ownCapture.active) { const failed = await ownCapture.done; throw Error(failed.error || 'The browser recorder could not start.'); }
        }
        playing = true; frameLoop(); timeout = setTimeout(() => { stopPlayback(); if (ownCapture) ownCapture.fail('The export stopped because audio did not finish in its time bound. Keep this page visible.'); else { setBusy(false); say('Preview timed out.', true); } }, (range.seconds + 15) * 1000);
        let playTimer; try { await Promise.race([audio.play(), new Promise((_, reject) => { playTimer = setTimeout(() => reject(Error('Audio playback did not start.')), 12000); })]); } finally { clearTimeout(playTimer); }
        if (!current()) { if (ownCapture) { ownCapture.cancel(); await ownCapture.done; } return; }
        say(record ? 'Rendering ' + type.extension.toUpperCase() + ' in real time. Keep this page open and visible.' : 'Playing your composition.');
        if (!record) return;
        const outcome = await ownCapture.done; if (capture === ownCapture) capture = null;
        if (!current()) return; stopPlayback(); if (outcome.cancelled) { say('Export cancelled. No unfinished file was offered.'); return; } if (outcome.error) throw Error(outcome.error); if (!outcome.bytes) throw Error('The browser produced no video bytes.');
        const blob = new Blob(outcome.parts, { type: outcome.mime }); releaseOutput(); outputUrl = URL.createObjectURL(blob);
        result.append(E('h3', { text: 'Your video is ready' }), E('video', { src: outputUrl, controls: true, style: 'display:block;width:100%;max-height:550px' }), k.btn('Save my video · ' + type.extension.toUpperCase(), () => k.saveBlob('my-audio-video.' + type.extension, blob)), note(canvas.width + ' × ' + canvas.height + ' · ' + range.seconds.toFixed(1) + ' seconds · ' + (blob.size / 1048576).toFixed(2) + ' MiB · ' + type.mime), note('Review the saved video and its sound before posting. Files are not uploaded or posted for you.'));
        say('Video ready. It was rendered entirely in this browser.'); progress.value = 1; draw();
      } catch (e) {
        if (ownCapture) { ownCapture.cancel(); await ownCapture.done; }
        else if (ownStream) ownStream.getTracks().forEach(t => t.stop());
        if (capture === ownCapture) capture = null;
        if (current()) { stopPlayback(); throw e; }
      }
      finally { if (mine === operation && (record || !playing)) setBusy(false); }
    }
    shape.onchange = () => { const d = C.dimensions(shape.value); canvas.width = d[0]; canvas.height = d[1]; draw(); }; [title, subtitle, color, wave].forEach(n => n.addEventListener('input', draw));
    const preview = k.btn('Preview my composition', safe(() => begin(false)), true), render = k.btn('Render my video', safe(() => begin(true))), test = k.btn('Try a three-second test tone', safe(() => loadAudio(new File([C.testWav()], 'synthetic-test-tone.wav', { type: 'audio/wav' }), 'test-tone'))), removeImage = k.btn('Use a solid background', () => { imageRevision++; imageLoading = false; if (imageUrl) URL.revokeObjectURL(imageUrl); imageUrl = null; image = null; imagePick.value = ''; artwork.textContent = ''; draw(); }, true);
    activeControls = [audioPick, imagePick, title, subtitle, shape, color, wave, start, end, preview, render, test, removeImage, consent];
    const fields = (...items) => E('div', { class: 'av-fields' }, items);
    const actions = (...items) => E('div', { class: 'actions' }, items);
    const check = (input, label) => E('label', { class: 'av-check' }, [input, E('span', { text: label })]);
    k.panel('Your audio', [
      dropZone(audioPick, 'audio', 'MP3, WAV or other supported audio up to 64 MiB', loadAudio),
      details, audio,
      E('details', {}, [
        E('summary', { text: 'Check browser export without choosing a personal file' }),
        note('Use a three-second tone made on this device. It replaces the current audio and title.'), test
      ])
    ]);
    k.panel('Your video', [
      fields(field('Title', title), field('Subtitle or credit', subtitle)),
      fields(field('Video shape', shape), field('Background color', color)),
      dropZone(imagePick, 'artwork', 'Optional PNG, JPEG or WebP up to 12 MiB and 16 megapixels', loadImage),
      artwork, actions(removeImage, check(wave, 'Show the audio waveform')), canvas
    ]);
    k.panel('Preview and save', [
      fields(field('Start in seconds', start), field('End in seconds', end)),
      check(consent, 'I have permission to use the selected audio and image in this video.'),
      note('Keep this tab visible while rendering. A ten-minute clip takes ten minutes. Save up to 128 MiB as WebM or MP4, depending on your browser.'),
      actions(preview, render, k.btn('Cancel playback or export', cancel, true)), progress, status, result
    ]);
    document.addEventListener('visibilitychange', () => { if (document.hidden && busy) cancel('The page was hidden. Playback or export was cancelled; keep this page visible and try again.'); });
    receiveEdit();
    g.addEventListener('pagehide', () => { dismissOffer?.(''); disposed = true; revision++; operation++; imageRevision++; stopPlayback(); if (capture) capture.cancel(); [audioUrl, imageUrl, outputUrl].filter(Boolean).forEach(u => URL.revokeObjectURL(u)); audio.removeAttribute('src'); audio.load(); if (destination) destination.stream.getTracks().forEach(t => t.stop()); if (ac) ac.close().catch(() => {}); }, { once: true });
    draw();
  }
  g.DarbyAudioVideo = { mount };
})(window);
