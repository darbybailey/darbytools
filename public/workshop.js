/* Darby Tools. Register tools on load, then mount one local workspace. */
(() => {
  'use strict';
  const registry = new Map();
  const get = id => document.getElementById(id);
  const allowed = /^[a-z0-9]+(-[a-z0-9]+)*$/;
  function add(tool) {
    if (!allowed.test(tool.id) || registry.has(tool.id) || typeof tool.mount !== 'function')
      throw Error('Check tool registration for ' + tool.id);
    registry.set(tool.id, tool);
  }
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false && !key.startsWith('aria-')) continue;
      if (key === 'text') node.textContent = value;
      else if (['value','checked','hidden','disabled','selected','htmlFor'].includes(key)) node[key] = value;
      else if (!/^on/i.test(key) && key !== 'style') node.setAttribute(key, value === true && !key.startsWith('aria-') ? '' : String(value));
    }
    for (const child of children.flat(Infinity)) {
      if (child != null && child !== false) node.append(child);
    }
    return node;
  }
  function button(text, onclick, quiet = false) {
    const b = el('button',{type:'button',class:'btn' + (quiet ? ' quiet' : ''),text});
    b.addEventListener('click', onclick);
    return b;
  }
  const status = () => el('p',{class:'status',role:'status'});
  const say = (node, text, bad = false) => {
    node.textContent = text || '';
    node.classList.toggle('bad', Boolean(bad));
  };
  const actions = (...kids) => el('div',{class:'actions'},kids);
  function field(id, label, opts = {}) {
    const {type='text', value, options=[], hint, ...attrs} = opts;
    const tag = ['textarea','select'].includes(type) ? type : 'input';
    const input = el(tag,{...attrs,id,type:tag === 'input' ? type : null});
    if (tag === 'select') {
      for (const item of options) {
        const [v, name] = Array.isArray(item) ? item : [item,item];
        input.append(el('option',{value:v,text:name}));
      }
    }
    if (value != null && type !== 'file') input.value = value;
    const caption = el('label',{for:id,text:label + (opts.required ? ' *' : '')});
    const help = hint ? el('p',{class:'hint',id:id+'-hint',text:hint}) : null;
    if (help) input.setAttribute('aria-describedby',help.id);
    input.group = el('div',{class:type === 'checkbox' ? 'field check' : 'field'},
      type === 'checkbox' ? [input,caption] : [caption,input],help);
    return input;
  }
  function download(filename, content, type='text/plain;charset=utf-8') {
    const file = content instanceof Blob ? content : new Blob([content],{type});
    const url = URL.createObjectURL(file);
    const link = el('a',{download:filename,href:url,hidden:true});
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function form(def) {
    add({...def,mount(ui) {
      const controls = def.fields.map(spec => field(...spec));
      const msg = status();
      const make = button(def.go, () => {
        say(msg,'');
        const values = {};
        for (const ctl of controls) {
          if (!ctl.reportValidity()) return;
          const value = read(ctl);
          values[ctl.id] = typeof value === 'string' ? value.trim() : value;
          if (ctl.required && !values[ctl.id]) {
            say(msg,'Fill in the required fields.',true);
            ctl.focus();
            return;
          }
        }
        try {
          const text = def.build(values);
          if (typeof text !== 'string' || !text.trim()) throw Error('Add more information and try again.');
          ui.output(def.result || 'Your draft',text,def.id + '.txt');
        } catch (err) { say(msg,err.message,true); }
      });
      const sample = def.sample ? ui.example(def.sample) : null;
      ui.panel(def.title, sample && actions(sample,el('span',{class:'hint',text:'* Required'})),
        controls.map(c => c.group),actions(make),msg);
    }});
  }

  const read = ctl => ['checkbox','radio'].includes(ctl.type) ? ctl.checked : ctl.value;
  const write = (ctl, v) => {
    if (['checkbox','radio'].includes(ctl.type)) ctl.checked = Boolean(v);
    else ctl.value = v;
  };
  const change = ctl => {
    for (const kind of ['input','change']) ctl.dispatchEvent(new Event(kind,{bubbles:true}));
  };
  function start() {
    const id = location.hash.slice(1);
    const tool = registry.get(id);
    const root = get('workspace'), result = get('output'), project = get('project');
    const afterRestore = [], releases = [];
    let closed = false, latest = 0;
    const alive = () => !closed;
    document.addEventListener('click',e => {
      if (e.target.closest('#draft-link')) {
        e.preventDefault();
        project.open = true;
        project.querySelector('summary').focus({preventScroll:true});
        project.scrollIntoView({block:'start'});
      }
    });
    addEventListener('pagehide', () => {
      closed = true;
      for (const release of releases.reverse()) {
        try { release(); } catch { /* Continue releasing the other resources. */ }
      }
    },{once:true});
    addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
    addEventListener('hashchange', () => location.reload());
    if (!tool) { get('draft-link').hidden = true; return; }
    document.title = tool.name + ' · Darby Tools';
    get('tool-heading').textContent = tool.name;
    get('tool-category').textContent = tool.category;
    get('tool-description').textContent = tool.description;
    function panel(title, ...kids) {
      const box = el('section',{class:'panel'}, title && el('h2',{text:title}), kids);
      root.append(box);
      return box;
    }
    function finish() {
      result.hidden = false;
      result.focus({preventScroll:true});
      result.scrollIntoView({block:'start'});
    }
    function output(title, text, filename=tool.id+'.txt', scroll=true) {
      const editor = el('textarea',{'aria-label':'Editable result',rows:Math.min(24,Math.max(5,text.split('\n').length+2)),value:text});
      const msg = status();
      const copy = button('Copy',async () => {
        try { await navigator.clipboard.writeText(editor.value); say(msg,'Copied.'); }
        catch { editor.select(); say(msg,'Text selected. Use your device’s Copy command.'); }
      },true);
      const print = button('Print',() => {
        const printable = el('pre',{id:'print-draft',text:editor.value});
        document.body.append(printable);
        try { window.print(); } finally { printable.remove(); }
      },true);
      const save = button('Save text',()=>download(filename,editor.value));
      result.replaceChildren(el('section',{class:'panel result'},el('h2',{text:title}),
        el('p',{class:'hint','data-draft-hint':'true',text:'Edit this copy before saving or printing.'}),editor,actions(save,copy,print),msg));
      result.dataset.draftName = filename;
      result.hidden = false;
      if (scroll) finish();
      return editor;
    }
    function example(values) {
      return button('Try example',() => {
        result.replaceChildren();
        const fields = [];
        for (const [key,v] of Object.entries(values)) {
          const ctl = get(key);
          if (!ctl || !root.contains(ctl) || ctl.type==='file') continue;
          write(ctl,v);
          fields.push(ctl);
        }
        fields.forEach(change);
        for (const notice of root.querySelectorAll('p.status.bad')) say(notice,'');
      },true);
    }
    function flagRevision() {
      const note = result.querySelector('[data-draft-hint]');
      if (note) note.textContent = 'Inputs changed. The draft below keeps your previous edits. Generate it again to include changes.';
    }
    root.addEventListener('input',flagRevision);
    root.addEventListener('change',flagRevision);
    const ui = {el,button,panel,field,actions,status,say,output,download,example,finish,root,result,alive,
      cleanup:fn=>releases.push(fn),onRestore:fn=>afterRestore.push(fn)};
    tool.mount(ui);

    // Only restore named controls belonging to this specific tool. Files, secrets
    // and dynamic HTML are never serialized or executed from a project.
    const controls = () => [...root.querySelectorAll('input[id],select[id],textarea[id]')].filter(
      n => !['file','password','button','submit','hidden'].includes(n.type) && !n.hasAttribute('data-skip'));
    const message = get('project-status');
    const limit = 4 * 1024 * 1024;
    function snapshot() {
      const draft = result.querySelector('textarea[aria-label="Editable result"]');
      return {format:'darby-tools/1',tool:id,
        fields:Object.fromEntries(controls().map(c=>[c.id,read(c)])),
        draft:draft ? draft.value : null};
    }
    get('save-project').addEventListener('click', () => {
      const invalid = controls().find(c=>c.validity.rangeOverflow || c.validity.rangeUnderflow || c.validity.stepMismatch || c.validity.badInput);
      if (invalid) {
        say(message,'Check the value for '+(invalid.labels?.[0]?.textContent || invalid.id)+'.',true);
        invalid.reportValidity();
        return;
      }
      const json = JSON.stringify(snapshot(),null,2);
      if (new Blob([json]).size > limit) return say(message,'Project exceeds 4 MiB. Save individual outputs instead.',true);
      download(id+'.darby.json',json,'application/json');
      say(message,'Project prepared. Keep the file private and retain original media separately.');
    });
    get('open-project').addEventListener('change',async event => {
      const input = event.target, file = input.files[0];
      input.value = '';
      if (!file) return;
      const ticket = ++latest;
      try {
        if (file.size > limit) throw Error('Choose a project smaller than 4 MiB.');
        const data = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
        if (ticket !== latest || !alive()) return;
        if (!data || data.format!=='darby-tools/1' || data.tool!==id || !data.fields ||
          Array.isArray(data.fields) || typeof data.fields!=='object' ||
          !(data.draft===null || typeof data.draft==='string')) throw Error('Open a project saved by '+tool.name+'.');
        const fields = controls();
        if (Object.keys(data.fields).length!==fields.length) throw Error('This project has different fields. Check the file version.');
        for (const ctl of fields) {
          const v = data.fields[ctl.id];
          if (!Object.hasOwn(data.fields,ctl.id) || typeof v !== typeof read(ctl) ||
              (ctl.maxLength>0 && v.length>ctl.maxLength)) throw Error('Check project field '+ctl.id+'.');
          const test = ctl.cloneNode(true);
          write(test,v);
          if (read(test)!==v || test.validity.rangeOverflow || test.validity.rangeUnderflow || test.validity.stepMismatch) throw Error('Unsupported value for '+ctl.id+'.');
        }
        const old = snapshot();
        try {
          for (const ctl of fields) write(ctl,data.fields[ctl.id]);
          fields.forEach(change);
          afterRestore.forEach(fn=>fn());
        } catch (err) {
          for (const ctl of fields) write(ctl,old.fields[ctl.id]);
          fields.forEach(change);
          afterRestore.forEach(fn=>fn());
          throw err;
        }
        result.replaceChildren();
        if (data.draft!==null) {
          output(tool.name+' draft',data.draft,tool.id+'.txt',false);
          result.querySelector('[data-draft-hint]').textContent = 'Saved draft. Check it against your inputs before using it.';
        }
        say(message,'Project opened. Review the fields and reselect any media.');
      } catch (err) {
        say(message,err instanceof SyntaxError ? 'This file is not a readable JSON project.' : err.message,true);
      }
    });
    project.hidden = false;
    const peers = [...registry.values()].filter(t=>t.id!==id && t.category===tool.category).slice(0,4);
    if (peers.length) {
      get('related').hidden = false;
      for (const p of peers) get('related').lastElementChild.append(el('a',{href:'workshop.html#'+p.id,text:p.name}));
    }
  }
  window.Darby = Object.freeze({add,form});
  document.addEventListener('DOMContentLoaded',start,{once:true});
})();
