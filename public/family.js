// Local family history. Only explicit links and user-entered observations are shown.
(() => {
  'use strict';
  const ns = 'http://www.w3.org/2000/svg';
  const ink = '#192546';
  function svg(tag, attrs = {}, value) {
    const n = document.createElementNS(ns, tag);
    for (const [key, v] of Object.entries(attrs)) n.setAttribute(key, String(v));
    if (value !== undefined) n.textContent = value;
    return n;
  }
  function drawing(title, height) {
    const picture = svg('svg', { viewBox: '0 0 1200 ' + height, width: '100%', 'aria-label': title,
      'font-family': 'Arial, sans-serif', fill: ink });
    picture.append(svg('title', {}, title), svg('rect', { width: 1200, height, fill: '#fffcf5', rx: 16 }));
    return picture;
  }
  const label = (x, y, value, size = 20, extra = {}) =>
    svg('text', { x, y, 'font-size': size, 'text-anchor': 'middle', ...extra }, value);
  function savePicture(ui, picture, filename) {
    const copy = picture.cloneNode(true);
    copy.setAttribute('width', '1200');
    copy.setAttribute('height', String(picture.viewBox.baseVal.height));
    for (const item of copy.querySelectorAll('[role="button"]')) {
      for (const a of ['tabindex', 'role', 'aria-label']) item.removeAttribute(a);
    }
    ui.download(filename, new XMLSerializer().serializeToString(copy), 'image/svg+xml;charset=utf-8');
  }
  const help = (ui, value) => ui.el('p', { class: 'hint' }, value);

  // Limited UTF-8 GEDCOM reader. Ignore all dates, notes, sources and media.
  // FAMC or CHIL identify an explicit family. Multiple possible families are ambiguous.
  function parseFamilies(input) {
    const people = new Map(), families = new Map(), links = new Map();
    const connect = (person, family) => {
      if (!links.has(person)) links.set(person, new Set());
      links.get(person).add(family);
    };
    let active = null;
    for (const row of input.split(/\r\n?|\n/)) {
      const line = row.trim();
      if (!line) continue;
      if (line.startsWith('0 ')) {
        active = null;
        const header = /^0\s+(@[^@\s]{1,80}@)\s+(INDI|FAM)$/i.exec(line);
        if (!header) continue;
        const key = header[1];
        if (people.has(key) || families.has(key)) throw Error('Two records use the same identifier. Check the file.');
        const individual = header[2].toUpperCase() === 'INDI';
        active = { key, individual, name: '', parents: ['', ''] };
        const group = individual ? people : families;
        if (group.size >= 5000) throw Error('Open a file with up to 5,000 people and 5,000 families.');
        group.set(key, active);
        continue;
      }
      if (!active || !line.startsWith('1 ')) continue;
      const name = /^1\s+NAME\s+(.+)$/i.exec(line);
      if (active.individual && name && !active.name) {
        active.name = name[1].replaceAll('/', ' ').replace(/\s+/g, ' ').trim();
        if (active.name.length > 120) throw Error('One name is longer than 120 characters. Shorten it before import.');
        continue;
      }
      const rel = /^1\s+(FAMC|HUSB|WIFE|CHIL)\s+(@[^@\s]{1,80}@)$/i.exec(line);
      if (!rel) continue;
      const tag = rel[1].toUpperCase(), ref = rel[2];
      if (active.individual && tag === 'FAMC') connect(active.key, ref);
      if (active.individual) continue;
      if (tag === 'CHIL') connect(ref, active.key);
      if (tag === 'HUSB' || tag === 'WIFE') {
        const i = tag === 'HUSB' ? 0 : 1;
        if (active.parents[i] && active.parents[i] !== ref) throw Error('A family has conflicting parent references.');
        active.parents[i] = ref;
      }
    }
    if (!people.size) throw Error('No individual records found. Choose a UTF-8 GEDCOM file.');
    return { people, families, links };
  }
  function familySlots(records, key) {
    const names = Array(15).fill('');
    const issues = new Set();
    function fill(id, position, path) {
      if (!id || position >= names.length) return;
      if (path.has(id)) { issues.add('A circular relationship was skipped.'); return; }
      const person = records.people.get(id);
      if (!person) { issues.add('Some referenced people are missing.'); return; }
      names[position] = person.name;
      if (position >= 7) return;
      const options = records.links.get(id);
      if (!options?.size) return;
      if (options.size > 1) { issues.add('Multiple parent families were found. The affected branches stay blank.'); return; }
      const family = records.families.get(options.values().next().value);
      if (!family) { issues.add('Some referenced families are missing.'); return; }
      const next = new Set(path).add(id);
      family.parents.forEach((parent, i) => fill(parent, 2 * position + 1 + i, next));
    }
    fill(key, 0, new Set());
    return { names, issues: [...issues] };
  }

  function fan(names, focus) {
    const picture = drawing('Four-generation fan chart', 740);
    const point = (r, a) => [600 + Math.cos(a) * r, 586 + Math.sin(a) * r];
    const levels = [0, 104, 257, 410, 568];
    const colors = ['#d9ebe9', '#f9dfbe', '#eadcf2', '#d6e7fa'];
    const measure = document.createElement('canvas').getContext('2d');
    function shorten(s, width) {
      const chars = Array.from(s);
      if (measure.measureText(s).width <= width) return s;
      while (chars.length && measure.measureText(chars.join('') + '…').width > width) chars.pop();
      return chars.join('') + '…';
    }
    function slot(i, shape, x, y, width) {
      const name = names[i];
      const caption = (i + 1) + ' · ' + (name || 'Unknown');
      const group = svg('g', { role: 'button', tabindex: 0, 'aria-label': 'Edit ' + caption });
      group.append(svg('title', {}, caption), shape);
      const size = i ? 19 : 26;
      measure.font = size + 'px Arial, sans-serif';
      const words = (name || 'Unknown').split(/\s+/);
      let first = words.shift();
      while (words.length && measure.measureText(first + ' ' + words[0]).width <= width) first += ' ' + words.shift();
      group.append(label(x, y - 19, i + 1, 16),
        label(x, y + 6, shorten(first, width), size));
      if (words.length) group.append(label(x, y + size + 9, shorten(words.join(' '), width), size));
      group.addEventListener('click', () => focus(i));
      group.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); focus(i); }
      });
      picture.append(group);
    }
    for (let level = 1; level <= 3; level++) {
      const count = 2 ** level, inside = levels[level], outside = levels[level + 1];
      for (let j = 0; j < count; j++) {
        const i = count - 1 + j;
        const a = Math.PI * (1 + j / count), b = Math.PI * (1 + (j + 1) / count);
        const sector = 'M' + point(inside, a) + ' L' + point(outside, a) +
          ' A' + outside + ' ' + outside + ' 0 0 1 ' + point(outside, b) +
          ' L' + point(inside, b) + ' A' + inside + ' ' + inside + ' 0 0 0 ' + point(inside, a) + ' Z';
        const [x, y] = point((inside + outside) / 2, (a + b) / 2);
        slot(i, svg('path', { d: sector, fill: names[i] ? colors[Math.floor(j * 4 / count)] : '#ecece9',
          stroke: '#fffcf5', 'stroke-width': 5 }), x, y, 118);
      }
    }
    slot(0, svg('rect', { x: 263, y: 598, width: 674, height: 115, rx: 15, fill: '#f4cb73' }), 600, 642, 626);
    return picture;
  }

  Darby.add({
    id: 'fan-chart', name: 'Fan Chart', category: 'Home', icon: 'people',
    description: 'Draw four generations from typed names or a GEDCOM file. Save a printable chart.',
    keywords: 'genealogy family history ancestors pedigree heritage grandparents tree',
    mount(ui) {
      const { field, el, actions, button, panel, status, say } = ui;
      const file = field('family-source', 'Optional GEDCOM file', { type: 'file', accept: '.ged,.gedcom,.txt' });
      const choose = field('family-root', 'Starting person', { type: 'select', 'data-skip': 'true' });
      const msg = status(), chart = el('div'), fields = [], sections = [];
      let records = null, revision = 0;
      function render() {
        const names = fields.map(f => f.value.trim());
        chart.replaceChildren(fan(names, i => {
          sections[i].open = true;
          fields[i].focus();
          fields[i].scrollIntoView({ block: 'center' });
        }));
        save.disabled = !names.some(Boolean);
      }
      function show() {
        if (!records || !records.people.has(choose.value)) return;
        const { names, issues } = familySlots(records, choose.value);
        fields.forEach((f, i) => { f.value = names[i]; });
        render();
        say(msg, [names.filter(Boolean).length + ' names placed. Review every relationship before sharing.', ...issues].join(' '));
      }
      const place = button('Fill chart from file', show);
      const selection = el('div', { class: 'stack', hidden: true }, choose.group,
        help(ui, 'Filling the chart replaces all 15 name fields.'), actions(place));
      function release() {
        revision++;
        choose.replaceChildren();
        file.value = '';
        records = null;
        selection.hidden = true;
        say(msg, '');
      }
      file.addEventListener('change', async () => {
        const picked = file.files[0];
        if (!picked) return;
        release();
        const ticket = revision;
        try {
          if (picked.size > 2 * 1024 * 1024) throw Error('Open a GEDCOM file no larger than 2 MiB.');
          const bytes = await picked.arrayBuffer();
          if (!ui.alive() || ticket !== revision) return;
          const parsed = parseFamilies(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
          records = parsed;
          const options = document.createDocumentFragment();
          for (const p of records.people.values()) {
            options.append(el('option', { value: p.key, text: (p.name || 'Unnamed') + ' · ' + p.key }));
          }
          choose.append(options);
          selection.hidden = false;
          say(msg, parsed.people.size + ' people available. Select a starting person.');
        } catch (error) { say(msg, error instanceof TypeError ? 'Use a UTF-8 file.' : error.message, true); }
      });
      ui.onRestore(() => { release(); render(); });
      ui.cleanup(release);
      const sample = ui.example(Object.fromEntries(['Ellis', 'Robin', 'Kelly', 'Rae', 'Harper', 'Max', 'Sage',
        'Jules', '', 'Reese', 'Lee', '', 'Riley', 'Fran', ''].map((v, i) => ['relative-' + (i + 1), v])));
      sample.addEventListener('click', release);
      const save = button('Save chart SVG', () => savePicture(ui, chart.firstChild, 'fan-chart.svg'));
      panel('Your chart', actions(sample, save), chart,
        help(ui, 'Choose a segment to edit a name. Each pair above a person contains their recorded parents. Empty positions stay unknown. Long names may be shortened on the chart.'));
      const namesPanel = panel('Enter names', help(ui, 'The first person is at the base. Each pair follows the same left-to-right order as the chart.'));
      const headings = ['Starting person', 'Parents', 'Grandparents', 'Great-grandparents'];
      for (let level = 0; level < headings.length; level++) {
        const group = el('div', { class: 'tiles' });
        const details = el('details', { open: level < 2 }, el('summary', {}, headings[level]), group);
        for (let j = 0; j < 2 ** level; j++) {
          const n = fields.length + 1;
          const input = field('relative-' + n, n === 1 ? '1 · Starting person' :
            n + ' · Parent ' + (n % 2 ? 'B' : 'A') + ' of ' + Math.floor(n / 2), { maxlength: 120 });
          input.addEventListener('input', render);
          fields.push(input); sections.push(details); group.append(input.group);
        }
        namesPanel.append(details);
      }
      const clear = button('Clear names and file', () => {
        if (!window.confirm('Clear the names and selected file in this tab?')) return;
        release(); fields.forEach(f => { f.value = ''; }); render();
      }, true);
      namesPanel.append(actions(clear));
      panel('Import family records', file.group, msg, selection,
        help(ui, 'Reads UTF-8 GEDCOM up to 2 MiB with up to 5,000 individuals and 5,000 families. Uses the first NAME and explicit FAMC or CHIL links to HUSB and WIFE slots. It does not interpret lineage types or infer biological relationships.'),
        help(ui, 'Only these 15 names are saved in a project. The SVG contains the displayed names. Keep both files private.'));
      render();
    }
  });

  function parseEvents(value) {
    const rows = value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!rows.length || rows.length > 250) throw Error('Enter one to 250 events.');
    return rows.map((raw, index) => {
      const fields = raw.split('|').map(part => part.trim());
      const [date, title, lat, lon] = fields;
      const problem = message => { throw Error('Event ' + (index + 1) + ' · ' + message); };
      if (fields.length !== 4 || !title || title.length > 140) problem('Use four fields and a label of 1 to 140 characters.');
      const parsed = Date.parse(date + 'T00:00:00Z');
      if (!/^\d{4}-\d\d-\d\d$/.test(date) || date < '0001-01-01' || !Number.isFinite(parsed) ||
          new Date(parsed).toISOString().slice(0, 10) !== date) problem('Use an actual date in YYYY-MM-DD format.');
      const decimal = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
      if (!decimal.test(lat) || !decimal.test(lon) || Math.abs(Number(lat)) > 90 || Math.abs(Number(lon)) > 180) {
        problem('Use latitude from -90 to 90 and longitude from -180 to 180.');
      }
      return { date, title, lat: Number(lat), lon: Number(lon) };
    }).sort((a, b) => a.date.localeCompare(b.date));
  }
  // Original schematic outlines. Only the grid and user-supplied coordinates are quantitative.
  const outlines = [
    [[-168,66],[-141,72],[-117,68],[-98,72],[-80,65],[-60,54],[-76,41],[-81,26],[-95,28],[-83,8],[-99,17],[-117,33],[-125,48],[-146,60],[-165,55]],
    [[-73,78],[-40,84],[-18,76],[-43,60],[-52,69]],
    [[-80,9],[-62,11],[-46,1],[-35,-7],[-46,-26],[-67,-56],[-76,-43],[-72,-22],[-81,-6]],
    [[-17,21],[-8,36],[13,37],[32,31],[44,12],[52,11],[42,-2],[34,-21],[18,-35],[10,-21],[8,4],[-8,5]],
    [[-10,37],[-5,49],[14,55],[8,65],[34,72],[65,67],[99,77],[155,70],[178,64],[154,54],[142,40],[121,32],[107,9],[96,20],[79,7],[67,25],[49,14],[35,33],[17,40]],
    [[113,-22],[132,-11],[141,-17],[145,-11],[154,-29],[144,-39],[130,-33],[115,-35]],
    [[94,4],[117,6],[139,-3],[151,-9],[122,-9],[103,-5]],
    [[167,-47],[174,-38],[178,-37],[174,-43]]
  ];
  const region = n => Math.round(n / 5) * 5 || 0;
  function mapDrawing(events, exact) {
    const picture = drawing('Family observations through ' + events.at(-1).date, 740);
    const xy = (lon, lat) => [600 + lon * 3, 366 - lat * 3];
    picture.append(label(600, 52, 'Through ' + events.at(-1).date + ' · ' + events.length + ' events', 28, { 'font-weight': 700 }),
      svg('rect', { x: 60, y: 96, width: 1080, height: 540, fill: '#e0eff5' }));
    for (const poly of outlines) {
      picture.append(svg('polygon', { points: poly.map(p => xy(...p).join(',')).join(' '), fill: '#bbd6bf' }));
    }
    for (let lon = -180; lon <= 180; lon += 30) {
      const [x] = xy(lon, 0);
      picture.append(svg('line', { x1: x, x2: x, y1: 96, y2: 636, stroke: lon ? '#a4bec8' : '#45637c' }),
        label(x, 665, lon === 0 ? '0°' : Math.abs(lon) + '°' + (lon < 0 ? 'W' : 'E'), 17));
    }
    for (let lat = -90; lat <= 90; lat += 30) {
      const y = xy(0, lat)[1];
      picture.append(svg('line', { x1: 60, x2: 1140, y1: y, y2: y, stroke: lat ? '#a4bec8' : '#45637c' }),
        label(30, y + 5, lat === 0 ? '0°' : Math.abs(lat) + '°' + (lat < 0 ? 'S' : 'N'), 17));
    }
    const groups = new Map();
    for (const item of events) {
      const key = item.lon + ',' + item.lat;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    const latest = events.at(-1).date;
    for (const group of [...groups.values()].sort((a, b) => a.at(-1).date.localeCompare(b.at(-1).date))) {
      const [cx, cy] = xy(group[0].lon, group[0].lat);
      const marker = svg('g');
      marker.append(svg('title', {}, group.map(e => [e.date, e.title].filter(Boolean).join(' · ')).join(', ')),
        svg('circle', { cx, cy, r: group.length > 1 ? 16 : 9, fill: group.at(-1).date === latest ? '#ac2859' : ink,
          stroke: '#fff', 'stroke-width': 2 }));
      if (group.length > 1) marker.append(label(cx, cy + 5, group.length, 15, { fill: '#fff' }));
      picture.append(marker);
    }
    picture.append(label(600, 712, (exact ? 'Entered coordinates' : 'Rounded to 5° · labels omitted') +
      '   /   Schematic coasts   /   Pink marks the latest day', 19));
    return picture;
  }

  Darby.add({
    id: 'family-map-through-time', name: 'Family Map Through Time', category: 'Home', icon: 'map',
    description: 'Plot family events by date. Step through a world map and export a selected period.',
    keywords: 'family genealogy history geographic timeline latitude longitude place map GeoJSON',
    mount(ui) {
      const { el, actions, field, status, say, panel, button } = ui;
      const notes = field('events', 'Dated events', { type: 'textarea', rows: 7, maxlength: 48000,
        placeholder: '1924-05-06 | School opens | 34.7 | -82.8',
        hint: 'One event per line, up to 250. Use YYYY-MM-DD | label | latitude | longitude. West and south are negative.' });
      const exact = field('exact-places', 'Include exact coordinates and labels in the map, table and downloads',
        { type: 'checkbox', 'data-skip': 'true' });
      const msg = status(), chart = el('div'), list = el('div', { class: 'table-wrap' }), caption = status();
      const cutoff = field('through', 'Show events through', { type: 'range', min: 0, max: 0, step: 1, 'data-skip': 'true' });
      let source = [], dates = [], selected = [];
      function draw() {
        const day = dates[Number(cutoff.value)];
        const full = exact.checked;
        selected = source.filter(r => r.date <= day).map(r => full ? r :
          { date: r.date, lat: region(r.lat), lon: region(r.lon) });
        back.disabled = day === dates[0];
        forward.disabled = day === dates.at(-1);
        cutoff.setAttribute('aria-valuetext', day);
        chart.replaceChildren(mapDrawing(selected, full));
        say(caption, day + ' · ' + selected.length + ' of ' + source.length + ' events');
        const cell = (tag, values) => el('tr', {}, values.map(value => el(tag, {}, String(value))));
        const cols = full ? ['Date', 'Label', 'Latitude', 'Longitude'] : ['Date', 'Latitude', 'Longitude'];
        list.replaceChildren(el('table', {}, el('thead', {}, cell('th', cols)),
          el('tbody', {}, selected.map(r => cell('td', full ? [r.date, r.title, r.lat, r.lon] : [r.date, r.lat, r.lon])))));
      }
      const back = button('Earlier date', () => { cutoff.stepDown(); draw(); }, true);
      const forward = button('Later date', () => { cutoff.stepUp(); draw(); }, true);
      const save = button('Save map SVG', () => savePicture(ui, chart.firstChild, 'family-map.svg'));
      const points = button('Save visible GeoJSON', () => {
        const features = selected.map(r => ({
          type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
          properties: { date: r.date, ...(r.title ? { label: r.title } : { precision: 'nearest 5 degrees' }) }
        }));
        ui.download('family-events.geojson', JSON.stringify({ type: 'FeatureCollection', features }, null, 2), 'application/geo+json');
      });
      function reset() {
        exact.checked = false;
        preview.hidden = true;
        chart.replaceChildren(); list.replaceChildren();
        source = []; dates = []; selected = [];
        say(msg, '');
      }
      function plot() {
        reset();
        try {
          source = parseEvents(notes.value);
          dates = [...new Set(source.map(row => row.date))];
          cutoff.max = dates.length - 1;
          cutoff.value = cutoff.max;
          cutoff.disabled = dates.length === 1;
          preview.hidden = false;
          draw();
          preview.scrollIntoView({ block: 'start' });
        } catch (error) { say(msg, error.message, true); }
      }
      panel('Enter events', actions(ui.example({ events: [
        '1901-06-01 | Printed invitation | 48.86 | 2.35', '1927-03-15 | Postcard | 40.72 | -74.01',
        '1927-03-15 | Letter | 41.88 | -87.63', '1952-04-22 | Reunion | -33.87 | 151.21'
      ].join('\n') }), help(ui, 'Fictional example')),
      notes.group, help(ui, 'Project files retain your original text and coordinates. Avoid private addresses. The map and its exports start with rounded locations and no names. Dates are still included.'),
      actions(button('Plot events', plot)), msg);
      const preview = panel('Map through time', caption, cutoff.group, actions(back, forward), chart,
        help(ui, 'Points use a longitude and latitude grid with schematic outlines. Numbers count events at a shared point. Proximity does not establish a relationship or journey.'),
        exact.group, actions(save, points), list);
      reset();
      notes.addEventListener('input', reset);
      cutoff.addEventListener('input', draw);
      exact.addEventListener('change', draw);
      ui.onRestore(reset);
    }
  });
})();
