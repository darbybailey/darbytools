/* A local file is the only long-term store. Each schema lists the allowed inputs.
   Files, search results, playback controls and unrelated session values stay out. */
(() => {
  'use strict';
  const format = 'darby-everyday/1', maxSize = 4 * 1024 * 1024;
  const schemas = {
    'phone-call-helper': {
      keys:['who','number','want','have','fine','name'],
      scope:'Save the call form and your edited script. Leave passwords and account numbers out.'
    },
    'volunteer-schedule': {
      keys:['role','names','per','start','every','times','from'],
      scope:'Save the schedule settings, volunteer list and edited draft. The file can contain names and dates.'
    },
    'this-weeks-food': {
      keys:['days'], rows:['name','need'],
      scope:'Save up to 100 meals, the dinner count, your last kept rotation and the edited shopping list.'
    },
    'bulletin-maker': {
      keys:['group','date','welcome','order','contact'], rows:['title','when','details'],
      scope:'Save the bulletin form, up to 100 announcements and both edited versions.'
    },
    'ask-my-files': {
      keys:['q'], settingsOnly:true,
      scope:'Only the search query is saved. Select the original files again to search. File names, contents and matches stay out of the project.'
    },
    'trim-silence': {
      keys:['minimum','keep'], settingsOnly:true,
      scope:'Only the pause settings are saved. Select your recording again to apply them. Download a finished WAV separately.'
    }
  };
  const note = $('project-status'), picker = $('open-project');
  let ticket = 0;
  function update() {
    ticket++;
    $('project').open = false;
    $('project-scope').textContent = Object.hasOwn(schemas,key) ? schemas[key].scope : '';
    say(note,'');
  }
  window.addEventListener('hashchange',update);
  update();

  const fail = text => { throw Error(text); };
  function shape(obj, names) {
    return obj && typeof obj === 'object' && !Array.isArray(obj) &&
      Object.keys(obj).length === names.length && names.every(n => Object.hasOwn(obj,n));
  }
  const input = id => $(id === 'q' ? 'q' : 'f-' + id);
  const cellList = row => [...row.querySelectorAll('input,textarea')];
  const rows = () => [...root.querySelectorAll('.rows > .row')];
  const text = value => typeof value === 'string' && !value.includes('\r');
  function validate(data) {
    const schema = schemas[key];
    if (!shape(data,['format','tool','fields','rows','rotation','draft']) || data.format !== format ||
        data.tool !== key || !shape(data.fields,schema.keys)) fail('Open a project saved by this tool.');
    for (const id of schema.keys) {
      const value = data.fields[id], test = input(id).cloneNode(true);
      if (!text(value)) fail('Invalid field type. Check the project file.');
      test.value = value;
      // Allow incomplete text forms, but reject values the control would change or discard.
      if (test.value !== value || test.validity.rangeOverflow || test.validity.rangeUnderflow ||
          test.validity.stepMismatch || (test.tagName === 'SELECT' && test.selectedIndex < 0) ||
          (test.type === 'date' && value && !/^[1-9]\d{3}-\d\d-\d\d$/.test(value))) {
        fail('Check the ' + id + ' field in this project.');
      }
    }
    if (key === 'trim-silence' && !(+data.fields.keep > 0 && +data.fields.keep < +data.fields.minimum))
      fail('Keep less than the minimum pause length.');
    if (!Array.isArray(data.rows) || data.rows.length > (schema.rows ? 100 : 0)) fail('Use at most 100 rows in a list project.');
    for (const row of data.rows) {
      if (!shape(row,schema.rows) || !schema.rows.every(n => text(row[n]) &&
          (n === 'details' || !row[n].includes('\n')))) fail('Check the project row fields.');
    }
    if (data.rotation !== null && !(key === 'this-weeks-food' && Number.isInteger(data.rotation) &&
        data.rotation >= 0 && data.rotation < 100)) fail('Check the meal rotation in this project.');
    if (data.draft !== null) {
      if (schema.settingsOnly) fail('This tool accepts settings only.');
      if (key === 'bulletin-maker') {
        const d = data.draft;
        if (!shape(d,['printed','spoken','reading']) || !text(d.printed) || !text(d.spoken) ||
            typeof d.reading !== 'boolean') fail('Check the two bulletin drafts.');
      } else if (!text(data.draft)) fail('Check the saved draft.');
    }
    return data;
  }
  function draftText() {
    const area = root.querySelector('#result textarea[aria-label="Editable result"]');
    if (!area || schemas[key].settingsOnly) return null;
    if (key !== 'bulletin-maker') return area.value;
    // The bulletin editor keeps one draft in the textarea and the other behind
    // its switch. Read both and leave the active version and selection intact.
    const toggle = [...$('result').querySelectorAll('button')].find(b=>b.textContent.startsWith('Show the '));
    const reading = toggle.textContent === 'Show the printed version';
    const current = area.value, start = area.selectionStart, end = area.selectionEnd;
    const lines = area.rows, scroll = area.scrollTop;
    toggle.click();
    const other = area.value;
    toggle.click();
    area.rows = lines;
    area.setSelectionRange(start,end);
    area.scrollTop = scroll;
    return {printed:reading ? other : current,spoken:reading ? current : other,reading};
  }
  function capture() {
    const schema = schemas[key];
    const fields = Object.fromEntries(schema.keys.map(id=>[id,input(id).value]));
    const list = schema.rows ? rows().map(row => {
      const cells = cellList(row);
      return Object.fromEntries(schema.rows.map((name,i)=>[name,cells[i].value]));
    }) : [];
    const rotation = key === 'this-weeks-food' ? remembered.get(key)?.next ?? null : null;
    return validate({format,tool:key,fields,rows:list,rotation,draft:draftText()});
  }
  function restoreDraft(draft) {
    if (draft === null) return;
    const def = defs.get(key), bulletin = key === 'bulletin-maker';
    const out = paper(bulletin ? draft.printed : draft,{file:def.file||key,title:'Saved draft'});
    if (bulletin) {
      // Reuse the normal switch without regenerating either edited version.
      def.after({items:[],group:''},out,DarbyKit);
      const flip = out.panel.lastElementChild.querySelector('button');
      flip.click();
      out.set(draft.spoken);
      if (!draft.reading) flip.click();
    }
    out.panel.append(el('p',{class:'hint',text:'This is the saved draft. Run the tool again to replace it from the form.'}));
  }
  function open(data) {
    // Remount to release prior media and invalidate outstanding file reads.
    remembered.delete(key);
    if (data.rotation !== null) {
      remembered.set(key,{meals:data.rows,days:Number(data.fields.days),next:data.rotation});
    }
    route();
    for (const [id,value] of Object.entries(data.fields)) input(id).value = value;
    const schema = schemas[key];
    if (schema.rows) {
      const list = root.querySelector('.rows');
      const add = list.nextElementSibling;
      // Use the row editor's controls so its internal list and DOM stay in sync.
      while (list.children.length > data.rows.length) list.lastElementChild.querySelector('.drop-row').click();
      while (list.children.length < data.rows.length) add.click();
      rows().forEach((row,i) => cellList(row).forEach((node,j) => {
        node.value = data.rows[i][schema.rows[j]];
      }));
    }
    restoreDraft(data.draft);
    say(note,'Project opened.' + (schema.settingsOnly ? ' Select your source files again.' : ''));
    $('project').querySelector('summary').focus({preventScroll:true});
    $('project').scrollIntoView({block:'start'});
  }
  $('save-project').addEventListener('click',() => {
    try {
      const data = capture();
      const file = new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
      if (file.size > maxSize) fail('Project exceeds 4 MiB. Shorten the inputs or save the text separately.');
      const url = URL.createObjectURL(file);
      const a = el('a',{href:url,download:key+'.darby.json',hidden:true});
      doc.body.append(a);
      a.click();
      a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
      say(note,'Project prepared. Keep the file private.');
    } catch (err) { say(note,err.message,true); }
  });
  picker.addEventListener('change',async () => {
    const file = picker.files[0], versionAtOpen = version, latest = ++ticket;
    picker.value = '';
    if (!file) return;
    const active = () => latest === ticket && versionAtOpen === version && location.hash.slice(1) === key;
    try {
      if (file.size > maxSize) fail('Open a project no larger than 4 MiB.');
      const json = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      if (!active()) return;
      const project = validate(JSON.parse(json));
      open(project);
    } catch (error) {
      if (active()) say(note,error instanceof SyntaxError || error instanceof TypeError ?
        'Choose a readable UTF-8 JSON project.' : error.message,true);
    }
  });
})();
