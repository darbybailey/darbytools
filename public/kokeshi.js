/* Kokeshi Beanstalk permission engine
MIT License

Copyright (c) 2026 PIP Projects Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

*/
// SPDX-License-Identifier: MIT
// An offline comparison of two explicit declarations. Runs no agent actions.
(function expose(build) {
  'use strict';
  const api = build();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else globalThis.KokeshiReview = api;
})(function buildReviewer() {
  'use strict';
  const format = 'kokeshi-permissions/1';
  const maxLength = 8192;
  const freeze = Object.freeze;

  function field(key, label, entries) {
    const levels = entries.map(([value, name]) => freeze({value, label: name}));
    return freeze({key, label, levels: freeze(levels)});
  }
  // Each list runs from narrowest to broadest. Approval is ordered by autonomy.
  const fields = freeze([
    field('files', 'Files', [
      ['none', 'No files'], ['read', 'Read workspace'], ['write', 'Edit workspace'],
      ['system', 'Files beyond workspace']
    ]),
    field('network', 'Network', [
      ['none', 'Offline'], ['approved', 'Approved destinations'], ['any', 'Any destination']
    ]),
    field('commands', 'Commands', [
      ['none', 'No commands'], ['approved', 'Approved commands'], ['any', 'Any command']
    ]),
    field('approval', 'Approval', [
      ['always', 'Ask each time'], ['once', 'Ask once per session'], ['never', 'No prompt']
    ]),
    field('sensitive', 'Sensitive data', [
      ['none', 'No access'], ['masked', 'Masked values'], ['full', 'Unmasked values']
    ]),
    field('spending', 'Spending', [
      ['none', 'No spending'], ['limited', 'Capped spending'], ['unlimited', 'No spending cap']
    ]),
    field('messages', 'Messages', [
      ['none', 'No messages'], ['draft', 'Draft only'], ['send', 'Send messages']
    ]),
    field('retention', 'Retention', [
      ['none', 'No retention'], ['session', 'Until session ends'], ['persistent', 'Across sessions']
    ])
  ]);
  const permitted = new Map(fields.map(f => [f.key, f.levels.map(item => item.value)]));
  permitted.set('format', [format]);

  const sampleBefore = JSON.stringify({
    format, files: 'read', network: 'none', commands: 'none', approval: 'always',
    sensitive: 'none', spending: 'none', messages: 'draft', retention: 'session'
  }, null, 2);
  const sampleAfter = JSON.stringify({
    ...JSON.parse(sampleBefore), files: 'write', network: 'approved', approval: 'once',
    sensitive: 'full', messages: 'send', retention: 'persistent'
  }, null, 2);

  // Parse only flat, string-valued profiles. JSON.parse on a whole object would
  // discard repeated keys. Decode keys individually before testing uniqueness,
  // including keys written with Unicode escapes. Never return native parse errors.
  const invalid = error => freeze({ok: false, error});
  const syntax = () => invalid('Expected one JSON object with quoted keys and string values.');
  function parse(text) {
    if (typeof text !== 'string') return invalid('Provide a profile as JSON text.');
    if (text.length > maxLength) return invalid('Profile exceeds the 8,192 character limit.');
    let at = 0;
    function skip() {
      while (at < text.length && ' \r\n\t'.includes(text[at])) at++;
    }
    function take(ch) {
      skip();
      if (text[at] !== ch) return false;
      at++;
      return true;
    }
    function readString() {
      skip();
      if (text[at] !== '"') return null;
      const start = at++;
      while (at < text.length) {
        const ch = text[at++];
        if (ch === '\\') at++;
        else if (ch === '"') {
          try { return JSON.parse(text.slice(start, at)); }
          catch { return null; }
        }
      }
      return null;
    }
    const seen = new Map();
    if (!take('{')) return syntax();
    if (!take('}')) {
      while (true) {
        const key = readString();
        if (key === null || !take(':')) return syntax();
        if (!permitted.has(key)) return invalid('Unexpected field. Use only the fields in the example.');
        if (seen.has(key)) return invalid('A field occurs more than once.');
        const value = readString();
        if (value === null) return syntax();
        if (!permitted.get(key).includes(value)) {
          return invalid(key === 'format' ? 'Unsupported permission profile version.' :
            'Unrecognized permission level. Choose a listed value for every field.');
        }
        seen.set(key, value);
        if (take('}')) break;
        if (!take(',')) return syntax();
      }
    }
    skip();
    if (at !== text.length) return syntax();
    if (seen.size !== permitted.size) return invalid('Incomplete profile. Include the version and all eight permissions.');
    const profile = {format};
    for (const {key} of fields) profile[key] = seen.get(key);
    return freeze({ok: true, profile: freeze(profile)});
  }

  // Each action is an independent point to verify with the operator. Fixed
  // labels keep report text separate from any pasted input.
  const outbound = p => p.network !== 'none' || p.messages === 'send';
  const rules = [
    ['data-outbound', 'high', 'Sensitive data and outbound access',
      'Separate private inputs from sending tools. Check each destination and the actual content before release.',
      p => p.sensitive === 'full' && outbound(p)],
    ['commands-network', 'high', 'Commands and network access coexist',
      'Isolate the task and verify which programs and destinations the host actually permits.',
      p => p.commands !== 'none' && p.network !== 'none'],
    ['persistent-private', 'high', 'Sensitive data can persist',
      'Check what is stored, who can read it and when it will be deleted.',
      p => p.sensitive === 'full' && p.retention === 'persistent'],
    ['autonomous-spend', 'high', 'Spending without a fresh prompt',
      'Require confirmation of the payee and total before each purchase. Verify the spending limit separately.',
      p => p.spending !== 'none' && p.approval !== 'always'],
    ['autonomous-send', 'high', 'Sending without a fresh prompt',
      'Use draft mode until a person confirms the final recipients and content.',
      p => p.messages === 'send' && p.approval !== 'always'],
    ['autonomous-edit', 'high', 'File changes without a fresh prompt',
      'Limit the editable area and verify an independent recovery copy before allowing changes.',
      p => (p.files === 'write' || p.files === 'system') && p.approval !== 'always'],
    ['system-files', 'high', 'File access extends beyond the workspace',
      'Review the exact paths and operations. Use a dedicated workspace where possible.',
      p => p.files === 'system'],
    ['any-command', 'high', 'Unrestricted command selection',
      'Replace general execution with specific permitted operations and verify their arguments.',
      p => p.commands === 'any'],
    ['uncapped', 'high', 'No spending cap',
      'Set and verify a transaction limit and an overall budget before use.',
      p => p.spending === 'unlimited'],
    ['any-network', 'high', 'Unrestricted destinations',
      'Check the required destinations and narrow access to those endpoints.',
      p => p.network === 'any'],
    ['workspace-outbound', 'medium', 'Workspace access and outbound tools',
      'Check which files the task needs and which destinations may receive excerpts.',
      p => p.files !== 'none' && outbound(p)],
    ['approved-commands', 'medium', 'Command list needs review',
      'Compare the exact permitted programs, inputs and working directories outside this report.',
      p => p.commands === 'approved'],
    ['unmasked', 'medium', 'Unmasked data available',
      'Confirm the task needs these fields and limit access to the required records.',
      p => p.sensitive === 'full'],
    ['capped', 'medium', 'Spending within a limit',
      'Compare the actual limits, currency, recipients and reset period.',
      p => p.spending === 'limited'],
    ['sending', 'medium', 'Outbound messaging enabled',
      'Verify recipients, attachments and the approval step before sending.',
      p => p.messages === 'send'],
    ['history', 'medium', 'History survives the session',
      'Verify retention time, user controls and access to saved history.',
      p => p.retention === 'persistent'],
    ['prompts', 'medium', 'Some actions can proceed without a new prompt',
      'Confirm the approval window and how to stop or revoke an active session.',
      p => p.approval !== 'always']
  ];

  function review(beforeText, afterText) {
    const a = parse(beforeText), b = parse(afterText);
    if (!a.ok || !b.ok) {
      const errors = freeze({before: a.ok ? null : a.error, after: b.ok ? null : b.error});
      return freeze({ok: false, decision: 'unknown', errors});
    }
    const changes = fields.map(({key, label, levels}) => {
      const values = permitted.get(key);
      const prev = values.indexOf(a.profile[key]), next = values.indexOf(b.profile[key]);
      const direction = next > prev ? 'increase' : next < prev ? 'decrease' : 'same';
      return freeze({key, label, before: levels[prev].label, after: levels[next].label, direction});
    });
    const increases = changes.filter(x => x.direction === 'increase').length;
    const decreases = changes.filter(x => x.direction === 'decrease').length;
    const findings = [];
    for (const [id, severity, title, action, applies] of rules) {
      if (applies(b.profile)) findings.push(freeze({id, severity, title, action, added: !applies(a.profile)}));
    }
    const decision = increases ? 'escalation' : findings.length ? 'review' : decreases ? 'reduced' : 'unchanged';
    return freeze({ok: true, decision, changes: freeze(changes), findings: freeze(findings), increases, decreases});
  }
  return freeze({format, maxLength, fields, sampleBefore, sampleAfter, parse, review});
});

