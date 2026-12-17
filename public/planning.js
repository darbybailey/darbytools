/* Darby Tools. Local, calendar-day planning with no delivery or payment service. */
(() => {
  'use strict';
  const DAY = 86400000;
  const pad = n => String(n).padStart(2, '0');
  const iso = d => new Date(d * DAY).toISOString().slice(0, 10);
  const today = () => {
    const d = new Date();
    return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
  };
  const dateOptions = {type:'date', min:'1900-01-01', max:'9999-12-31'};
  function fail(message) { throw new Error(message); }
  function day(value, label = 'Date') {
    const n = Date.parse(value + 'T00:00:00Z') / DAY;
    if (!/^\d{4}-\d\d-\d\d$/.test(value) || value < dateOptions.min ||
        !Number.isInteger(n) || iso(n) !== value) fail(label + ' must be a real YYYY-MM-DD date from 1900 onward.');
    return n;
  }
  const MAX = day(dateOptions.max);
  const weekdays = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const dated = d => weekdays[new Date(d * DAY).getUTCDay()] + ' ' + iso(d);
  const limit = (s, n, label) => {
    if (!s.trim() || s.length > n || /[|\x00-\x1f]/.test(s)) fail('Enter a ' + label + ' up to ' + n + ' characters without line breaks or |.');
    return s.trim();
  };
  function amount(text) {
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(text)) fail('Enter an amount such as 125 or 125.50, without a currency symbol or commas.');
    const [whole, part = ''] = text.split('.');
    const cents = Number(whole) * 100 + Number(part.padEnd(2, '0'));
    if (!cents) fail('Enter a positive amount.');
    return cents;
  }
  const fixed = cents => Math.floor(cents / 100) + '.' + pad(cents % 100);
  const money = (currency, cents) => currency + ' ' + fixed(cents).replace(/\B(?=(\d{3})+\.)/g, ',');
  const checkRange = (first, size) => {
    if (first + size - 1 > MAX) fail('Choose an earlier start date so all results fit before year 10000.');
    return first + size - 1;
  };

  // A manual register can be edited as a short list or filled through labeled inputs.
  function register(ui, invoice) {
    const {field, el, actions, button, status, say} = ui;
    const singular = invoice ? 'invoice' : 'bill';
    const plural = invoice ? 'Invoices' : 'Bills';
    const example = invoice ? 'INV-24 | Kai | 230.50 | 2026-05-05' : 'Internet | 47.50 | 2026-05-05 | monthly';
    const note = invoice
      ? 'One per line. Invoice number | customer | amount | due date. Optionally add | paid or | last reminder date.'
      : 'One per line. Bill | amount | first due date | once, weekly or monthly. Optionally add | paid-through date.';
    const list = field('entries', plural, {type:'textarea', rows:5, maxlength:30000, placeholder:example,
      hint:note + ' Use YYYY-MM-DD. Up to 100 lines. Keep account numbers out.'});
    const asOf = field('review-day', invoice ? 'Review date' : 'First day', {...dateOptions,value:today()});
    const currency = field('currency', 'Currency for this list', {type:'select',options:['USD','CAD','GBP','EUR','AUD','NZD','INR']});
    const dates = el('div',{class:'tiles'},asOf.group,currency.group);
    const reset = button('Use today', () => {
      asOf.value = today();
      asOf.dispatchEvent(new Event('input',{bubbles:true}));
    }, true);
    const entry = field('item-name', invoice ? 'Customer name' : 'Bill name', {maxlength:80});
    const number = invoice && field('item-number','Invoice number',{maxlength:40});
    const price = field('item-price','Amount',{inputmode:'decimal',maxlength:11,placeholder:'125.50'});
    const due = field('item-due','First due date',{...dateOptions,value:today()});
    const repeat = !invoice && field('item-repeat','Frequency',{type:'select',options:['once','weekly','monthly']});
    const addStatus = status();
    function parse(text) {
      if (!text.trim()) fail('Add at least one ' + singular + ' or try the example.');
      const seen = new Set(), parsed = [];
      text.split(/\r?\n/).forEach((line, i) => {
        if (!line.trim()) return;
        try {
          if (parsed.length >= 100) fail('Use up to 100 entries.');
          const parts = line.split('|').map(s => s.trim());
          if (parts.length < 4 || parts.length > 5) fail('Use four fields with an optional fifth field. Separate them with |.');
          const [id, who, raw, when, state = ''] = invoice ? parts : [parts[0], parts[0], parts[1], parts[2], parts[4]];
          limit(id, invoice ? 40 : 80, invoice ? 'reference' : 'bill name');
          limit(who, 80, invoice ? 'customer name' : 'bill name');
          const key = id.normalize('NFKC').toLowerCase();
          if (seen.has(key)) fail('Give each ' + singular + ' a unique ' + (invoice ? 'number.' : 'name.'));
          seen.add(key);
          const frequency = invoice ? '' : parts[3].toLowerCase();
          if (!invoice && !['once','weekly','monthly'].includes(frequency)) fail('Choose once, weekly or monthly.');
          const paid = invoice && state.toLowerCase() === 'paid';
          const through = state && !paid ? day(state, invoice ? 'Last reminder date' : 'Paid-through date') : null;
          parsed.push({id, who, cents:amount(raw), due:day(when, 'Due date'), frequency, paid, through});
        } catch (error) { fail('Line ' + (i + 1) + '. ' + error.message); }
      });
      return parsed;
    }
    const add = button('Add ' + singular, () => {
      try {
        const part = [limit(entry.value,80, invoice ? 'customer name' : 'bill name'), fixed(amount(price.value.trim())), iso(day(due.value,'Due date'))];
        if (invoice) part.unshift(limit(number.value,40,'reference'));
        else part.push(repeat.value);
        const draft = [list.value.trim(),part.join(' | ')].filter(Boolean).join('\n');
        const rows = parse(draft);
        list.value = draft;
        list.dispatchEvent(new Event('input',{bubbles:true}));
        if (invoice) number.value = '';
        entry.value = price.value = '';
        say(addStatus, 'Added. ' + rows.length + ' in your list.');
        (number || entry).focus();
      } catch (error) { say(addStatus,error.message,true); }
    }, true);
    const helper = el('details', {}, el('summary', {}, 'Add one ' + singular + ' at a time'),
      el('div',{class:'stack'},el('div',{class:'tiles'},invoice ? number.group : null,entry.group,price.group,due.group,invoice ? null : repeat.group),actions(add),addStatus));
    return {list,asOf,currency,dates,reset,helper,read:() => parse(list.value)};
  }

  Darby.add({
    id:'invoice-reminders',name:'Invoice Reminders',category:'Planning',icon:'money',
    description:'See which invoices need a follow-up today and prepare individual reminder drafts.',
    keywords:'billing client payment overdue email outstanding accounts due',
    mount(ui) {
      const {panel,field,example,status,say,button,output,actions,el} = ui;
      const r = register(ui, true);
      const days = field('offsets','Reminder days relative to the due date',{value:'-3, 0, 7, 14',maxlength:120,
        hint:'For example, -3 means three days before, 0 means the due date and 7 means one week later.'});
      const sign = field('sender','Sign off as (optional)',{maxlength:80});
      const note = status();
      const sample = example({'review-day':'2026-05-12',currency:'USD',offsets:'-3, 0, 7, 14',sender:'Alex',
        entries:'INV-024 | Kai | 230.50 | 2026-05-05 | 2026-05-05\nINV-025 | Morgan | 80 | 2026-05-14\nINV-026 | Ari | 153 | 2026-05-21\nINV-027 | Lee | 61 | 2026-05-10 | paid'});
      const go = button('Prepare reminders', () => {
        try {
          const ref = day(r.asOf.value,'Review date');
          const offsets = days.value.split(',').map(s => s.trim());
          if (offsets.length > 12 || offsets.some(s => !/^[+-]?\d{1,3}$/.test(s) || Math.abs(Number(s)) > 365))
            fail('Use 1 to 12 whole numbers from -365 to 365, separated by commas.');
          const schedule = [...new Set(offsets.map(Number))].sort((a,b) => b-a);
          const rows = r.read().sort((a,b) => a.due-b.due);
          const drafts = [];
          let paid = 0;
          for (const row of rows) {
            if (row.paid) { paid++; continue; }
            const trigger = schedule.find(n => row.due + n <= ref);
            if (trigger === undefined || (row.through !== null && row.through >= row.due + trigger)) continue;
            const due = row.due < ref ? 'was due on ' + iso(row.due) : row.due === ref ? 'is due today' : 'is due on ' + iso(row.due);
            const message = row.due < ref ? 'Could you let me know when to expect payment?' : 'Please let me know if you need another copy.';
            drafts.push(['Subject: Invoice ' + row.id + ' · ' + iso(row.due),'','Hello ' + row.who + ',','',
              'A quick reminder that invoice ' + row.id + ' for ' + money(r.currency.value,row.cents) + ' ' + due + '. ' + message,
              'If you have already paid, thank you. You can disregard this reminder.','', 'Thank you,',sign.value.trim()].join('\n').trim());
          }
          const summary = drafts.length + ' due · ' + paid + ' paid · ' + (rows.length-drafts.length-paid) + ' with no reminder due';
          say(note,summary);
          output('Reminder drafts for ' + iso(ref),drafts.length ? drafts.join('\n\n--------------------\n\n') : 'No reminders due on ' + iso(ref) + '.\n' + summary,'invoice-reminders.txt');
        } catch (error) { say(note,error.message,true); }
      });
      panel('Your invoice list', actions(sample, r.reset), r.dates, r.list.group, r.helper);
      panel('When to follow up',days.group,sign.group,el('p',{class:'hint'},'Only the most recent due reminder for each open invoice is drafted. Review and send each separately. Nothing is sent or scheduled. Add the last sent date yourself to avoid repeats.'),actions(go),note);
    }
  });

  // Clamp February, then return to the original billing day in longer months.
  function nextMonthly(anchor, months) {
    const d = new Date(anchor * DAY);
    const y = d.getUTCFullYear(), m = d.getUTCMonth() + months;
    return Math.min(Date.UTC(y,m,d.getUTCDate()),Date.UTC(y,m+1,0)) / DAY;
  }
  const monthIndex = d => {
    const date = new Date(d * DAY);
    return date.getUTCFullYear() * 12 + date.getUTCMonth();
  };
  function occurrences(row, from, to) {
    const start = Math.max(row.due,from,row.through === null ? row.due : row.through+1);
    if (start > to) return [];
    if (row.frequency === 'once') return row.due === start ? [row.due] : [];
    const monthly = row.frequency === 'monthly';
    let i = monthly ? monthIndex(start) - monthIndex(row.due) : Math.ceil((start-row.due)/7);
    const dates = [];
    for (;;) {
      const d = monthly ? nextMonthly(row.due,i) : row.due+i*7;
      if (d > to) break;
      if (d >= start) dates.push(d);
      i++;
    }
    return dates;
  }

  Darby.add({
    id:'bill-minder',name:'Bill Minder',category:'Planning',icon:'calendar',
    description:'Build a dated checklist of one-time, weekly and monthly bills with a total for the period.',
    keywords:'household bills budget spending calendar schedule subscription monthly rent dates',
    mount(ui) {
      const {panel,field,example,status,say,button,output,actions,el} = ui;
      const r = register(ui,false), note = status();
      const span = field('span','Days to show',{type:'select',options:['7','14','30','60','90']});
      const sample = example({'review-day':'2028-02-26',currency:'USD',span:'7',
        entries:'Internet | 49.95 | 2028-01-31 | monthly\nTransit pass | 16 | 2028-01-08 | weekly | 2028-02-25\nRepair | 35 | 2028-03-01 | once\nPhone | 22 | 2028-02-27 | monthly | 2028-02-27'});
      const go = button('Make checklist', () => {
        try {
          const first = day(r.asOf.value,'First day');
          const last = checkRange(first,Number(span.value));
          const items = r.read().flatMap(row => occurrences(row, first,last).map(date => ({date,...row}))).sort((a,b) => a.date-b.date);
          const lines = ['Bills · ' + iso(first) + ' to ' + iso(last),items.length + ' due · ' + money(r.currency.value,items.reduce((a,b) => a+b.cents,0)),''];
          let prior;
          for (const item of items) {
            if (item.date !== prior) lines.push((prior === undefined ? '' : '\n') + dated(item.date));
            lines.push('[ ] ' + item.id + ' · ' + money(r.currency.value,item.cents));
            prior = item.date;
          }
          if (!items.length) lines.push('No listed bills fall in this period.');
          lines.push('','Only dates inside this period are shown. Check earlier unpaid bills separately.');
          say(note,'Checklist prepared. Edit the boxes as you go.');
          output('Your bill checklist',lines.join('\n'),'bills.txt');
        } catch (error) { say(note,error.message,true); }
      });
      panel('Your bill list',actions(sample,r.reset),r.dates,span.group,r.list.group,r.helper,
        el('p',{class:'hint'},'Monthly bills use the original day or the last day of a shorter month. A paid-through date skips all dues up to and including that date. No bank connection, payments or alerts.'),actions(go),note);
    }
  });

  // The adapter accepts single VEVENT instances. It never visits links, decodes
  // attachments, runs alarms or infers recurrences from a partial series.
  const exampleICS = [
    'BEGIN:VCALENDAR','VERSION:2.0',
    'BEGIN:VEVENT','UID:reading','DTSTART;VALUE=DATE:20260512','SUMMARY:Library books due','END:VEVENT',
    'BEGIN:VEVENT','UID:music','DTSTART:20260513T170000Z','DTEND:20260513T180000Z','SUMMARY:Lee\\, guitar lesson','LOCATION:Room 12','END:VEVENT',
    'BEGIN:VEVENT','UID:plants','DTSTART:20260516T093000','SUMMARY:Community garden','LOCATION:East gate','END:VEVENT',
    'END:VCALENDAR'
  ].join('\n');

  function calendar(text) {
    const unfolded = text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').replace(/\n[ \t]/g,'');
    const stack = [], list = [], seen = new Set(), blocked = new Set();
    let event = null, count = 0, cancelCalendar = false;
    const bad = () => fail('Check the calendar boundaries. Use a complete .ics file with BEGIN:VCALENDAR and END:VCALENDAR.');
    for (const raw of unfolded.split('\n')) {
      if (!raw.trim()) continue;
      const line = raw.trimEnd();
      const boundary = /^(BEGIN|END):([a-z0-9-]+)$/i.exec(line);
      if (boundary) {
        const kind = boundary[2].toUpperCase();
        if (boundary[1].toUpperCase() === 'BEGIN') {
          if (!stack.length && (kind !== 'VCALENDAR' || ++count > 1)) bad();
          if (kind === 'VEVENT') {
            if (event || stack.length !== 1) bad();
            event = Object.create(null);
          }
          stack.push(kind);
        } else {
          if (stack.pop() !== kind) bad();
          if (kind === 'VEVENT') {
            const uid = event.UID?.value.trim();
            if (uid) {
              if (seen.has(uid) || event.recurring) blocked.add(uid);
              seen.add(uid);
            }
            list.push(event);
            if (list.length > 1000) fail('Use a calendar with up to 1,000 events.');
            event = null;
          }
        }
        continue;
      }
      if (!stack.length) bad();
      if (stack.length === 1 && /^METHOD:CANCEL$/i.test(line)) cancelCalendar = true;
      if (stack.length !== 2 || !event) continue;
      const colon = line.indexOf(':');
      if (colon < 1) {event.invalid = true; continue;}
      const [field,...params] = line.slice(0,colon).split(';');
      const key = field.toUpperCase();
      if (['RRULE','RDATE','EXDATE','EXRULE','RECURRENCE-ID'].includes(key)) event.recurring = true;
      if (!['UID','DTSTART','DTEND','SUMMARY','STATUS','LOCATION','DURATION'].includes(key)) continue;
      if (event[key]) event.invalid = true;
      event[key] = {value:line.slice(colon+1),params};
    }
    if (stack.length || !count) bad();
    if (!list.length) fail('This calendar contains no VEVENT entries.');
    if (cancelCalendar) fail('This file contains cancellation notices. Export a complete calendar instead.');
    for (const e of list) if (blocked.has(e.UID?.value.trim())) e.recurring = true;
    return list;
  }
  function zoneClock() {
    const zones = new Map();
    return function clock(zone) {
      if (!zones.has(zone)) {
        if (zones.size >= 32 || !zone || zone.length > 90) fail('Check the time zone. Use up to 32 distinct zone names.');
        try {
          zones.set(zone,new Intl.DateTimeFormat('en-GB',{
            timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',
            hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
          }));
        } catch { fail('Use a supported time zone such as America/New_York, Europe/London or UTC.'); }
      }
      const fmt = zones.get(zone);
      return moment => {
        const v = Object.fromEntries(fmt.formatToParts(moment).map(part=>[part.type,part.value]));
        const date = day(v.year + '-' + v.month + '-' + v.day);
        const time = v.hour + ':' + v.minute + (v.second === '00' ? '' : ':' + v.second);
        return {date,time,wall:date*DAY+(+v.hour*3600 + +v.minute*60 + +v.second)*1000};
      };
    };
  }
  function instant(field,clock,target) {
    const match = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(field.value);
    if (!match) fail('invalid time');
    const [,year,month,date,h,m,s,z] = match;
    const d = day([year,month,date].join('-'));
    const tz = field.params.filter(p => /^TZID=/i.test(p));
    const kind = field.params.filter(p => /^VALUE=/i.test(p));
    if (tz.length > 1 || kind.length > 1 || (kind.length && kind[0].toUpperCase() !== (h ? 'VALUE=DATE-TIME' : 'VALUE=DATE'))) fail('invalid timestamp parameters');
    if (!h) {
      if (tz.length) fail('invalid time zone on an all-day event');
      return {allDay:true, date:d, time:'', moment:d*DAY};
    }
    if (+h > 23 || +m > 59 || +s > 59 || (z && tz.length)) fail('invalid time');
    const wall = d*DAY + (+h*3600 + +m*60 + +s)*1000;
    let moment = wall;
    if (!z) {
      const read = tz.length ? clock(tz[0].slice(5).replace(/^"(.*)"$/,'$1')) : target;
      // Try the offsets on both sides of the local day. Reject skipped and repeated
      // wall times instead of silently choosing a side of a daylight transition.
      const offsets = new Set([wall-DAY,wall,wall+DAY].map(t => read(t).wall-t));
      const hits = [...offsets].map(offset => wall-offset).filter(t => read(t).wall === wall);
      if (hits.length !== 1) fail('ambiguous or nonexistent local time');
      moment = hits[0];
    }
    return {...target(moment),allDay:false,moment};
  }
  function titleText(item) {
    if (!item) return '';
    if (item.params.some(s => /^ENCODING=/i.test(s))) fail('encoded text');
    const s = item.value.replace(/\\([\\nN,;])/g,(_,v) => /[nN]/.test(v) ? ' ' : v)
      .replace(/[\s\x00-\x1f]+/g,' ').trim();
    if (s.length > 400) fail('long description');
    return s;
  }
  function brief(text,zone,first,owner) {
    const end = checkRange(first,7), dates = new Map(), clock = zoneClock(), target = clock(zone);
    let repeats = 0, invalid = 0, cancelled = 0, matched = 0;
    for (const event of calendar(text)) {
      if (event.STATUS?.value.toUpperCase() === 'CANCELLED') {cancelled++; continue;}
      if (event.recurring) {repeats++; continue;}
      try {
        if (event.invalid || !event.DTSTART || event.DURATION) fail('invalid or unsupported event');
        const from = instant(event.DTSTART,clock,target);
        const until = event.DTEND ? instant(event.DTEND,clock,target) : null;
        if (until && (until.allDay !== from.allDay || until.moment <= from.moment)) fail('invalid end');
        const last = until ? until.date - Number(until.allDay || until.time === '00:00') : from.date;
        if (last < first || from.date > end) continue;
        const title = titleText(event.SUMMARY) || 'Untitled event';
        const location = titleText(event.LOCATION);
        const suffix = (location ? ' · ' + location : '') + (event.STATUS?.value.toUpperCase() === 'TENTATIVE' ? ' (tentative)' : '');
        for (let d=Math.max(first,from.date); d<=Math.min(end,last); d++) {
          const start = d === from.date ? from.time : '00:00';
          const stop = !until ? '' : ' to ' + (until.date === d ? until.time : '24:00');
          const slot = from.allDay ? 'All day' : start + stop;
          if (!dates.has(d)) dates.set(d,[]);
          dates.get(d).push({start,text:slot + ' · ' + title + suffix});
        }
        matched++;
      } catch { invalid++; }
    }
    const dropped = [];
    if (repeats) dropped.push(repeats + ' recurring or duplicate ' + (repeats === 1 ? 'entry' : 'entries'));
    if (invalid) dropped.push(invalid + ' unsupported ' + (invalid === 1 ? 'entry' : 'entries') + ' (check dates, time zones, daylight changes, text or DURATION)');
    if (cancelled) dropped.push(cancelled + ' cancelled');
    const warning = dropped.length ? 'Omitted from this file · ' + dropped.join(' · ') + '.' : '';
    const lines = [owner || 'Family calendar',iso(first) + ' to ' + iso(end) + ' · ' + zone];
    if (warning) lines.push('Partial calendar. ' + warning);
    for (const d of [...dates.keys()].sort((a,b)=>a-b)) {
      lines.push('',dated(d));
      for (const slot of dates.get(d).sort((a,b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0)) lines.push(slot.text);
    }
    if (!matched) lines.push('','No supported events found in these seven days.');
    return {text:lines.join('\n'),warning,matched};
  }
  Darby.add({
    id:'family-calendar-brief',name:'Family Calendar Brief',category:'Planning',icon:'people',
    description:'Turn a local calendar file into a seven-day message with times and places.',
    keywords:'family week dates schedule agenda calendar ics school plans events',
    mount(ui) {
      const {field,panel,example,status,say,actions,button,output,el} = ui;
      const note = status(), fileStatus = status();
      const start = field('week-start','First day',{...dateOptions,value:today()});
      const owner = field('owner','Heading (optional)',{maxlength:80,placeholder:'Our week'});
      const zone = field('zone','Time zone',{maxlength:90,value:Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',hint:'Use a place such as America/New_York or UTC.'});
      const file = field('ics-file','Open a calendar file',{type:'file',accept:'.ics,text/calendar',hint:'UTF-8 .ics up to 256 KiB and 1,000 events. Saved projects include the entire calendar text. Keep them private.'});
      const data = field('calendar','Calendar text',{type:'textarea',rows:5,maxlength:262144,placeholder:'Paste .ics text or open a file above.'});
      let revision = 0;
      data.addEventListener('input',()=>{revision++; say(fileStatus,'');});
      async function load(files) {
        const key = ++revision;
        if (!files.length) return;
        const source = files[0];
        try {
          if (files.length !== 1 || source.size > 262144) fail('Choose one .ics file up to 256 KiB.');
          const text = new TextDecoder('utf-8',{fatal:true}).decode(await source.arrayBuffer());
          if (key !== revision || !ui.alive()) return;
          calendar(text);
          data.value = text;
          data.dispatchEvent(new Event('input',{bubbles:true}));
          say(fileStatus,'Loaded ' + source.name + '. Choose the first day for your brief.');
        } catch (error) { if (key === revision && ui.alive()) say(fileStatus,error instanceof TypeError ? 'Use a UTF-8 calendar file.' : error.message,true); }
      }
      file.addEventListener('change',()=>{load(file.files);file.value='';});
      const drop = el('div',{class:'stack'},file.group,fileStatus,data.group);
      drop.addEventListener('dragover',e=>e.preventDefault());
      drop.addEventListener('drop',e=>{if(e.dataTransfer.files.length){e.preventDefault();load(e.dataTransfer.files);}});
      const sample = example({'week-start':'2026-05-11',zone:'America/New_York',owner:'Our week',calendar:exampleICS});
      const go = button('Make weekly brief', () => {
        try {
          const result = brief(data.value,zone.value.trim(),day(start.value,'First day'),owner.value.trim());
          say(note,result.warning || result.matched + ' events in these seven days.',!!result.warning);
          output('Your seven-day brief',result.text,'calendar-brief.txt');
        } catch (error) { say(note,error.message,true); }
      });
      panel('Your calendar',actions(sample),drop);
      panel('Choose seven days',el('div',{class:'tiles'},start.group,zone.group),owner.group,
        el('p',{class:'hint'},'Times without a zone use your chosen zone. Named zones use browser rules. Custom zone definitions, repeats, exceptions and DURATION are unsupported. Check omissions before sharing.'),
        actions(go),note);
    }
  });

  Darby.form({
    id:'workday-planner',name:'Workday Planner',category:'Planning',icon:'clock',
    description:'Count working days forward or backward, skipping your days off and listed holidays.',
    keywords:'weekdays vacation turnaround due date workweek timeline',
    title:'Count working days',
    fields:[
      ['start','Starting date',{...dateOptions,value:today(),required:true}],
      ['direction','Count',{type:'select',options:[['1','Forward'],['-1','Backward']]}],
      ['days','Working days',{type:'number',min:1,max:366,step:1,value:'5',required:true}],
      ['week','Usual days off',{type:'select',options:[['06','Saturday and Sunday'],['56','Friday and Saturday'],['01','Sunday and Monday'],['0','Sunday'],['','None']]}],
      ['away','Extra days off',{type:'textarea',rows:4,maxlength:5000,hint:'Enter YYYY-MM-DD dates separated by commas or new lines. Include any holidays yourself. The starting date is not counted.'}]
    ],
    sample:{start:'2026-05-22',direction:'1',days:'4',week:'06',away:'2026-05-25'},
    go:'Find the date',result:'Your workday count',
    build(v) {
      const off = new Set(v.away.split(/[,\n]/).map(s => s.trim()).filter(Boolean).map(x => day(x,'Extra day off')));
      const dates = [], skipped = [];
      let d = day(v.start,'Starting date');
      while (dates.length < Number(v.days)) {
        d += Number(v.direction);
        if (d < day(dateOptions.min) || d > MAX) fail('Choose a date range between 1900 and 9999.');
        if (v.week.includes(String(new Date(d * DAY).getUTCDay())) || off.has(d)) skipped.push(d);
        else dates.push(d);
      }
      return ['Target · ' + dated(d),dates.length + ' working days ' + (v.direction==='1'?'after ':'before ') + v.start,
        skipped.length + ' days skipped. The starting date is excluded.','','Counted days',...dates.map((date,i)=> (i+1) + '. ' + dated(date)),
        '','Days skipped',...(skipped.length ? skipped.map(dated) : ['None'])].join('\n');
    }
  });

  // Compare concrete instants, not nominal UTC offsets. A clock change during
  // a candidate meeting invalidates that slot. No calendar account is queried.
  function clockMinute(point) {
    const [hour, minute] = point.time.split(':').map(Number);
    return 60*hour + minute;
  }
  function utcStamp(ms) {
    return new Date(ms).toISOString().replace(/[-:]/g,'').replace('.000Z','Z');
  }
  function eventFile(start, end, title) {
    const text = title.replace(/\\/g,'\\\\').replace(/([,;])/g,'\\$1');
    const utf = new TextEncoder();
    const rows = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Darby Tools//Meeting Planner//EN',
      'BEGIN:VEVENT','UID:' + crypto.randomUUID() + '@darbytools.com','DTSTAMP:' + utcStamp(Date.now()),
      'DTSTART:' + utcStamp(start),'DTEND:' + utcStamp(end),'SUMMARY:' + text,'END:VEVENT','END:VCALENDAR'];
    return rows.map(line => {
      let current = '', count = 0;
      for (const c of line) {
        const n = utf.encode(c).length;
        if (count + n > 75) { current += '\r\n '; count = 1; }
        current += c;
        count += n;
      }
      return current;
    }).join('\r\n') + '\r\n';
  }
  Darby.add({
    id:'meeting-finder',name:'Meeting Time Finder',category:'Planning',icon:'globe',
    description:'Find overlapping hours in two time zones and save a calendar event for your chosen time.',
    keywords:'meeting schedule time zones overlap international calendar ics call',
    mount(ui) {
      const {field,panel,example,status,say,button,actions,el} = ui;
      const title = field('meeting-title','Meeting name',{maxlength:140,value:'Team meeting'});
      const start = field('meeting-date','Date in the first time zone',{...dateOptions,value:today()});
      const duration = field('duration','Length in minutes',{type:'select',options:['15','30','45','60','90','120'],value:'30'});
      const people = [1,2].map((n,i) => {
        const tz = field('city'+n,'Time zone '+n,{value:i ? 'Europe/London' : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',maxlength:90,hint:'Use a zone name such as America/Chicago or UTC.'});
        const open = field('open'+n,'Available from',{type:'time',value:'09:00'});
        const close = field('close'+n,'Until',{type:'time',value:'17:00'});
        const controls = el('div',{class:'stack'},tz.group,open.group,close.group);
        return {tz,open,close,controls};
      });
      const demo = example({'meeting-title':'Design review','meeting-date':'2026-03-11',duration:'30',
        city1:'America/New_York',open1:'09:00',close1:'17:00',city2:'Europe/London',open2:'09:00',close2:'17:00'});
      const note = status(), matches = el('div',{class:'stack'});
      ui.root.addEventListener('input',()=>{matches.replaceChildren();say(note,'');});
      const go = button('Find meeting times', () => {
        matches.replaceChildren();
        try {
          const d = day(start.value,'Meeting date');
          if (d < day('1900-01-03') || d > MAX-2) fail('Use a date from 1900-01-03 to 9999-12-29.');
          const name = limit(title.value,140,'meeting name');
          const clock = zoneClock();
          const windows = people.map(person => {
            const zone = person.tz.value.trim();
            const read = clock(zone);
            const a = person.open.value, b = person.close.value;
            if (![a,b].every(t => /^\d\d:\d\d$/.test(t)) || a >= b) fail('Use start and end times in the same day, with the end later than the start.');
            return {zone, read, from:clockMinute({time:a}), to:clockMinute({time:b})};
          });
          const minutes = Number(duration.value);
          const slots = [];
          // The outer bounds include offsets on either side of the date line.
          for (let t=(d-1)*DAY;t<(d+2)*DAY;t+=15*60000) {
            const end = t+minutes*60000;
            const lines = [];
            for (const [i,win] of windows.entries()) {
              const a = win.read(t), b = win.read(end);
              if ((!i && a.date !== d) || a.date !== b.date || b.wall-a.wall !== end-t ||
                clockMinute(a)<win.from || clockMinute(b)>win.to) break;
              lines.push(win.zone + ' · ' + dated(a.date) + ' · ' + a.time + ' to ' + b.time);
            }
            if (lines.length === 2) slots.push({t,end,lines});
          }
          if (!slots.length) return say(note,'No shared time in those hours. Try shorter meetings or a wider window.');
          const choices = field('slot','Choose a start in the first zone',{type:'select','data-skip':'true',
            options:slots.map((s,i)=>[String(i),s.lines[0].split(' · ').at(-1) + ' (' + utcStamp(s.t).slice(9,11) + ':' + utcStamp(s.t).slice(11,13) + ' UTC)'])});
          const view = el('div',{class:'stack'});
          const show = () => {
            const s = slots[Number(choices.value)];
            view.replaceChildren(...s.lines.map(line=>el('p',{},line)));
          };
          const save = button('Save calendar event',()=>{
            const slot = slots[Number(choices.value)];
            ui.download('meeting.ics',eventFile(slot.t,slot.end,name),'text/calendar;charset=utf-8');
          });
          choices.addEventListener('change',show);
          choices.addEventListener('input',e=>e.stopPropagation());
          show();
          matches.append(choices.group,view,actions(save),el('p',{class:'hint'},'The calendar event uses UTC and has no attendees. Import it into your calendar and invite people separately.'));
          say(note,slots.length + (slots.length === 1 ? ' possible start.' : ' possible starts.'));
          choices.focus();
        } catch (error) {say(note,error.message,true);}
      });
      panel('Plan a meeting',actions(demo),title.group,el('div',{class:'tiles'},start.group,duration.group),
        el('p',{class:'hint'},'Choose a date for the first person. The second person’s hours apply on their local day, which may differ. This checks quarter-hour starts and skips meetings that cross a clock change.'),
        el('div',{class:'tiles'},people.map(p=>p.controls)),actions(go),note,matches);
    }
  });
})();
