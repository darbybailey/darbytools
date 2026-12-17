// Local voice playback. Recheck the selected voice for every new utterance.
(() => {
  'use strict';
  const note = (ui, text) => ui.el('p', { class: 'hint', text });
  const format = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  const pausedWhenHidden = (ui, onHide) => {
    const hide = () => { if (document.hidden) onHide(); };
    document.addEventListener('visibilitychange', hide);
    ui.cleanup(() => document.removeEventListener('visibilitychange', hide));
  };

  function narration(ui, defaultRate) {
    const { field, el, status, say } = ui;
    const choice = field('device-voice', 'On-device voice', { type: 'select', 'data-skip': 'true' });
    const speed = field('reading-rate', 'Speed', { type: 'select', value: defaultRate, options:
      ['0.75', '0.9', '1', '1.25', '1.5', '1.75', '2'].map(n => [n, n + '×']) });
    const info = status();
    const synth = window.speechSynthesis;
    let current = null;
    const identity = v => JSON.stringify([v.voiceURI, v.lang, v.name]);
    function voices() {
      try {
        return window.SpeechSynthesisUtterance && synth
          ? synth.getVoices().filter(v => v.localService === true) : [];
      } catch { return []; }
    }
    function stop() {
      if (!current) return;
      current = null;
      synth.cancel();
    }
    function refresh() {
      const all = voices();
      const selected = all.find(v => identity(v) === choice.value)
        || all.find(v => v.lang === navigator.language) || all[0];
      choice.replaceChildren();
      for (const v of all) choice.append(el('option', { value: identity(v), text: v.name + ' · ' + v.lang }));
      if (selected) choice.value = identity(selected);
      else choice.append(el('option', { value: '', text: 'No local voice available' }));
      choice.disabled = !selected;
      say(info, selected ? 'Only voices your browser identifies as local are listed.'
        : 'No local voice is available. You can still follow along on screen.');
    }
    function speak(text, done, error) {
      stop();
      const selected = voices().find(v => identity(v) === choice.value);
      if (!selected || selected.localService !== true) {
        refresh();
        error('Choose an available local device voice or continue on screen.');
        return;
      }
      try {
        const phrase = new SpeechSynthesisUtterance(text);
        phrase.voice = selected;
        phrase.lang = selected.lang;
        phrase.rate = Number(speed.value);
        phrase.onend = phrase.onerror = event => {
          if (phrase !== current || !ui.alive()) return;
          current = null;
          if (event.type === 'error') error('Playback stopped. Try another local voice or continue on screen.');
          else done();
        };
        current = phrase;
        synth.speak(phrase);
      } catch {
        current = null;
        error('Unable to play this voice. Read the text on screen or try another voice.');
      }
    }
    refresh();
    synth?.addEventListener?.('voiceschanged', refresh);
    ui.cleanup(() => { stop(); synth?.removeEventListener?.('voiceschanged', refresh); });
    const fields = el('div', { class: 'stack' }, el('div', { class: 'tiles' }, choice.group, speed.group), info);
    return { fields, stop, speak };
  }

  const stories = [
    ['The Night Baker', [
      'A little bakery stood at the very end of the pier. Every evening, when the last boat came home, the baker put a blue bowl on the windowsill.',
      'One by one, the stars dropped a pinch of light into it. When the bowl was full, the baker folded the light into her dough.',
      'By midnight, the warm rolls smelled of oranges. She tucked a roll into the pocket of each sleeping boat.',
      'One boat had no pockets. It was a tiny paper boat, with a stamp for a sail. The baker broke her own roll in half and climbed aboard.',
      'They ate in the quiet. A crumb fell into the sea. For the rest of the night, a silver fish carried it home.'
    ]],
    ['A Blanket for the Hill', [
      'The hill behind the house was still awake. The sheep had gone indoors, and the grass was cold.',
      '“I have a blanket,” said a spider. She pulled a thread from her basket. It reached all the way across a single blade of grass.',
      '“A good beginning,” said the hill.',
      'The wind tied a cloud to the other end of the thread. Slowly, very slowly, the cloud settled over the field.',
      'By morning the hill was fast asleep. The spider had hung a row of tiny glass beads along the hem of its blanket.'
    ]],
    ['The Last Stop', [
      'On its last trip of the night, the little green train carried just three things. A yellow mitten. A folded letter. A very tired bee.',
      'At the orchard the bee woke up, thanked the conductor, and slipped inside a pear blossom.',
      'At the next stop the letter went home to a blue door. Someone inside laughed with delight.',
      '“And where do you live?” the conductor asked the mitten.',
      'He reached into his coat for the timetable. There, at the bottom of his pocket, was the other mitten.',
      'The train rested in its shed. The conductor walked home through the snow with two warm hands.'
    ]]
  ];
  const bookExample = [
    '# A Catalogue of Small Sounds',
    'Before breakfast, I took a pencil and an empty notebook down to the harbor. I wanted to collect a sound small enough to fit in my pocket.',
    '## Chapter One. Low tide',
    'The first sound was a pebble rolling down the beach. I put a dot on the page, then a second dot a little further down.',
    '## Chapter Two. The crossing',
    'On the ferry I heard a spoon turn in a cup. I drew a circle around the two dots. By noon I had a face looking back at me.'
  ].join('\n\n');

  // Keep speech segments short enough for device engines. Preserve all non-space characters.
  function passages(text) {
    const parts = [], chapters = [];
    for (const raw of text.split(/\r\n?|\n/)) {
      let line = raw.trim();
      if (!line) continue;
      const heading = /^(?:#{1,6}\s+|(?:chapter|part|book)\s+\S)/i.test(line);
      if (heading || !parts.length) {
        if (chapters.length >= 500) throw Error('Split this manuscript into files with at most 500 headings.');
        if (heading) line = line.replace(/^#{1,6}\s+/, '');
        chapters.push({ at: parts.length, title: heading ? line.slice(0, 100) : 'Opening' });
      }
      while (line) {
        if (parts.length >= 12000) throw Error('Use up to 12,000 passages. Try one chapter at a time.');
        let end = Math.min(200, line.length);
        if (line.length > end) {
          const fragment = line.slice(0, end);
          const stop = Math.max(...['. ', '? ', '! ', '。', '！', '？'].map(s => fragment.lastIndexOf(s)));
          const space = fragment.lastIndexOf(' ');
          if (stop > 50) end = stop + 1;
          else if (space > 0) end = space;
          else if (/[\uD800-\uDBFF]/.test(line[end - 1])) end--;
        }
        parts.push({ text: line.slice(0, end), chapter: chapters.length - 1 });
        line = line.slice(end).trimStart();
      }
    }
    if (!parts.length) throw Error('Add text to read.');
    return { parts, chapters };
  }

  function reader(ui, bedtime) {
    const { el, field, panel, button, actions, say, status } = ui;
    const voice = narration(ui, bedtime ? '0.9' : '1');
    const limit = bedtime ? 40000 : 250000;
    const text = field('manuscript', bedtime ? 'Story text' : 'Manuscript', {
      type: 'textarea', rows: 7, maxlength: limit,
      hint: bedtime ? 'Paste your own story or try one of the originals. Choosing a story replaces this text.'
        : 'Paste text or open a UTF-8 TXT or Markdown file. Headings with # and lines starting with Chapter, Book or Part mark sections.'
    });
    const file = field('manuscript-file', 'Open a text file', { type: 'file', accept: '.txt,.md,.markdown' });
    const chapter = field('chapter', 'Section', { type: 'select', 'data-skip': 'true' });
    const mark = field('bookmark', 'Current passage', { maxlength: 5, value: '0' });
    mark.group.hidden = true;
    const sleep = field('sleep', 'Sleep timer', { type: 'select', value: '10',
      options: [['0', 'Until the end'], ['5', '5 minutes'], ['10', '10 minutes'], ['15', '15 minutes'], ['30', '30 minutes']] });
    const prompt = status(), report = status(), step = status();
    const counter = el('p', { class: 'hint' });
    const display = el('p', { class: 'reader', tabindex: -1 });
    const progress = el('progress', { 'aria-label': 'Reading progress' });
    let parts = [], position = 0, active = false, revision = 0;
    let timer = null, deadline = null;
    function show() {
      const here = parts[position];
      mark.value = String(position);
      chapter.value = String(here.chapter);
      display.textContent = here.text;
      progress.max = parts.length;
      progress.value = position + 1;
      prev.disabled = position === 0;
      next.disabled = position + 1 === parts.length;
      say(step, 'Passage ' + (position + 1) + ' of ' + parts.length);
    }
    function halt(message = '', error = false) {
      active = false;
      clearInterval(timer); timer = null; deadline = null;
      counter.textContent = '';
      voice.stop();
      play.disabled = false;
      pause.disabled = true;
      say(report, message, error);
    }
    function timeLeft() {
      if (!deadline) return true;
      const seconds = Math.ceil((deadline - Date.now()) / 1000);
      if (seconds <= 0) {
        halt('Sleep timer finished. Your position is marked.');
        return false;
      }
      counter.textContent = 'Sleep timer · ' + format(seconds) + ' left';
      return true;
    }
    function speak() {
      if (!active || !timeLeft()) return;
      voice.speak(parts[position].text, () => {
        if (!active || !timeLeft()) return;
        if (position === parts.length - 1) { halt('Reading complete.'); return; }
        position++;
        show();
        speak();
      }, message => halt(message, true));
    }
    function start() {
      if (active || !parts.length) return;
      active = true;
      play.disabled = true;
      pause.disabled = false;
      if (bedtime && Number(sleep.value)) {
        deadline = Date.now() + Number(sleep.value) * 60000;
        timer = setInterval(timeLeft, 500);
      }
      say(report, 'Reading aloud on this device.');
      speak();
    }
    function go(index) {
      halt();
      position = Math.max(0, Math.min(parts.length - 1, index));
      show();
    }
    const prev = button('Previous passage', () => go(position - 1), true);
    const next = button('Next passage', () => go(position + 1), true);
    const play = button('Read from here', start);
    const pause = button('Pause', () => halt('Paused. Read from here repeats this passage.'), true);
    const rewind = button('Back to start', () => go(0), true);
    function reset() {
      revision++;
      halt();
      parts = [];
      box.hidden = true;
      display.textContent = '';
      chapter.replaceChildren();
      say(prompt, '');
    }
    function prepare(restoring = false) {
      reset();
      try {
        const index = restoring ? Number(mark.value) : 0;
        const parsed = passages(text.value);
        if (!Number.isInteger(index) || index < 0 || index >= parsed.parts.length) throw Error('Invalid project bookmark.');
        parts = parsed.parts;
        parsed.chapters.forEach((ch, i) => chapter.append(el('option', { value: i, text: (i + 1) + ' · ' + ch.title })));
        chapter.group.hidden = parsed.chapters.length < 2;
        position = index;
        box.hidden = false;
        show();
        if (!restoring) {
          display.focus({ preventScroll: true });
          box.scrollIntoView({ block: 'start' });
        }
      } catch (error) {
        if (restoring) throw error;
        say(prompt, error.message, true);
      }
    }
    const sample = ui.example({ manuscript: bedtime ? stories[0][1].join('\n\n') : bookExample });
    const sources = bedtime ? stories.slice(1).map(([title, paragraphs]) =>
      button(title, () => { reset(); text.value = paragraphs.join('\n\n'); mark.value = '0'; }, true)) : [];
    panel(bedtime ? 'Choose a story' : 'Your book', bedtime ? note(ui, 'Try example loads The Night Baker.') : null,
      actions(sample, ...sources), bedtime ? null : file.group, text.group, mark.group,
      actions(button(bedtime ? 'Prepare story' : 'Prepare book', () => prepare())), prompt,
      note(ui, 'Project files include the full text and current passage. Device narration plays here only. No audio file is generated.'));
    const box = panel(bedtime ? 'Story time' : 'Manuscript reader', chapter.group, step, progress, display,
      actions(prev, next, rewind), voice.fields, bedtime ? sleep.group : null,
      actions(play, pause), report, counter,
      note(ui, 'Pause or change sections to stop narration. Leaving this tab pauses playback.' +
        (bedtime ? ' Each new reading starts a fresh timer. The story plays once.' : ' Save your project to keep your place.')));
    box.hidden = true;
    text.addEventListener('input', event => {
      reset();
      // Project restoration dispatches synthetic input after setting all field values.
      if (event.isTrusted) mark.value = '0';
    });
    sample.addEventListener('click', () => { mark.value = '0'; });
    chapter.addEventListener('change', () => {
      const index = parts.findIndex(p => p.chapter === Number(chapter.value));
      if (index >= 0) go(index);
    });
    for (const node of [sleep, voice.fields]) node.addEventListener('change', () => {
      if (active) halt('Settings changed. Read from here to resume.');
    });
    file.addEventListener('change', async () => {
      const selected = file.files[0];
      file.value = '';
      if (!selected) return;
      const ticket = ++revision;
      halt();
      try {
        if (selected.size > 1048576 || !/\.(?:txt|md|markdown)$/i.test(selected.name)) throw Error('Open a TXT or MD file up to 1 MiB.');
        const bytes = await selected.arrayBuffer();
        if (!ui.alive() || revision !== ticket) return;
        const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n');
        if (raw.length > limit || raw.includes('\u0000')) throw Error('Use a plain-text file up to 250,000 characters.');
        passages(raw);
        text.value = raw;
        prepare();
      } catch (error) {
        if (ticket === revision && ui.alive()) say(prompt, error instanceof TypeError ? 'Choose a UTF-8 text file.' : error.message, true);
      }
    });
    ui.onRestore(() => {
      if (text.value.trim()) prepare(true);
      else reset();
    });
    pausedWhenHidden(ui, () => { if (active) halt('Paused because the tab was hidden.'); });
    ui.cleanup(() => { revision++; halt(); });
  }

  Darby.add({
    id: 'book-to-audiobook', name: 'Book to Audiobook', category: 'Audio', icon: 'book',
    description: 'Listen to a manuscript on this device. Jump by chapter and save your place in a project.',
    keywords: 'book audiobook author narration read aloud local voice text manuscript markdown chapter bookmark',
    mount: ui => reader(ui, false)
  });
  Darby.add({
    id: 'bedtime-story', name: 'Bedtime Story', category: 'Home', icon: 'moon',
    description: 'Read your own story or one of three originals with an optional device voice and sleep timer.',
    keywords: 'story time night sleep reading storybook family voice children read aloud',
    mount: ui => reader(ui, true)
  });

  Darby.add({
    id: 'move', name: 'Move', category: 'Home', icon: 'clock',
    description: 'Take a 5, 10 or 15 minute break with your own movement cues and optional spoken prompts.',
    keywords: 'time movement rest pause timer break audio gentle minutes reminder',
    mount(ui) {
      const { el, field, panel, status, button, actions, say } = ui;
      const voice = narration(ui, '1');
      const length = field('break-length', 'Minutes', { type: 'select', options: ['5', '10', '15'] });
      const spoken = field('spoken', 'Read each new cue aloud on this device', { type: 'checkbox' });
      const sample = [
        'Find a comfortable spot and settle in.',
        'If you like, open and close your hands slowly.',
        'Let your shoulders relax. Take your time.',
        'Move at your own pace or take a quiet pause.',
        'Choose a comfortable position for your next task.'
      ].join('\n');
      const cues = field('cues', 'Movement cues', { type: 'textarea', maxlength: 3000, rows: 6, value: sample,
        hint: 'One cue per line. Give each cue equal time. Replace any cue with your own or simply rest.' });
      const step = status(), current = el('p', { class: 'reader' }), msg = status(), warning = status();
      const meter = el('progress', { 'aria-label': 'Break elapsed' }), clock = el('p', { class: 'metric' });
      let timer = null, startTime = null, plan = [], elapsed = 0, duration = 0, lastIndex = -1;
      function pause() {
        if (startTime !== null) elapsed = Math.min(duration, elapsed + performance.now() - startTime);
        startTime = null;
        clearInterval(timer); timer = null;
        voice.stop();
        pauseBtn.disabled = true;
        startBtn.disabled = false;
      }
      function reset() {
        pause();
        plan = []; elapsed = 0; lastIndex = -1;
        clock.textContent = length.value + ':00';
        current.textContent = 'Ready when you are.';
        meter.value = 0;
        say(step, ''); say(msg, ''); say(warning, '');
        startBtn.textContent = 'Start break';
      }
      function announce() {
        if (spoken.checked && startTime !== null && plan[lastIndex]) {
          voice.speak(plan[lastIndex], () => {}, message => say(warning, message + ' The timer will continue.', true));
        }
      }
      function draw() {
        const delta = startTime === null ? elapsed : elapsed + performance.now() - startTime;
        meter.value = Math.min(delta, duration);
        if (delta >= duration) {
          reset();
          meter.value = meter.max;
          clock.textContent = '0:00';
          current.textContent = 'Break complete.';
          say(msg, 'Your timer has finished.');
          return;
        }
        const index = Math.floor(delta * plan.length / duration);
        const remaining = Math.ceil((duration - delta) / 1000);
        const cueLeft = Math.ceil((duration * (index + 1) / plan.length - delta) / 1000);
        clock.textContent = format(remaining) + ' left · ' + format(cueLeft) + ' on this cue';
        if (index !== lastIndex) {
          lastIndex = index;
          say(step, 'Cue ' + (index + 1) + ' of ' + plan.length);
          current.textContent = plan[index];
          announce();
        }
      }
      function start() {
        const rows = cues.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        if (!rows.length || rows.length > 15 || rows.some(s => s.length > 180)) {
          say(msg, 'Enter one to 15 cues of up to 180 characters each.', true);
          return;
        }
        plan = rows;
        duration = Number(length.value) * 60000;
        meter.max = duration;
        lastIndex = -1;
        startTime = performance.now();
        startBtn.disabled = true; pauseBtn.disabled = false;
        say(msg, ''); say(warning, '');
        timer = setInterval(draw, 250);
        draw();
      }
      function hold() {
        if (startTime === null) return;
        pause(); draw();
        if (plan.length) { startBtn.textContent = 'Resume'; say(msg, 'Paused.'); }
      }
      const startBtn = button('Start break', start);
      const pauseBtn = button('Pause', hold, true);
      panel('Plan a break', ui.example({ 'break-length': '5', cues: sample }), length.group, cues.group, spoken.group, voice.fields);
      panel('Your timer', step, current, clock, meter, actions(startBtn, pauseBtn, button('Reset', reset, true)), msg, warning,
        note(ui, 'Leaving the tab pauses the timer. Editing your cues or duration resets it. Projects keep the settings and start the timer fresh.'));
      for (const control of [length, cues]) control.addEventListener('input', reset);
      for (const control of [spoken, voice.fields]) control.addEventListener('change', () => {
        voice.stop(); say(warning, ''); announce();
      });
      pausedWhenHidden(ui, hold);
      ui.cleanup(pause);
      ui.onRestore(reset);
      reset();
    }
  });
})();