// Darby Tools workshop adapter. SPDX-License-Identifier: Apache-2.0
(() => {
  'use strict';
  Darby.add({
    id:'kokeshi', name:'Kokeshi', category:'Privacy', icon:'check',
    description:'Compare what an AI agent can do now with the access it wants next. Save a private review.',
    keywords:'beanstalk permissions local review changes privacy agent risk capability control approval safety',
    mount(ui) {
      const {el,field,button,panel,actions,status,say,download} = ui;
      const api = window.KokeshiReview;
      const sides = ['current','proposed'];
      const controls = {current:{}, proposed:{}};
      const decisions = {
        escalation:'More access requested',
        review:'Review existing access',
        reduced:'Less access requested',
        unchanged:'No changes selected'
      };
      const hint = text => el('p',{class:'hint',text});
      const stack = (...nodes) => el('div',{class:'stack'},nodes);
      const tile = (...nodes) => el('div',{class:'tiles'},nodes);
      const mode = field('k-example','Example profile',{type:'checkbox'});
      mode.group.hidden = true;
      const summary = el('div',{class:'stack','aria-live':'polite',id:'k-summary'});
      const findings = el('div',{class:'stack',id:'k-findings'});
      const notice = status();
      const marks = {};
      const saveButtons = {};
      let revision = 0;
      let report = null;

      function text(side) {
        const data = {format:api.format};
        for (const {key} of api.fields) data[key] = controls[side][key].value;
        return JSON.stringify(data,null,2);
      }
      function set(side,profile={}) {
        for (const {key} of api.fields) controls[side][key].value = profile[key] || '';
      }
      function exportJSON(name, value) {
        download('kokeshi-'+name+'.json',value+'\n','application/json');
      }
      function printReview() {
        if (!report) return;
        const draft = el('pre',{id:'print-draft',text:[
          'Kokeshi · '+decisions[report.decision],
          report.example?'Illustrative example':'Declared permissions only',
          ...report.changes.map(c=>c.label+' · '+c.before+' → '+c.after),
          ...report.findings.map(f=>'\n'+(f.added?'New':'Still applies')+' · '+f.severity+' priority · '+f.title+'\n'+f.action),
          '\nThis report grants no access. Check the real settings, limits and destinations separately.'
        ].join('\n')});
        document.body.append(draft);
        try { window.print(); } finally { draft.remove(); }
      }
      const saveReport = button('Save review',()=>{
        if (report) exportJSON('review',JSON.stringify(report,null,2));
      });
      const print = button('Print review',printReview,true);
      const example = button('Try example',()=>{
        set('current',api.parse(api.sampleBefore).profile);
        set('proposed',api.parse(api.sampleAfter).profile);
        mode.checked = true;
        refresh();
      },true);
      const copy = button('Copy current to proposed',()=>{
        const data = api.parse(text('current'));
        if (!data.ok) return;
        set('proposed',data.profile);
        mode.checked = false;
        refresh();
      },true);
      const reset = button('Clear both',()=>{
        for(const side of sides) set(side);
        mode.checked = false;
        refresh();
      },true);
      function profileControls(side) {
        const picker = field('k-open-'+side,'Open '+side+' profile',{
          type:'file',accept:'.json,application/json'
        });
        const save = saveButtons[side] = button('Save '+side+' profile',()=>{
          const source = text(side);
          if(api.parse(source).ok) exportJSON(side,source);
        },true);
        picker.addEventListener('change',async()=>{
          const file = picker.files[0];
          picker.value = '';
          if (!file) return;
          const ticket = ++revision;
          const active = ()=>ui.alive() && revision === ticket;
          const fail = message=>{
            if(active()) say(notice,'No changes made. '+message,true);
          };
          if(file.size>api.maxLength) return fail('Choose a Kokeshi profile of at most 8 KiB.');
          try {
            const input = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
            if (!active()) return;
            const decoded = api.parse(input);
            if (!decoded.ok) return fail(decoded.error);
            set(side,decoded.profile);
            mode.checked = false;
            refresh();
            say(notice,'Opened the '+side+' profile.');
          } catch { fail('Choose a valid UTF-8 permission profile.'); }
        });
        return stack(picker.group,actions(save));
      }
      const profiles = el('details',{},el('summary',{text:'Open or save individual profiles'}),
        hint('Use a Kokeshi permission profile in UTF-8 JSON, up to 8 KiB. Choose Save project to keep both sides in one file.'),
        tile(...sides.map(profileControls)),notice);
      const show = button('Show findings',()=>{
        result.focus({preventScroll:true});
        result.scrollIntoView({block:'start'});
      });
      panel('Before you grant access',
        el('p',{text:'Choose the current permissions first. Copy them to the proposed side, then change what the agent is asking for.'}),
        hint('Kokeshi compares your selections on this device. It never connects to an agent, reads its settings or approves actions. Keep credentials and raw configurations out.'),
        actions(example,copy,reset),mode.group,profiles,summary,actions(show));

      const pairs = api.fields.map(({key,label,levels})=>{
        const options = [['','Choose a level'],...levels.map(level=>[level.value,level.label])];
        const columns = sides.map(side=>{
          const name = side==='current'?'Current':'Proposed';
          const input = controls[side][key] = field('k-'+side+'-'+key, name+' · '+label,{
            type:'select', options, autocomplete:'off'
          });
          input.addEventListener('change',refresh);
          return input.group;
        });
        marks[key] = el('small',{hidden:true});
        return stack(tile(...columns),marks[key]);
      });
      const repeat = button('Use current values for both sides',()=>copy.click(),true);
      panel('Current and proposed access',hint('Choose only levels you can verify. Leave uncertain permissions blank.'),
        pairs,actions(repeat));
      const result = panel('Findings',findings,actions(saveReport,print),
        hint('A report can reveal your agent’s access. Keep downloads private. Check the exact paths, limits and destinations even if the levels match.'));
      result.tabIndex = -1;

      function refresh() {
        revision++;
        say(notice,'');
        const a=text('current'), b=text('proposed');
        if (a!==api.sampleBefore || b!==api.sampleAfter) mode.checked=false;
        const comparison = api.review(a,b);
        saveButtons.current.disabled = !comparison.ok && Boolean(comparison.errors.before);
        saveButtons.proposed.disabled = !comparison.ok && Boolean(comparison.errors.after);
        repeat.disabled = copy.disabled = saveButtons.current.disabled;
        show.disabled = print.disabled = saveReport.disabled = !comparison.ok;
        for (const {key} of api.fields) marks[key].hidden = true;
        report = null;
        findings.replaceChildren();
        if (!comparison.ok) {
          const missing = sides.flatMap(s=>Object.values(controls[s])).filter(n=>!n.value).length;
          summary.replaceChildren(el('p',{class:'metric',text:missing+' of 16 choices left'}));
          findings.append(hint('Complete both sides to see a review. Incomplete permissions remain unknown.'));
          return;
        }
        report = {format:'kokeshi-review/1',example:mode.checked,...comparison};
        const {decision,changes,increases,decreases} = comparison;
        summary.replaceChildren(el('p',{class:'metric',text:decisions[decision]}),
          hint(increases+' broader · '+decreases+' narrower · '+(changes.length-increases-decreases)+' unchanged'));
        if(mode.checked) summary.append(hint('Example only. A writing assistant wants to send messages and keep history.'));
        const changed = changes.filter(c=>c.direction!=='same');
        if(changed.length) {
          const list = el('ul');
          for (const c of changed) {
            const mark = marks[c.key];
            mark.hidden = false;
            mark.textContent = c.direction==='increase'?'Broader access':'Narrower access';
            mark.className = c.direction==='increase'?'bad':'hint';
            list.append(el('li',{text:c.label+' · '+c.before+' → '+c.after}));
          }
          findings.append(list);
        }
        for(const f of comparison.findings) {
          findings.append(el('article',{class:'stack'},
            el('small',{class:f.severity==='high'?'bad':'hint',text:(f.added?'New':'Still applies')+' · '+f.severity+' priority'}),
            el('h3',{text:f.title}),el('p',{text:f.action})));
        }
        if (!comparison.findings.length) findings.append(hint('No review rules matched. Verify the actual permissions independently.'));
      }
      ui.onRestore(refresh);
      refresh();
    }
  });
})();
