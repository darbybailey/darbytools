// Local household tools. Save a project to resume on another day.
(() => {
  'use strict';

  const pad = n => String(n).padStart(2, '0');
  const lines = s => s.split(/\r?\n/).map(t => t.trim()).filter(Boolean);
  const tiles = (ui, ...fields) => ui.el('div', { class: 'tiles' }, fields.map(f => f.group));
  const hint = (ui, text) => ui.el('p', { class: 'hint', text });
  const text = (v, max) => typeof v === 'string' && v.length <= max;
  const integer = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  function today() {
    const d = new Date();
    return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
  }
  // Treat an entered day as a calendar label, independent of time zones and DST.
  const dayMs = 86400000;
  const stamp = s => Date.parse(s + 'T00:00:00Z');
  const shift = (s, days) => new Date(stamp(s) + days * dayMs).toISOString().slice(0, 10);
  const validDay = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
    s >= '0001-01-01' && s <= '9999-12-31' && Number.isFinite(stamp(s)) && shift(s, 0) === s;
  const dayField = (ui, id, label, value = today()) => ui.field(id, label,
    { type: 'date', min: '0001-01-01', max: '9999-12-31', value, required: true });
  function discard(ui) {
    ui.result.replaceChildren();
    ui.result.hidden = true;
  }

  // Limit all terms so each product fits within Number.MAX_SAFE_INTEGER.
  const fractions = { '¼':'1/4', '½':'1/2', '¾':'3/4', '⅓':'1/3', '⅔':'2/3', '⅛':'1/8',
    '⅜':'3/8', '⅝':'5/8', '⅞':'7/8', '⅕':'1/5', '⅖':'2/5', '⅗':'3/5', '⅘':'4/5', '⅙':'1/6', '⅚':'5/6' };
  function scaleIngredient(line, from, to, index) {
    const source = line.replace(/^(\d*)\s*([¼½¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚])/, (_, n, glyph) => (n ? n + ' ' : '') + fractions[glyph]);
    if (!/^[+−-]?(?:\d|\.\d)/.test(source)) return line;
    const mixed = /^(?:(\d{1,6})[ -])?(\d{1,6})\/(\d{1,6})\s+(.+)$/.exec(source);
    const decimal = /^(\d{1,6}(?:\.\d{1,6})?|\.\d{1,6})\s+(.+)$/.exec(source);
    let top, bottom, ingredient;
    if (mixed) {
      bottom = Number(mixed[3]);
      top = Number(mixed[1] || 0) * bottom + Number(mixed[2]);
      ingredient = mixed[4];
    } else if (decimal) {
      const [n, f = ''] = decimal[1].split('.');
      bottom = 10 ** f.length;
      top = Number(n + f);
      ingredient = decimal[2];
    }
    if (!top || !bottom || /^(?:[\d/–—-]|to\s+\d|x\s*\d)/i.test(ingredient)) {
      throw Error('Check ingredient ' + (index + 1) + '. Use one positive amount followed by a space and a name, such as 1 1/2 cups oats.');
    }
    top *= to;
    bottom *= from;
    let a = top, b = bottom;
    while (b) [a, b] = [b, a % b];
    const whole = Math.floor(top / bottom), rest = top % bottom;
    const part = rest ? (rest / a) + '/' + (bottom / a) : '';
    const quantity = [whole || '', part].filter(Boolean).join(' ');
    return quantity + ' ' + ingredient;
  }

  Darby.add({
    id: 'recipe-card-reader', name: 'Recipe Card Reader', category: 'Home', icon: 'food',
    description: 'Scale a typed recipe and follow one step at a time, with optional on-device speech.',
    keywords: 'cooking bake kitchen ingredients fractions portions servings food meals',
    mount(ui) {
      const { field, el, panel, button, actions, status, say, output } = ui;
      const name = field('dish', 'Recipe name', { maxlength: 120, placeholder: 'Family recipe' });
      const servings = { type: 'number', min: 1, max: 500, step: 1, required: true };
      const from = field('serves', 'Original servings', { ...servings, value: 4 });
      const to = field('portions', 'Servings needed', { ...servings, value: 6 });
      const ingredients = field('ingredients', 'Ingredients', { type: 'textarea', rows: 6, maxlength: 12000, required: true,
        hint: 'Enter one per line. Start with a number and a space. Use 1.5, 1 1/2 or 1½. Lines without amounts stay unchanged.' });
      const steps = field('directions', 'Directions', { type: 'textarea', rows: 5, maxlength: 16000,
        hint: 'One step per line. Check quantities in these directions yourself. Times, temperatures and instructions stay as typed.' });
      const msg = status(), speechMsg = status(), current = el('p', { 'aria-live': 'polite' });
      let instructions = [], step = 0, utterance = null;
      const synth = window.speechSynthesis;
      function localVoice() {
        if (!synth || !window.SpeechSynthesisUtterance) return null;
        const available = synth.getVoices().filter(v => v.localService === true);
        return available.find(v => v.lang === navigator.language) ||
          available.find(v => v.lang.split('-')[0] === navigator.language.split('-')[0]) || available[0];
      }
      function stop() {
        if (utterance) {
          utterance = null;
          synth.cancel();
        }
        silence.disabled = true;
      }
      function speak() {
        stop();
        const voice = localVoice();
        if (!voice) { voices(); return; }
        try {
          const phrase = new SpeechSynthesisUtterance(instructions[step]);
          phrase.voice = voice;
          phrase.lang = voice.lang;
          phrase.onend = phrase.onerror = event => {
            if (utterance !== phrase) return;
            utterance = null;
            silence.disabled = true;
            if (event.type === 'error') say(speechMsg, 'Speech could not start on this device. You can still follow the steps on screen.', true);
          };
          utterance = phrase;
          silence.disabled = false;
          synth.speak(phrase);
        } catch {
          stop();
          say(speechMsg, 'This device could not read the step aloud.', true);
        }
      }
      const read = button('Read step aloud', speak);
      const silence = button('Stop reading', stop, true);
      const previous = button('Previous step', () => showStep(step - 1), true);
      const next = button('Next step', () => showStep(step + 1));
      const guide = panel('Cooking steps', current, actions(previous, next), speechMsg, actions(read, silence));
      guide.hidden = true;
      function voices() {
        const voice = localVoice();
        read.disabled = !voice;
        say(speechMsg, voice ? 'Local voice · ' + voice.name : 'No on-device voice is available. Follow the steps on screen.');
      }
      function showStep(index) {
        stop();
        step = index;
        previous.disabled = !step;
        next.disabled = step === instructions.length - 1;
        current.textContent = (step + 1) + ' of ' + instructions.length + ' · ' + instructions[step];
      }
      function reset() { stop(); guide.hidden = true; discard(ui); say(msg, ''); }
      function scale() {
        reset();
        if (![from, to, ingredients].every(f => f.reportValidity())) return;
        try {
          const amounts = lines(ingredients.value);
          if (!amounts.length) throw Error('Enter at least one ingredient.');
          const recipe = amounts.map((line, i) => scaleIngredient(line, Number(from.value), Number(to.value), i));
          instructions = lines(steps.value);
          output('Scaled recipe', [
            name.value.trim() || 'Recipe', 'Serves ' + to.value, '', ...recipe,
            ...(instructions.length ? ['', 'Directions', ...instructions.map((s, i) => (i + 1) + '. ' + s)] : [])
          ].join('\n'), 'recipe.txt');
          if (instructions.length) {
            guide.hidden = false;
            showStep(0);
            voices();
            guide.scrollIntoView({ block: 'start' });
          }
        } catch (error) { say(msg, error.message, true); }
      }
      const recipe = panel('Your recipe', ui.example({
        dish: 'Apple oat bowl', serves: 4, portions: 6, ingredients: '2 cups oats\n1½ cups milk\n1/3 cup raisins\n0.5 tsp cinnamon\nApple slices to taste',
        directions: 'Stir the oats, milk, raisins and cinnamon together.\nDivide into bowls.\nTop each bowl with apple slices.'
      }), name.group, tiles(ui, from, to), ingredients.group, steps.group, actions(button('Scale recipe', scale)), msg);
      recipe.after(guide);
      recipe.addEventListener('input', reset);
      ui.onRestore(() => { stop(); guide.hidden = true; });
      synth?.addEventListener?.('voiceschanged', voices);
      ui.cleanup(() => { stop(); synth?.removeEventListener?.('voiceschanged', voices); });
    }
  });

  // Structured logs travel in the project file, never in browser storage.
  function journal(ui, id, validate, render, message) {
    const data = ui.field(id, 'Project entries', { type: 'textarea', maxlength: 60000, value: '[]' });
    data.group.hidden = true;
    ui.root.append(data.group);
    let rows = [];
    function set(updated) {
      const raw = JSON.stringify(updated);
      if (updated.length > 365 || raw.length > 60000) {
        ui.say(message, 'The log is full. Save this project and start a fresh one.', true);
        return false;
      }
      rows = updated;
      data.value = raw;
      discard(ui);
      render(rows);
      return true;
    }
    ui.onRestore(() => {
      try {
        const next = JSON.parse(data.value || '[]');
        if (!Array.isArray(next) || next.length > 365 || !validate(next)) throw Error();
        rows = next;
        render(rows);
      } catch {
        throw Error('These log entries could not be restored. Check the original project file.');
      }
    });
    return { entries: () => rows, set };
  }
  const plainEntry = (row, length) => Array.isArray(row) && row.length === length;
  const byDate = (a, b) => a[0].localeCompare(b[0]);

  Darby.add({
    id: 'garden-notes', name: 'Garden Notes', category: 'Home', icon: 'plant',
    description: 'Log what you planted, record observations and see when to check each plant again.',
    keywords: 'seed plot outdoor plants gardening garden journal follow up date',
    mount(ui) {
      const { el, field, panel, actions, button, status, say, output } = ui;
      const plant = field('plant', 'Plant or bed', { maxlength: 100, required: true, placeholder: 'Basil by the kitchen door' });
      const day = dayField(ui, 'observed', 'Observation date');
      const check = field('revisit', 'Check again in days', { type: 'number', min: 1, max: 3650, step: 1, hint: 'Leave blank for no follow-up.' });
      const note = field('observation', 'What did you notice?', { type: 'textarea', maxlength: 500, rows: 3, required: true });
      const msg = status(), list = el('div', { class: 'stack' }), summary = status();
      function verified(rows) {
        return rows.every(r => plainEntry(r, 5) && validDay(r[0]) && text(r[1], 100) && r[1].trim() &&
          text(r[2], 500) && r[2].trim() && (!r[3] ? r[3] === '' : validDay(r[3]) && r[3] > r[0]) && typeof r[4] === 'boolean');
      }
      function printEntry(r) {
        return [r[0] + ' · ' + r[1], r[2], r[3] && (r[4] ? 'Checked · ' : 'Check again · ') + r[3]].filter(Boolean).join('\n');
      }
      function render(rows) {
        const pending = rows.filter(r => r[3] && !r[4]).sort((a, b) => a[3].localeCompare(b[3]));
        const due = pending.filter(r => r[3] <= today()).length;
        say(summary, rows.length ? rows.length + ' logged · ' + due + ' due for a check' +
          (pending.length ? ' · Next check ' + pending[0][3] + ' · ' + pending[0][1] : '') : 'Add an observation to begin your garden log.');
        list.replaceChildren();
        for (const r of [...rows].sort((a, b) => byDate(b, a))) {
          const follow = button('New observation', () => {
            plant.value = r[1]; day.value = today(); check.value = ''; note.value = '';
            say(msg, 'Add a new note for ' + r[1] + '.'); note.focus();
          }, true);
          const done = r[3] && button(r[4] ? 'Reopen check' : 'Mark checked', () => {
            log.set(rows.map(x => x === r ? [...x.slice(0, 4), !x[4]] : x));
          }, true);
          const remove = button('Remove', () => {
            if (window.confirm('Remove this observation from the garden log?')) log.set(rows.filter(x => x !== r));
          }, true);
          const dueLabel = r[4] ? 'Checked' : r[3] <= today() ? 'Check due' : 'Check again';
          list.append(el('article', { class: 'stack' }, el('h3', {}, r[1] + ' · ' + r[0]), el('p', {}, r[2]),
            r[3] ? el('strong', {}, dueLabel + ' · ' + r[3]) : null, actions(follow, done || null, remove)));
        }
        exportButton.disabled = !rows.length;
      }
      const log = journal(ui, 'garden-log', verified, render, msg);
      function add() {
        if (![plant, day, check, note].every(f => f.reportValidity())) return;
        if (!plant.value.trim() || !note.value.trim()) return say(msg, 'Enter a plant or bed and your observation.', true);
        if (!validDay(day.value)) return say(msg, 'Check the observation date.', true);
        const revisit = check.value ? shift(day.value, Number(check.value)) : '';
        if (revisit && !validDay(revisit)) return say(msg, 'Use a shorter follow-up interval.', true);
        const entry = [day.value, plant.value.trim(), note.value.trim(), revisit, false];
        if (log.set([...log.entries(), entry])) {
          note.value = '';
          say(msg, 'Observation added.' + (revisit ? ' Check again on ' + revisit + '.' : ''));
        }
      }
      const exportButton = button('Make garden report', () => {
        output('Garden report', [...log.entries()].sort(byDate).map(printEntry).join('\n\n'), 'garden-notes.txt');
      });
      panel('Add an observation', ui.example({ plant: 'Window basil', observed: today(), revisit: 7, observation: 'Planted six seeds in the blue pot.' }),
        plant.group, tiles(ui, day, check), note.group, actions(button('Add observation', add)), msg);
      panel('Garden log', hint(ui, 'Follow-ups use your chosen intervals. No automatic alerts. Save your project to return to this log.'), summary, actions(exportButton), list);
      render([]);
    }
  });

  Darby.add({
    id: 'outside-minutes', name: 'Outside Minutes', category: 'Home', icon: 'globe',
    description: 'Log time outdoors and see your seven daily totals for any week, without tracking location.',
    keywords: 'outside walk yard outdoors nature time outside garden week',
    mount(ui) {
      const { el, field, panel, button, status, actions, say } = ui;
      const day = dayField(ui, 'outing-day', 'Day outside');
      const minutes = field('outing-minutes', 'Minutes outdoors', { type: 'number', step: 1, min: 1, max: 1440, required: true });
      const note = field('outing-note', 'Optional note', { maxlength: 160, placeholder: 'Walked after lunch' });
      const week = dayField(ui, 'week-day', 'Show the week containing');
      const msg = status(), total = el('p', { class: 'metric', 'aria-live': 'polite' });
      const days = el('div', { class: 'stack' }), selected = el('div', { class: 'stack' });
      const monday = s => shift(s, -((new Date(stamp(s)).getUTCDay() + 6) % 7));
      let report = '';
      const exportButton = button('Make weekly summary', () => ui.output('Your week outdoors', report, 'outside-minutes.txt'));
      function verified(rows) {
        const daily = new Map();
        for (const r of rows) {
          if (!plainEntry(r, 3) || !validDay(r[0]) || !integer(r[1], 1, 1440) || !text(r[2], 160)) return false;
          daily.set(r[0], (daily.get(r[0]) || 0) + r[1]);
          if (daily.get(r[0]) > 1440) return false;
        }
        return true;
      }
      function render(rows) {
        days.replaceChildren();
        selected.replaceChildren();
        exportButton.disabled = true;
        const start = validDay(week.value) && monday(week.value);
        if (!start || !validDay(start) || !validDay(shift(start, 6))) {
          total.textContent = 'Select a date with a complete week.';
          return;
        }
        const weekDates = Array.from({ length: 7 }, (_, i) => shift(start, i));
        const visible = rows.filter(r => weekDates.includes(r[0])).sort(byDate);
        const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        const totals = weekDates.map(d => visible.reduce((n, r) => n + (r[0] === d ? r[1] : 0), 0));
        const sum = totals.reduce((a, b) => a + b, 0);
        total.textContent = sum + ' min · ' + start + ' to ' + weekDates[6];
        const daily = totals.map((n, i) => labels[i] + ' ' + weekDates[i] + ' · ' + n + ' min');
        const max = Math.max(...totals, 1);
        daily.forEach((line, i) => days.append(el('div', { class: 'stack' }, el('span', {}, line),
          el('progress', { value: totals[i], max, 'aria-label': line, 'aria-valuetext': totals[i] + ' minutes' }))));
        const item = r => r[0] + ' · ' + r[1] + ' min' + (r[2] ? ' · ' + r[2] : '');
        report = [total.textContent, '', ...daily, '', 'Time outside', ...visible.map(item)].join('\n');
        exportButton.disabled = !visible.length;
        if (!visible.length) selected.append(hint(ui, 'No outings logged for this week.'));
        visible.forEach(r => selected.append(actions(el('span', {}, item(r)), button('Remove', () => {
          if (window.confirm('Remove this outing?')) log.set(rows.filter(x => x !== r));
        }, true))));
      }
      const log = journal(ui, 'outings', verified, render, msg);
      function add() {
        if (!day.reportValidity() || !minutes.reportValidity()) return;
        if (!validDay(day.value) || day.value > today()) return say(msg, 'Choose today or an earlier day.', true);
        const updated = [...log.entries(), [day.value, Number(minutes.value), note.value.trim()]];
        if (!verified(updated)) return say(msg, 'One day cannot contain more than 1,440 minutes.', true);
        const old = week.value;
        week.value = day.value;
        if (log.set(updated)) {
          say(msg, 'Logged ' + minutes.value + ' minutes on ' + day.value + '.');
          minutes.value = ''; note.value = '';
        } else week.value = old;
      }
      function move(days) {
        const d = shift(validDay(week.value) ? week.value : today(), days);
        if (validDay(d)) {
          week.value = d;
          discard(ui);
          render(log.entries());
        }
      }
      week.addEventListener('input', () => { discard(ui); render(log.entries()); });
      panel('Add time outside', ui.example({ 'outing-day': today(), 'outing-minutes': 25, 'outing-note': 'A walk after lunch' }),
        tiles(ui, day, minutes), note.group, actions(button('Log minutes', add)), msg);
      panel('Monday to Sunday', week.group, actions(button('Previous week', () => move(-7), true),
        button('This week', () => { week.value = today(); move(0); }, true), button('Next week', () => move(7), true)),
        total, days, hint(ui, 'Bar lengths are relative to your longest day this week.'), actions(exportButton));
      panel('This week’s entries', selected, hint(ui, 'Save a project to keep every week in this log. No location access or reminders.'));
      render([]);
    }
  });

  Darby.add({
    id: 'bedtime-list', name: 'Bedtime List', category: 'Home', icon: 'moon',
    description: 'Set down tomorrow’s tasks, choose what comes first and check things off in the morning.',
    keywords: 'sleep to do task list journal priorities reminders morning checklist',
    mount(ui) {
      const { el, button, actions, panel, field, status, say } = ui;
      const day = dayField(ui, 'list-day', 'List for', shift(today(), 1));
      const task = field('tasks', 'What’s on your mind?', { type: 'textarea', rows: 4, maxlength: 6000,
        hint: 'One task per line. Move the most important one to the top once you add it.' });
      const msg = status(), list = el('div', { class: 'stack' }), done = status();
      const exportButton = button('Make printable list', () => {
        ui.output('Your list', [day.value || 'Tomorrow', '', ...log.entries().map(r => (r[1] ? '[x] ' : '[ ] ') + r[0])].join('\n'), 'bedtime-list.txt');
      });
      const verified = rows => rows.length <= 100 && rows.every(r => plainEntry(r, 2) &&
        text(r[0], 300) && r[0].trim() && typeof r[1] === 'boolean');
      function render(rows) {
        const waiting = rows.filter(r => !r[1]);
        say(done, rows.length ? waiting.length + ' remaining · ' + (rows.length - waiting.length) + ' complete' : 'No tasks yet.');
        list.replaceChildren();
        exportButton.disabled = !rows.length;
        const sorted = [...waiting, ...rows.filter(r => r[1])];
        sorted.forEach((r, i) => {
          const check = el('input', { type: 'checkbox', checked: r[1] });
          check.addEventListener('change', () => {
            const changed = [r[0], check.checked];
            log.set(rows.map(x => x === r ? changed : x));
            const position = [...log.entries().filter(x => !x[1]), ...log.entries().filter(x => x[1])].indexOf(changed);
            list.querySelectorAll('input')[position]?.focus();
          });
          const first = !r[1] && i ? button('Move to top', () => {
            log.set([r, ...rows.filter(x => x !== r)]);
            list.querySelector('input')?.focus();
          }, true) : null;
          const remove = button('Remove', () => log.set(rows.filter(x => x !== r)), true);
          const label = el('label', {}, check, ' ', r[1] ? el('s', {}, r[0]) : r[0]);
          list.append(actions(i === 0 && waiting.length ? el('strong', {}, 'First') : null, label, first, remove));
        });
      }
      const log = journal(ui, 'bedtime-log', verified, render, msg);
      function add() {
        if (!day.reportValidity()) return;
        const entries = lines(task.value).map(s => [s, false]);
        if (!entries.length) return say(msg, 'Write a task first.', true);
        const updated = [...log.entries(), ...entries];
        if (!verified(updated)) return say(msg, 'Use at most 100 tasks of up to 300 characters each.', true);
        if (log.set(updated)) { say(msg, 'Added. Save the project before closing this tab.'); task.value = ''; }
      }
      const clear = button('Clear list', () => {
        if (!window.confirm('Clear the tasks and the draft in this tab? Saved files will remain.')) return;
        task.value = ''; log.set([]); say(msg, 'List cleared.');
      }, true);
      day.addEventListener('input', () => discard(ui));
      panel('Before you turn in', ui.example({ tasks: 'Pack lunch\nTake books to the library\nWater the window box' }),
        day.group, task.group, actions(button('Add tasks', add)), msg);
      panel('Your checklist', hint(ui, 'Use Save project below tonight and Open project in the morning to resume your checklist.'), done,
        list, actions(exportButton, clear));
      render([]);
    }
  });

  Darby.add({
    id: 'routine-builder', name: 'Routine Builder', category: 'Home', icon: 'clock',
    description: 'Turn your own steps into a timed sequence. Follow the countdown or print a plan.',
    keywords: 'schedule minute second routine timer household focus routine blocks',
    mount(ui) {
      const { el, panel, field, actions, button, status, say } = ui;
      const name = field('routine-name', 'Name your routine', { maxlength: 100, placeholder: 'Morning reset' });
      const steps = field('sequence', 'Steps and durations', { type: 'textarea', rows: 6, required: true, maxlength: 6000,
        hint: 'One per line. Start with whole minutes or minutes and seconds, then a space and the task. For example, 2:30 Open the mail.' });
      const msg = status(), clock = el('p', { class: 'metric' }), current = status();
      const meter = el('progress', { 'aria-label': 'Time through the routine' });
      let plan = [], duration = 0, elapsed = 0, started = null, timer = null;
      const format = seconds => Math.floor(seconds / 60) + ':' + pad(seconds % 60);
      function pause() {
        if (started !== null) elapsed = Math.min(duration, elapsed + (performance.now() - started) / 1000);
        started = null;
        clearInterval(timer); timer = null;
      }
      function draw() {
        const time = started === null ? elapsed : elapsed + (performance.now() - started) / 1000;
        meter.value = Math.min(duration, time);
        const i = plan.findIndex(s => s.end > time);
        if (i === -1) {
          pause();
          elapsed = duration;
          say(current, 'Routine complete.');
          clock.textContent = '0:00';
          toggle.textContent = 'Start again';
          skip.disabled = true;
          return;
        }
        const label = 'Step ' + (i + 1) + ' of ' + plan.length + ' · ' + plan[i].name;
        if (current.textContent !== label) say(current, label);
        clock.textContent = format(Math.ceil(plan[i].end - time)) + ' left in this step';
        skip.disabled = false;
        toggle.textContent = started !== null ? 'Pause' : elapsed ? 'Resume' : 'Start';
      }
      function play() {
        if (elapsed >= duration) elapsed = 0;
        started = performance.now();
        timer = setInterval(draw, 200);
        draw();
      }
      const toggle = button('Start', () => {
        if (started === null) play();
        else { pause(); draw(); }
      });
      const skip = button('Skip step', () => {
        const wasPlaying = started !== null;
        pause();
        elapsed = plan.find(s => s.end > elapsed)?.end || duration;
        if (wasPlaying && elapsed < duration) play();
        else draw();
      }, true);
      const reset = button('Reset timer', () => { pause(); elapsed = 0; draw(); }, true);
      const timerPanel = panel('Run your routine', current, clock, meter, actions(toggle, skip, reset),
        hint(ui, 'The countdown pauses if you leave the tab. Save a project to keep the steps. The timer starts fresh when you return.'));
      timerPanel.hidden = true;
      function clear() { pause(); timerPanel.hidden = true; discard(ui); say(msg, ''); }
      function build() {
        clear();
        const raw = lines(steps.value);
        if (!raw.length || raw.length > 100) return say(msg, 'Enter one to 100 steps.', true);
        duration = 0; elapsed = 0; plan = [];
        for (const line of raw) {
          const match = /^(\d{1,4})(?::([0-5]\d))?\s+(.+)$/.exec(line);
          const seconds = match && Number(match[1]) * 60 + Number(match[2] || 0);
          if (!seconds) return say(msg, 'Check step ' + (plan.length + 1) + '. Use a positive duration such as 5 or 0:30 followed by the task.', true);
          if (duration + seconds > 86400) return say(msg, 'Keep this routine within 24 hours.', true);
          plan.push({ start: duration, end: duration + seconds, name: match[3] });
          duration += seconds;
        }
        const result = [name.value.trim() || 'My routine', 'Total time · ' + format(duration) + ' (minutes:seconds)', '',
          ...plan.map(s => format(s.start) + ' to ' + format(s.end) + ' · ' + s.name)];
        ui.output('Printable plan', result.join('\n'), 'routine.txt', false);
        timerPanel.hidden = false;
        meter.max = duration;
        draw();
        toggle.focus();
        timerPanel.scrollIntoView({ block: 'start' });
      }
      const editor = panel('Plan the steps', ui.example({ 'routine-name': 'Ten-minute kitchen reset',
        sequence: '2 Clear counters\n4:30 Wash dishes\n2 Wipe surfaces\n1:30 Put away towels' }),
        name.group, steps.group, actions(button('Build routine', build)), msg);
      editor.after(timerPanel);
      editor.addEventListener('input', clear);
      function visibility() { if (document.hidden && started !== null) { pause(); draw(); } }
      document.addEventListener('visibilitychange', visibility);
      ui.cleanup(() => { pause(); document.removeEventListener('visibilitychange', visibility); });
    }
  });
})();
