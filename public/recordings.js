/* Offline recording tools. The source is decoded afresh on every run, so edits never stack. */
(() => {
  'use strict';
  const A = window.DarbyAudio;
  const RATE = 44100, LIMIT = 32 * 1024 * 1024, SECONDS = 300;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const amplitude = db => 10 ** (db / 20);
  const decibels = linear => 20 * Math.log10(Math.max(1e-8, linear));
  const seconds = n => n.toFixed(2) + ' s';
  const dbText = n => n < -96 ? 'below -96 dBFS' : n.toFixed(1) + ' dBFS';
  const asWav = (tracks, rate = RATE) => new Blob(A.wavChunks(tracks, rate), {type: 'audio/wav'});

  // Vary amplitude, pause duration, background hum and high frequency noise separately.
  function sample(noisy) {
    const tracks = [new Float32Array(RATE * 12), new Float32Array(RATE * 12)];
    const spans = [[.3, 2.3, .055], [2.7, 4.1, .09], [6.8, 9.6, .42], [10.1, 11.6, .14]];
    for (const [start, end, amp] of spans) {
      for (let i = Math.round(RATE * start); i < Math.round(RATE * end); i++) {
        const t = i / RATE, phase = 2 * Math.PI * (220 * t + .35 * Math.sin(13 * t));
        const env = Math.max(0, Math.min(1, (t - start) * 30, (end - t) * 30)) * (.8 + .2 * Math.cos(t * 28));
        tracks[0][i] = amp * env * (Math.sin(phase) + .3 * Math.sin(phase * 2));
        tracks[1][i] = .75 * tracks[0][i];
      }
    }
    if (noisy) {
      let seed = 29, prior = 0;
      for (let i = 0; i < tracks[0].length; i++) {
        seed = seed * 16807 % 2147483647;
        const noise = seed / 2147483647 - .5;
        const interference = .035 * Math.sin(2 * Math.PI * 60 * i / RATE) + .03 * (noise - prior);
        prior = noise;
        for (const track of tracks) track[i] += interference;
      }
    }
    return new File([asWav(tracks)], 'Example tones.wav', {type: 'audio/wav'});
  }

  function peakOf(tracks) {
    let peak = 0;
    for (const track of tracks) {
      for (let i = 0; i < track.length; i++) peak = Math.max(peak, Math.abs(track[i]));
    }
    if (!Number.isFinite(peak)) throw Error('Some audio samples are unreadable. Try a fresh export.');
    return peak;
  }
  function scale(tracks, factor) {
    for (const track of tracks) for (let i = 0; i < track.length; i++) track[i] *= factor;
  }

  // A single envelope for both channels preserves the stereo balance. Active RMS uses
  // the stronger channel in each 20 ms frame. It is a relative level, not a LUFS reading.
  function measure(tracks) {
    const frames = A.frameLevelsDb(tracks, RATE, 20);
    let loudest = -100;
    for (const frame of frames) loudest = Math.max(loudest, frame);
    const gate = Math.max(-72, loudest - 40, A.autoPauseThresholdDb(frames));
    const sums = new Float64Array(frames.length + 1), counts = new Uint32Array(frames.length + 1);
    for (let i = 0; i < frames.length; i++) {
      const active = frames[i] >= gate;
      sums[i + 1] = sums[i] + (active ? 10 ** (frames[i] / 10) : 0);
      counts[i + 1] = counts[i] + Number(active);
    }
    const level = (a, b) => counts[b] === counts[a] ? null :
      10 * Math.log10((sums[b] - sums[a]) / (counts[b] - counts[a]));
    return {n: frames.length, level, average: level(0, frames.length)};
  }
  function levelAudio(tracks, mode) {
    const before = measure(tracks);
    if (before.average === null) throw Error('The recording is too quiet to level reliably. Check your source audio.');
    const target = mode === 'quiet' ? -22 : -18;
    if (mode !== 'music') {
      // Smooth the local gain over 0.8 seconds, then interpolate between frame centers.
      const gains = new Float32Array(before.n);
      for (let i = 0; i < before.n; i++) {
        const local = before.level(Math.max(0, i - 20), Math.min(before.n, i + 21));
        gains[i] = amplitude(clamp(.72 * (before.average - (local ?? before.average)), -9, 9));
      }
      const step = RATE / 50;
      for (const track of tracks) {
        for (let i = 0; i < track.length; i++) {
          const f = clamp(i / step - .5, 0, gains.length - 1), j = Math.floor(f);
          track[i] *= gains[j] + (gains[Math.min(j + 1, gains.length - 1)] - gains[j]) * (f - j);
        }
      }
    }
    const after = measure(tracks).average;
    const gain = Math.min(18, target - (after ?? before.average), -1 - decibels(peakOf(tracks)));
    scale(tracks, amplitude(gain));
    return 'Active RMS changed from ' + dbText(before.average) + ' to ' +
      dbText(measure(tracks).average ?? -100) + '. Sample peak ' + dbText(decibels(peakOf(tracks))) + '.';
  }

  function processShow(tracks, rhythm, mode) {
    const frames = A.frameLevelsDb(tracks, RATE, 10);
    const pauses = A.findPauses(frames, .01, {
      thresholdDb: A.autoPauseThresholdDb(frames), minPauseSec: rhythm === 'quick' ? .9 : 1.5
    });
    const original = tracks[0].length / RATE;
    const {cuts} = A.planTrim(pauses, original, {
      keepSec: rhythm === 'quick' ? .32 : .65, edgeKeepSec: .2
    });
    const trimmed = A.trimPauses(tracks, RATE, cuts, {fadeMs: 12});
    const sentence = cuts.length ? 'Shortened ' + cuts.length + (cuts.length === 1 ? ' gap' : ' gaps') +
      ' and removed ' + seconds(original - trimmed.durationSec) + '.' : 'No distinct long gaps found.';
    return {tracks: trimmed.channels, notes: [sentence, levelAudio(trimmed.channels, mode)]};
  }

  function cut(tracks, requested, offset) {
    const length = tracks[0].length;
    let start = 0, count = Math.min(length, Math.round(requested * RATE));
    if (offset !== '') {
      start = Math.round(Number(offset) * RATE);
      if (start < 0 || start >= length) throw Error('The start must be inside the recording.');
      count = Math.min(length - start, count);
    } else if (count < length) {
      // Rank windows by total squared amplitude in both channels. Scan every 10 ms
      // and always include the final possible start, even between grid intervals.
      const power = i => tracks[0][i] ** 2 + (tracks[1] ? tracks[1][i] ** 2 : 0);
      let sum = 0;
      for (let i = 0; i < count; i++) sum += power(i);
      let best = sum;
      for (let i = count; i < length; i++) {
        sum += power(i) - power(i - count);
        const at = i + 1 - count;
        if ((at % (RATE / 100) === 0 || i === length - 1) && sum > best) { best = sum; start = at; }
      }
    }
    if (count < .1 * RATE) throw Error('Leave at least 0.1 seconds of audio after the start.');
    const clip = tracks.map(track => track.subarray(start, start + count));
    const fade = Math.min(Math.round(RATE * .008), Math.floor(count / 2));
    for (const channel of clip) {
      for (let i = 0; i < fade; i++) {
        const g = .5 - .5 * Math.cos(Math.PI * i / fade);
        channel[i] *= g;
        channel[count - 1 - i] *= g;
      }
    }
    const reason = offset === '' ? 'Highest average power' : 'Manual cut';
    const shortened = Math.round(requested * RATE) > count;
    return {tracks: clip, start: start / RATE, notes: [
      reason + ' from ' + seconds(start / RATE) + ' to ' + seconds((start + count) / RATE) +
      (shortened ? '. Shortened to fit the available recording.' : '.')
    ]};
  }

  // Second-order notch and low-pass filters, with independent histories for left/right.
  function biquad(tracks, frequency, notch) {
    const w = 2 * Math.PI * frequency / RATE, c = Math.cos(w);
    const alpha = Math.sin(w) / (2 * (notch ? 20 : Math.SQRT1_2)), a0 = 1 + alpha;
    const a1 = -2 * c / a0, a2 = (1 - alpha) / a0;
    const b0 = (notch ? 1 : (1 - c) / 2) / a0;
    const b1 = notch ? a1 : 2 * b0;
    for (const track of tracks) {
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < track.length; i++) {
        const x = track[i], y = b0 * (x + x2) + b1 * x1 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y; track[i] = y;
      }
    }
  }
  function clean(tracks, hum, lowPass) {
    if (!hum && !lowPass) throw Error('Choose a hum filter or a hiss filter.');
    const notes = [];
    if (hum) {
      for (let n = 1; n <= 3; n++) biquad(tracks, n * hum, true);
      notes.push('Reduced tones at ' + [hum, hum * 2, hum * 3].join(', ') + ' Hz.');
    }
    if (lowPass) {
      biquad(tracks, lowPass, false);
      notes.push('Rolled off frequencies above ' + (lowPass / 1000) + ' kHz.');
    }
    return {tracks, notes};
  }

  function chapter(tracks, target, ceiling) {
    let sum = 0, fullScale = 0;
    for (const track of tracks) for (const x of track) {
      sum += x * x;
      if (Math.abs(x) >= .9999) fullScale++;
    }
    const rms = decibels(Math.sqrt(sum / (tracks.length * tracks[0].length)));
    const peak = decibels(peakOf(tracks));
    const gain = Math.min(18, target - rms, ceiling - peak);
    const notes = [
      'Whole-file RMS ' + dbText(rms) + '. Sample peak ' + dbText(peak) + '.',
      'Adjusted by ' + gain.toFixed(1) + ' dB to ' + dbText(rms + gain) +
      ' RMS and ' + dbText(peak + gain) + ' peak.'
    ];
    if (Math.abs(rms + gain - target) > .1) notes.push('Target out of reach within the peak ceiling or 18 dB gain limit.');
    if (fullScale) notes.push(fullScale + ' samples near full scale. Listen for distortion in the source.');
    const report = ['Narration measurements', 'Method v1. Whole-file RMS across all channels, including quiet sections.',
      'Sample peak is the largest absolute decoded sample. Measurements precede WAV quantization.',
      'Target RMS ' + dbText(target) + '. Peak ceiling ' + dbText(ceiling) + '.',
      'Duration ' + seconds(tracks[0].length / RATE) + '. Channels ' + tracks.length + '.',
      ...notes, 'Check your publisher’s current requirements separately.'].join('\n');
    scale(tracks, amplitude(gain));
    return {tracks, notes, report};
  }

  function sermon(tracks, minimum, keepAt) {
    const duration = tracks[0].length / RATE;
    const markers = keepAt ? keepAt.split(',').map(text => {
      if (!/^\d{1,3}(?:\.\d+)?$/.test(text.trim()) || Number(text) >= duration)
        throw Error('Enter seconds inside the recording, separated by commas.');
      return Number(text);
    }) : [];
    const frames = A.frameLevelsDb(tracks, RATE, 10);
    const pauses = A.findPauses(frames, .01, {
      thresholdDb: A.autoPauseThresholdDb(frames), minPauseSec: minimum, edgeMinSec: .5
    });
    const edit = pauses.filter(p => !markers.some(t => t >= p.start && t < p.end));
    const {cuts} = A.planTrim(edit, duration, {keepSec: 1.2, edgeKeepSec: .25});
    const shorter = A.trimPauses(tracks, RATE, cuts, {fadeMs: 12});
    const notes = [
      'Marked gaps preserved · ' + (pauses.length - edit.length) + '. Shortened ' + cuts.length +
        (cuts.length === 1 ? ' gap by ' : ' gaps by ') + seconds(duration - shorter.durationSec) + ' in total.',
      levelAudio(shorter.channels, 'voice')
    ];
    const report = ['Recording edit list', ...notes,
      'Original times removed before the 12 ms blends.',
      ...cuts.map(c => seconds(c.start) + ' to ' + seconds(c.end))].join('\n');
    return {tracks: shorter.channels, notes, report};
  }

  function hold(tracks, length, fill) {
    const total = length * RATE;
    const output = tracks.map(track => {
      const out = new Float32Array(total);
      for (let start = 0; start < total; start += track.length) {
        const size = Math.min(track.length, total - start);
        out.set(track.subarray(0, size), start);
        const fade = Math.min(Math.round(RATE * .04), Math.floor(size / 2));
        for (let i = 0; i < fade; i++) {
          out[start + i] *= i / fade;
          out[start + size - i - 1] *= i / fade;
        }
        if (fill === 'silence') break;
      }
      return out;
    });
    const repeats = Math.ceil(total / tracks[0].length);
    const note = repeats > 1 ? (fill === 'silence' ? 'Added silence after the source.' :
      'Used the source ' + repeats + ' times, cropping the final repeat to fit.') :
      'Used the first ' + length + ' seconds.';
    return {tracks: output, notes: [note, 'Short fades soften the edges. The preview loops until paused.']};
  }

  async function greeting(tracks, rate, mix) {
    if (mix === 'right' && tracks.length === 1) throw Error('A mono source has no separate right channel. Choose Mix or Left.');
    const mono = mix === 'right' ? tracks[1] : tracks[0];
    if (tracks.length === 2 && mix === 'mix') {
      for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] + tracks[1][i]) / 2;
    }
    if (peakOf([mono]) < .00001) throw Error('No sound in this mix. Try a single channel.');
    const frames = A.frameLevelsDb([mono], RATE, 10);
    const pauses = A.findPauses(frames, .01, {thresholdDb: A.autoPauseThresholdDb(frames)});
    const plan = A.planTrim(pauses.filter(p => p.edge), mono.length / RATE, {edgeKeepSec: .15});
    const trimmed = A.trimPauses([mono], RATE, plan.cuts).channels[0];
    // Browser resampling applies anti-alias filtering before lowering the rate.
    const context = new OfflineAudioContext(1, Math.round(trimmed.length * rate / RATE), rate);
    const source = context.createBufferSource();
    const input = context.createBuffer(1, trimmed.length, RATE);
    input.copyToChannel(trimmed, 0);
    source.buffer = input;
    source.connect(context.destination);
    source.start();
    const audio = (await context.startRendering()).getChannelData(0);
    const peak = peakOf([audio]);
    if (peak < .00001) throw Error('The output is silent. Check the original and selected channel.');
    const gain = Math.min(18, -3 - decibels(peak));
    scale([audio], amplitude(gain));
    return {tracks: [audio], rate, notes: [
      'Trimmed ' + plan.cuts.length + ' quiet edges. Kept pauses inside the greeting.',
      'Output sample peak ' + dbText(decibels(peak) + gain) + '.'
    ]};
  }

  function plot(canvas, tracks) {
    const context = canvas.getContext('2d');
    if (!context) return;
    const w = canvas.width, h = canvas.height, length = tracks[0].length;
    context.fillStyle = '#0b0e1c';
    context.fillRect(0, 0, w, h);
    for (let channel = 0; channel < tracks.length; channel++) {
      const track = tracks[channel], half = h / (2 * tracks.length), center = half * (2 * channel + 1);
      context.fillStyle = channel === 0 ? '#e0b33a' : '#e46fa8';
      for (let x = 0; x < w; x += 3) {
        const from = Math.floor(x * length / w), to = Math.floor((x + 3) * length / w);
        let peak = 0;
        for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(track[i]));
        const extent = Math.max(1, half * peak);
        context.fillRect(x, center - extent, 2, extent * 2);
      }
    }
  }

  function mount(ui, id) {
    const {el, button, panel, field, actions, status, say, finish, download, cleanup, alive, result} = ui;
    const isShow = id === 'show-on-autopilot', isCut = id === 'clip-cutter', isClean = id === 'noise-cleaner';
    const isBook = id === 'audiobook-ready', isSermon = id === 'sermon-ready';
    const isHold = id === 'hold-line', isPhone = id === 'phone-greeting';
    const operation = isShow ? 'Trim and level' : isCut ? 'Cut my clip' : isClean ? 'Clean my audio' :
      isSermon ? 'Prepare excerpt' : isBook ? 'Measure and adjust' : isHold ? 'Make a loop' :
      isPhone ? 'Convert greeting' : 'Level my audio';
    const file = el('input', {type: 'file', id: 'audio-source', accept: 'audio/*,.wav,.mp3,.m4a,.ogg,.flac'});
    const original = el('audio', {controls: true, preload: 'metadata', hidden: true, 'aria-label': 'Original recording'});
    const message = status(), sourceName = el('p', {class: 'hint', hidden: true});
    const choose = button('Try example', () => {
      file.value = '';
      select(sample(isClean));
    }, true);
    const clear = button('Remove file', () => {
      reset();
      say(message, 'Recording removed from this tab.');
    }, true);
    clear.hidden = true;
    const area = panel('Your recording',
      el('p', {text: 'Drop one audio file here or choose one from this device.'}),
      actions(el('label', {class: 'btn file-open'}, 'Choose audio', file), choose, clear),
      el('p', {class: 'hint', text: 'Mono or stereo, up to 5 minutes and 32 MiB. Try a WAV file for best compatibility.'}),
      sourceName, original);
    const options = [];
    function control(key, label, opts) {
      const spec = field(key, label, opts);
      options.push(spec);
      return spec;
    }
    function menu(key, label, choices) {
      return control(key, label, {type: 'select', value: choices[0][0], options: choices});
    }
    let mode, rhythm, duration, offset, hum, hiss, target, ceiling, minimum, keepAt, length, fill, rate, mix;
    const extra = [];
    if (isShow) rhythm = menu('pace', 'Pause length', [
      ['normal', 'Natural · keep 0.65 s'],
      ['quick', 'Tight · keep 0.32 s']
    ]);
    if (isShow || id === 'level-audio') mode = menu('level-preset', 'Level preset', [
      ['voice', 'Speech · -18 dBFS'],
      ['quiet', 'Soft speech · -22 dBFS'],
      ['music', 'Music · -18 dBFS']
    ]);
    if (isCut) {
      duration = control('clip-length', 'Length in seconds', {
        type: 'number', required: true, min: .1, max: SECONDS, step: 'any', value: 5
      });
      offset = control('clip-start', 'Start in seconds', {
        type: 'number', min: 0, max: SECONDS, step: 'any', placeholder: 'Automatic',
        hint: 'Leave blank to find the loudest stretch. A long clip ends at the end of your file.'
      });
      extra.push(actions(button('Use player position', () => {
        if (!selected || !Number.isFinite(original.duration)) {
          say(message, 'Choose a playable recording first.', true);
          return;
        }
        offset.value = original.currentTime.toFixed(3);
        offset.dispatchEvent(new Event('input', {bubbles: true}));
      }, true), button('Find automatically', () => {
        offset.value = '';
        offset.dispatchEvent(new Event('input', {bubbles: true}));
      }, true)));
    }
    if (isClean) {
      hum = menu('hum', 'Electrical hum', [['60','60 Hz and harmonics'],['50','50 Hz and harmonics'],['0','Off']]);
      hiss = menu('hiss', 'High-frequency hiss', [['8000','Gentle · 8 kHz'],['5000','Stronger · 5 kHz'],['0','Off']]);
    }
    if (isBook) {
      target = control('chapter-rms', 'Target RMS in dBFS', {type:'number', min:-40, max:-10, step:.1, value:-20, required:true});
      ceiling = control('chapter-peak', 'Maximum sample peak in dBFS', {type:'number', min:-12, max:-1, step:.1, value:-3.5, required:true});
    }
    if (isSermon) {
      minimum = menu('long-gaps', 'Shorten pauses over', [['2','2 seconds'],['4','4 seconds'],['8','8 seconds']]);
      keepAt = control('keep-pauses', 'Keep reflective pauses', {
        placeholder:'5, 42.2', maxlength:500,
        hint:'Optional. Enter a time in seconds inside each pause to keep, separated by commas.'
      });
    }
    if (isHold) {
      length = menu('loop-length', 'Loop length', ['15','10','30','90'].map(n => [n, n + ' seconds']));
      fill = menu('loop-fill', 'For short sources', [['repeat','Repeat until full'],['silence','Fill with silence']]);
    }
    if (isPhone) {
      rate = menu('phone-rate', 'Mono sample rate', [['8000','8 kHz'],['16000','16 kHz']]);
      mix = menu('phone-mix', 'Source channel', [['mix','Mix to mono'],['left','Left'],['right','Right']]);
    }
    const info = isShow ? 'Each file runs automatically. Natural shortens pauses over 1.5 seconds. Tight starts at 0.9 seconds. Check quiet speech before sharing.' :
      isCut ? 'Automatic selection measures sound energy. It can pick applause or background noise. Every cut has short edge fades.' :
      isClean ? 'The filters can soften speech or music. They reduce steady tones and hiss, but cannot separate voices from background sounds.' :
      isBook ? 'Use your own targets for a short reading. The meter includes pauses and both channels. The adjustment uses one gain, up to 18 dB. Check publisher requirements separately.' :
      isSermon ? 'Work with a short excerpt. Keep 1.2 seconds of long pauses, trim quiet ends and balance speech. Check each cut and permission before sharing.' :
      isHold ? 'Prepare a fixed-length sample with audio you may use. Check your phone system’s file requirements before installing it.' :
      isPhone ? 'Choose an existing greeting. Trim quiet ends and adjust the level for a mono PCM WAV. Confirm compatibility with your phone system.' :
      'Speech presets gently adjust louder and softer passages together across both channels. Music applies one gain to the entire track.';
    const go = button(operation, run);
    panel('Edit settings', el('p', {text: info}), el('div', {class: 'tiles'}, options.map(option => option.group)),
      extra, actions(go), message, el('p', {class: 'hint', text: mode ?
        'Targets use active RMS, with a -1 dBFS sample peak ceiling. Actual levels vary. Save the settings to reuse them with another recording.' :
        'Listen before sharing. A new 16-bit WAV is created and your original stays unchanged.'}));

    let selected = null, sourceURL = '', resultURL = '', preview = null, revision = 0, busy = false;
    let cancelProbe = null, stopTransfer = null;

    // Send only the processed WAV, after a second click in the destination.
    // The new tab provides a private channel. Nothing goes into the URL or storage.
    function videoControls(wav, current) {
      const manual = 'Choose Save WAV, then select the saved file in Audio to Video.';
      const feedback = status();
      const send = button('Open in Audio to Video', openVideo, true);
      const stop = button('Cancel transfer', () => stopTransfer?.('Transfer cancelled.'), true);
      stop.hidden = true;
      const available = window.isSecureContext && /^https?:$/.test(location.protocol) &&
        window.MessageChannel && window.top === window;
      const hint = el('p', {class: 'hint', text: available ?
        'Opens a new tab. Confirm there to use the edit without saving a file.' : manual});
      if (!available) return [hint];
      return [actions(send, stop), hint, feedback];

      function openVideo(click) {
        if (!click.isTrusted || stopTransfer || !current()) return;
        const target = new URL('creators/index.html#audio-to-video', location.href);
        let tab, port, timer;
        const expires = Date.now() + 120000;
        const failed = 'Could not transfer the edit. ' + manual;
        // Checking the destination again on acceptance rules out a navigated tab.
        function valid() {
          try {
            return current() && Date.now() < expires && !tab.closed && tab.location.href === target.href;
          } catch { return false; }
        }
        function end(text, sent = false) {
          if (stopTransfer !== end) return;
          window.removeEventListener('message', ready);
          clearTimeout(timer);
          if (port) {
            if (!sent) port.postMessage('cancel');
            port.close();
          }
          stopTransfer = null;
          send.disabled = false;
          stop.hidden = true;
          say(feedback, text);
        }
        function ready(event) {
          if (!event.isTrusted || event.origin !== location.origin || event.source !== tab ||
              event.data !== 'darby-wav/1' || event.ports.length !== 1) return;
          window.removeEventListener('message', ready);
          port = event.ports[0];
          if (!valid()) return end(failed);
          port.onmessageerror = () => end(failed);
          port.onmessage = answer => {
            if (stopTransfer !== end) return;
            if (answer.data === 'decline') return end('Transfer cancelled. Your edit is still here.');
            if (answer.data !== 'accept' || !valid()) return end(failed);
            try {
              port.postMessage(wav);
              end('WAV sent to the new tab. Keep a copy with Save WAV.', true);
            } catch { end(failed); }
          };
          port.postMessage({size: wav.size, expires});
        }
        try { tab = window.open(target.href, '_blank'); } catch { /* Save remains available. */ }
        if (!tab) return say(feedback, 'The new tab could not open. ' + manual, true);
        preview.pause();
        original.pause();
        stopTransfer = end;
        send.disabled = true;
        stop.hidden = false;
        say(feedback, 'Keep this tab open. Accept the edited WAV in the new tab within two minutes.');
        window.addEventListener('message', ready);
        timer = setTimeout(() => end('Transfer expired. ' + manual), 120000);
      }
    }
    // Ask the player for the encoded duration before allocating expanded PCM.
    function probeDuration() {
      if (original.error) return Promise.reject(Error('This file could not be decoded. Try a WAV file.'));
      if (original.readyState >= 1) return Promise.resolve(original.duration);
      return new Promise((resolve, reject) => {
        const remove = () => {
          clearTimeout(timer);
          original.removeEventListener('loadedmetadata', ready);
          original.removeEventListener('error', failed);
          cancelProbe = null;
        };
        const ready = () => { remove(); resolve(original.duration); };
        const failed = () => { remove(); reject(Error('This file could not be decoded. Try a WAV file.')); };
        const timer = setTimeout(failed, 12000);
        cancelProbe = () => { remove(); resolve(NaN); };
        original.addEventListener('loadedmetadata', ready);
        original.addEventListener('error', failed);
      });
    }
    function close(player, url) {
      if (player && url) {
        player.pause(); player.removeAttribute('src'); player.load();
        URL.revokeObjectURL(url);
      }
    }
    function discard() {
      stopTransfer?.('');
      if (cancelProbe) cancelProbe();
      close(preview, resultURL);
      preview = null; resultURL = '';
      result.replaceChildren(); result.hidden = true;
    }
    function lock(value) {
      busy = value;
      for (const item of [file, choose, go, ...options]) item.disabled = value;
    }
    function reset(keepFile = false) {
      revision++;
      discard(); close(original, sourceURL);
      selected = null; sourceURL = ''; sourceName.textContent = ''; sourceName.hidden = true; original.hidden = true;
      if (!keepFile) file.value = '';
      clear.hidden = true; lock(false); say(message,'');
    }
    function invalidate() {
      if (!selected) return;
      revision++; lock(false); discard();
      say(message, 'Settings changed. Run the edit again to hear the result.');
    }
    function select(input) {
      if (!input || busy) return;
      reset(input === file.files[0]);
      if (!input.size || input.size > LIMIT) {
        say(message, 'Choose a nonempty recording up to 32 MiB.', true);
        return;
      }
      selected = input;
      sourceURL = URL.createObjectURL(selected); original.src = sourceURL;
      original.hidden = false; clear.hidden = false; sourceName.hidden = false;
      sourceName.textContent = input.name + ' · ' + (input.size / 1048576).toFixed(2) + ' MiB';
      say(message, '');
      if (isShow) run();
    }

    async function run() {
      if (busy) return;
      if (!selected) { say(message, 'Choose a recording or try the example first.', true); return; }
      for (const item of options) if (!item.reportValidity()) return;
      if (isClean && !Number(hum.value) && !Number(hiss.value)) {
        say(message, 'Choose a hum filter or a hiss filter.', true);
        return;
      }
      const token = ++revision;
      const current = () => alive() && token === revision;
      discard(); lock(true); original.pause();
      say(message, 'Processing on this device…');
      try {
        const reported = await probeDuration();
        if (!current()) return;
        if (!Number.isFinite(reported) && selected.size > 4 * 1024 * 1024) {
          throw Error('Could not confirm the duration of this file. Try a WAV with a known duration.');
        }
        if (Number.isFinite(reported) && reported > SECONDS) {
          throw Error('Choose a recording of up to five minutes.');
        }
        if (!window.OfflineAudioContext) throw Error('This browser cannot decode audio locally. Try a current desktop browser.');
        const decoder = new OfflineAudioContext(2, 1, RATE);
        const data = await selected.arrayBuffer();
        if (!current()) return;
        const decoded = await decoder.decodeAudioData(data);
        if (!current()) return;
        if (decoded.duration < .1 || decoded.duration > SECONDS || decoded.numberOfChannels > 2) {
          throw Error('Choose mono or stereo audio between 0.1 seconds and five minutes.');
        }
        const tracks = Array.from({length: decoded.numberOfChannels}, (_, c) => decoded.getChannelData(c));
        if (peakOf(tracks) < .00001) throw Error('The recording appears silent. Try another source.');
        const edited = isShow ? processShow(tracks, rhythm.value, mode.value) :
          isCut ? cut(tracks, Number(duration.value), offset.value) :
          isClean ? clean(tracks, Number(hum.value), Number(hiss.value)) :
          isBook ? chapter(tracks, Number(target.value), Number(ceiling.value)) :
          isSermon ? sermon(tracks, Number(minimum.value), keepAt.value.trim()) :
          isHold ? hold(tracks, Number(length.value), fill.value) :
          isPhone ? await greeting(tracks, Number(rate.value), mix.value) :
          {tracks, notes: [levelAudio(tracks, mode.value)]};
        if (!current()) return;
        const peak = peakOf(edited.tracks);
        if (peak > .999) {
          scale(edited.tracks, .999 / peak);
          edited.notes.push('Adjusted the final gain to avoid clipping.');
        }
        const outputRate = edited.rate || RATE;
        const wav = asWav(edited.tracks, outputRate);
        resultURL = URL.createObjectURL(wav);
        preview = el('audio', {controls: true, loop: isHold, src: resultURL, 'aria-label': 'Edited recording'});
        preview.addEventListener('play', () => original.pause());
        const shape = el('canvas', {width: 960, height: 150, role: 'img',
          'aria-label': 'Output waveform over ' + seconds(edited.tracks[0].length / outputRate)});
        plot(shape, edited.tracks);
        const compare = button('Play original', () => {
          preview.pause();
          original.currentTime = edited.start || 0;
          original.play().catch(() => { if (current()) say(message, 'Use the original player above to listen.', true); });
        }, true);
        const stop = button('Stop original', () => original.pause(), true);
        result.hidden = false;
        result.replaceChildren(el('section', {class: 'panel'},
          el('h2', {text: 'Your edited recording'}),
          el('p', {text: edited.notes.join(' ')}), shape, preview,
          el('p', {class: 'hint', text: seconds(edited.tracks[0].length / outputRate) +
            ' · ' + (edited.tracks.length === 1 ? 'Mono' : 'Stereo') + ' · ' + outputRate / 1000 + ' kHz · 16-bit WAV'}),
          actions(button('Save WAV', () => download(id + '.wav', wav)), compare, stop,
            edited.report ? button(isSermon ? 'Save edit list' : 'Save measurements',
              () => download(id + '.txt', edited.report), true) : null),
          videoControls(wav, current),
          el('p', {class:'hint', text: 'Save the WAV before leaving. Project settings do not include audio.'})));
        say(message, 'Edit complete. Listen and compare before you save.');
        finish();
      } catch (error) {
        if (current()) {
          discard();
          say(message, error.name === 'EncodingError' ? 'This file could not be decoded. Try an audio WAV file.' : error.message, true);
        }
      } finally { if (current()) lock(false); }
    }

    original.addEventListener('play', () => { if (preview) preview.pause(); });
    file.addEventListener('change', () => select(file.files[0]));
    for (const option of options) {
      option.addEventListener('input', invalidate);
      option.addEventListener('change', invalidate);
    }
    for (const event of ['dragover', 'drop']) {
      area.addEventListener(event, e => {
        e.preventDefault();
        if (event !== 'drop' || busy) return;
        if (e.dataTransfer.files.length !== 1) say(message, 'Drop one recording at a time.', true);
        else select(e.dataTransfer.files[0]);
      });
    }
    // Protect an unsaved recording if a drop misses the source panel.
    const guard = event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); };
    document.addEventListener('dragover', guard);
    document.addEventListener('drop', guard);
    ui.onRestore(() => reset());
    cleanup(() => {
      reset();
      document.removeEventListener('dragover', guard);
      document.removeEventListener('drop', guard);
    });
  }

  const entries = [
    ['level-audio', 'Level My Audio', 'wave', 'Even out speech or adjust music volume. Compare the result and save a WAV.', 'volume sound balance quiet rms dynamic podcast'],
    ['show-on-autopilot', 'Show on Autopilot', 'mic', 'Shorten pauses and balance speech in one pass. Drop in the next episode to repeat.', 'podcast episode trim voice volume level automatic'],
    ['clip-cutter', 'Clip Cutter', 'scissors', 'Find the loudest part of a recording or choose a start and length. Save the clip.', 'sound audio cut extract segment highlights'],
    ['noise-cleaner', 'Noise Cleaner', 'wave', 'Reduce steady 50 or 60 Hz hum and high-frequency hiss. Compare your audio before saving.', 'audio cleanup hiss hum filter noise'],
    ['audiobook-ready', 'Audiobook Ready', 'book', 'Check narration against your level targets. Save the measurements and an adjusted WAV.', 'narrator chapter audiobook rms peak voice'],
    ['sermon-ready', 'Sermon Ready', 'mic', 'Balance a sermon excerpt, shorten long gaps and mark reflective pauses to keep.', 'church recording talk message speech sermon'],
    ['hold-line', 'Hold Line', 'clock', 'Turn a recording into a 10, 15, 30 or 90 second loop. Preview it before you save.', 'telephone waiting music business hold'],
    ['phone-greeting', 'Phone Greeting', 'phone', 'Trim the edges of a greeting and convert it to an 8 or 16 kHz mono WAV.', 'office voicemail menu ivr phone mono']
  ];
  for (const [id, name, icon, description, keywords] of entries) {
    Darby.add({id, name, icon, category: 'Audio', description, keywords, mount: ui => mount(ui, id)});
  }
})();
