/*
 * Darby Tools kit.js
 * ------------------------------------------------------------
 * What every small tool shares: building the page, a fill-in form, the finished text
 * with its Copy / Save / Print / Share buttons, the microphone, and THE LAST SCREEN that
 * every tool ends on.
 *
 * No network calls. Nothing is stored here: keeping goes through keep.js, and the AI and
 * voice on the device go through device-ai.js. Audio math stays in audio-core.js.
 *
 * It also holds THE DESK: the name and details a person sets once, which every tool then
 * fills in for them, and the list of tools they put on their desk.
 *
 * A tool is one file in suite/tools/. It calls DarbyKit.form({...}) for a fill-in tool or
 * DarbyKit.tool({...}) for anything else. See docs/DARBY_TOOLS_SUITE.md, "How a tool is made".
 */
(function (global) {
    'use strict';
    const doc = global.document;
    const Keep = global.DarbyKeep, AI = global.DarbyAI, Shell = global.DarbyShell;
    const SITE = global.DARBY_SITE || { origin: '', tools: [] };
    // The folder this file was loaded from, so the worker and the microphone helper are found wherever the page sits.
    const BASE = (doc && doc.currentScript && doc.currentScript.src) ? doc.currentScript.src.replace(/[^/]*$/, '') : '../shared/';
    // An embedded preview can disable downloads, printing, the microphone and the motion sensor.
    // The preview page sets DARBY_PREVIEW so each of those says so plainly. On the real site it is never set.
    const PREVIEW = !!global.DARBY_PREVIEW;
    const OFF = ' is switched off in this preview. It works on the real site.';
    function refuse(what) {
        let n = doc.getElementById('previewNote');
        if (!n) { n = doc.createElement('p'); n.id = 'previewNote'; n.setAttribute('role', 'status'); doc.body.appendChild(n); }
        n.textContent = what + OFF;
        n.hidden = false;
        clearTimeout(refuse.t);
        refuse.t = setTimeout(function () { n.hidden = true; }, 5000);
        return false;
    }

    // ------------------------------------------------------------
    // THE WORDS ON THE LAST SCREEN. These are Darby's to set. Change them here only.
    // "AI" is said only when AI did the work.
    // ------------------------------------------------------------
    const WORDS = {
        by: {
            'device-ai': 'You just used AI. It ran on this device, and what you gave it stayed here.',
            'own-ai': 'You just handed a chore to AI. That is all there is to it.',
            'math': 'Your device did this with plain math. No AI was needed for this one.',
            'voice': 'The voice already on your device did the reading.',
            'form': 'A fill-in form did this. No AI was needed for this one.',
            'you': '',
        },
        askMinutes: 'How many minutes did that give you back?',
        add: 'Add to my hour',
        added: function (total) { return 'Added. You have taken back ' + minutesText(total) + ' so far, counted on this device only.'; },
        seeHour: 'See my hour',
        spend: 'What will you do with the time?',
        more: 'More for your hour',
        tell: 'Tell someone you did it',
        shareTime: function (name, m, url) { return 'I just used ' + name + ' on Darby Tools and got ' + minutesText(m) + ' back. ' + url; },
        shareHour: function (name, url) { return 'I just spent some of my hour with ' + name + ' on Darby Tools. ' + url; },
        // the desk: details set once, and the person's own tools
        pin: 'Put this tool on my desk',
        pinned: 'It is on your desk, on this device.',
        onDesk: 'On your desk',
        deskKeep: 'Keep my details on my desk',
        deskKept: 'Kept on this device only. From now on, every tool fills these in for you.',
        deskSee: 'See my desk',
        deskFrom: 'From your desk: ',
        deskChange: 'Change',
    };

    function minutesText(m) {
        const n = Math.round(m);
        if (n < 60) return n + (n === 1 ? ' minute' : ' minutes');
        const h = Math.floor(n / 60), r = n % 60;
        return h + (h === 1 ? ' hour' : ' hours') + (r ? ' ' + r + (r === 1 ? ' minute' : ' minutes') : '');
    }

    // ------------------------------------------------------------
    // building blocks
    // ------------------------------------------------------------
    const PROPS = { value: 1, checked: 1, hidden: 1, disabled: 1, selected: 1, htmlFor: 1 };
    function el(tag, attrs, kids) {
        const n = doc.createElement(tag);
        const a = attrs || {};
        for (const k in a) {
            const v = a[k];
            if (v === null || v === undefined || v === false) continue;
            if (k === 'text') n.textContent = v;
            else if (k === 'on') { for (const ev in v) n.addEventListener(ev, v[ev]); }
            else if (PROPS[k]) n[k] = v;
            else n.setAttribute(k, v === true ? '' : String(v));
        }
        [].concat(kids === undefined ? [] : kids).forEach(function (c) {
            if (c === null || c === undefined || c === false) return;
            n.appendChild(typeof c === 'string' || typeof c === 'number' ? doc.createTextNode(String(c)) : c);
        });
        return n;
    }
    function btn(label, onClick, quiet) {
        return el('button', { class: 'btn' + (quiet ? ' quiet' : ''), type: 'button', text: label, on: { click: onClick } });
    }
    function say(node, text, bad) { node.textContent = text || ''; node.classList.toggle('bad', !!bad); }
    let root = null, me = { id: '', name: '', path: '', shelf: '' }, def = null;

    function panel(title, kids, opts) {
        const o = opts || {};
        const p = el('section', { class: 'panel' + (o.cls ? ' ' + o.cls : ''), id: o.id }, [title ? el('h2', { text: title }) : null].concat(kids || []));
        (o.into || root).appendChild(p);
        return p;
    }

    // ------------------------------------------------------------
    // small helpers for the words a tool writes
    // ------------------------------------------------------------
    const pad = function (n) { return String(n).padStart(2, '0'); };
    const H = {
        today: function () { const d = new Date(); d.setHours(0, 0, 0, 0); return d; },
        /** 'YYYY-MM-DD' to a date at midnight, local time. Bad input gives null. */
        day: function (iso) {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
            if (!m) return null;
            const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
            return isNaN(d.getTime()) ? null : d;
        },
        iso: function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); },
        addDays: function (d, n) { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; },
        daysBetween: function (a, b) { return Math.round((b.getTime() - a.getTime()) / 86400000); },
        date: function (d, short) {
            try { return new Intl.DateTimeFormat(undefined, short ? { month: 'short', day: 'numeric' } : { weekday: 'long', month: 'long', day: 'numeric' }).format(d); }
            catch (e) { return d.toDateString(); }
        },
        /** '14:30' to '2:30 PM' in the device's own style. */
        time: function (hhmm) {
            const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
            if (!m) return String(hhmm || '');
            const d = new Date(2000, 0, 1, Number(m[1]), Number(m[2]));
            try { return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(d); } catch (e) { return hhmm; }
        },
        join: function (list, last) {
            const a = (list || []).filter(Boolean);
            if (a.length < 2) return a.join('');
            return a.slice(0, -1).join(', ') + ' ' + (last || 'and') + ' ' + a[a.length - 1];
        },
        cap: function (s) { s = String(s || '').trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; },
        /** Ends a sentence the person typed with a full stop, unless they already ended it. */
        stop: function (s) { s = String(s || '').trim(); return !s ? '' : (/[.!?]$/.test(s) ? s : s + '.'); },
        plural: function (n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); },
        money: function (n) {
            const x = Number(String(n).replace(/[^0-9.\-]/g, ''));
            return isFinite(x) ? x.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : String(n);
        },
        minutes: minutesText,
        lines: function () { return [].concat.apply([], arguments).filter(function (x) { return x !== null && x !== undefined && x !== false; }).join('\n'); },
    };

    /** A calendar file (.ics) that any calendar app can open. Times are the device's local time. */
    function ics(events) {
        const esc = function (s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1'); };
        const dayOf = function (d) { return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()); };
        const stamp = function (d) { return dayOf(d) + 'T' + pad(d.getHours()) + pad(d.getMinutes()) + '00'; };
        const now = new Date();
        const utc = now.getUTCFullYear() + pad(now.getUTCMonth() + 1) + pad(now.getUTCDate()) + 'T' + pad(now.getUTCHours()) + pad(now.getUTCMinutes()) + pad(now.getUTCSeconds()) + 'Z';
        const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Darby Tools//EN', 'CALSCALE:GREGORIAN'];
        events.forEach(function (e, i) {
            out.push('BEGIN:VEVENT', 'UID:' + utc + '-' + i + '-' + Math.random().toString(36).slice(2, 10) + '@darbytools', 'DTSTAMP:' + utc);
            if (e.allDay) {
                out.push('DTSTART;VALUE=DATE:' + dayOf(e.start), 'DTEND;VALUE=DATE:' + dayOf(e.end || H.addDays(e.start, 1)));
            } else {
                out.push('DTSTART:' + stamp(e.start), 'DTEND:' + stamp(e.end || new Date(e.start.getTime() + 30 * 60000)));
            }
            if (e.rrule) out.push('RRULE:' + e.rrule);
            out.push('SUMMARY:' + esc(e.title));
            if (e.notes) out.push('DESCRIPTION:' + esc(e.notes));
            out.push('END:VEVENT');
        });
        out.push('END:VCALENDAR');
        return out.join('\r\n') + '\r\n';
    }

    // ------------------------------------------------------------
    // handing the finished thing to the person
    // ------------------------------------------------------------
    function fileName(s) { return String(s || 'darby-tools').replace(/[^\w .\-()]+/g, '_').slice(0, 80); }
    function saveBlob(name, blob) {
        if (PREVIEW) return refuse('Saving a file');
        const url = URL.createObjectURL(blob);
        const a = el('a', { href: url, download: fileName(name) });
        doc.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
        return true;
    }
    function saveText(name, text, type) { return saveBlob(name, new Blob([text], { type: (type || 'text/plain') + ';charset=utf-8' })); }
    async function copy(text) {
        try { await global.navigator.clipboard.writeText(text); return true; }
        catch (e) {
            const t = el('textarea', { value: text, style: 'position:fixed;opacity:0' });
            doc.body.appendChild(t); t.select();
            let ok = false;
            try { ok = doc.execCommand('copy'); } catch (e2) { ok = false; }
            t.remove();
            return ok;
        }
    }
    /** Opens the device's own share sheet. The person picks where it goes. Falls back to copying. */
    async function share(text) {
        if (global.navigator.share) {
            try { await global.navigator.share({ text: text }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
        }
        return (await copy(text)) ? 'copied' : 'failed';
    }
    /** Prints one thing and nothing else on the page. Pass text, or a node. */
    function print(what) {
        if (PREVIEW) return refuse('Printing');
        let sheet = doc.getElementById('printSheet');
        if (!sheet) { sheet = el('div', { id: 'printSheet' }); doc.body.appendChild(sheet); }
        sheet.replaceChildren(typeof what === 'string' ? el('pre', { text: what }) : what.cloneNode(true));
        global.print();
    }

    // ------------------------------------------------------------
    // YOUR DESK: what a person sets once, so no tool asks for it twice.
    // Kept through keep.js under one key, and only when the person presses a button that says so.
    //   name    your name
    //   known   what the people you serve call you (Ms. Ellis, Pastor Dan). When empty, name is used.
    //   first   your first name. When empty, the first word of name is used.
    //   org     your business, group, church, class or show
    //   reach   how people reach you
    //   tools   the tools you put on your desk
    // A form field says which of these it is with  desk: 'name'  (or 'known|name' to take the first one that is set).
    // ------------------------------------------------------------
    const DESK = 'desk';
    const DESK_WORDS = { name: 'your name', known: 'what people call you', first: 'your first name', org: 'your business or group', reach: 'how people reach you' };
    function desk() { const d = Keep.get(DESK, null); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; }
    function deskValue(tag) {
        const d = desk(), keys = String(tag || '').split('|');
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (typeof d[k] === 'string' && d[k]) return d[k];
            if (k === 'first' && d.name) return String(d.name).trim().split(/\s+/)[0];
            if (k === 'known' && d.name) return d.name;
        }
        return '';
    }
    /** Puts details on the desk. An empty value takes that detail off. Call it only from a button that says it keeps. */
    function deskSet(patch) {
        const d = desk();
        for (const k in patch) {
            const v = patch[k];
            if (v === '' || v === null || v === undefined || (Array.isArray(v) && !v.length)) delete d[k]; else d[k] = v;
        }
        return Object.keys(d).length ? Keep.set(DESK, d) : (Keep.erase(DESK), true);
    }
    function pinned() { const t = desk().tools; return Array.isArray(t) ? t : []; }
    function pin(id, on) {
        const t = pinned().filter(function (x) { return x !== id; });
        if (on) t.push(id);
        return deskSet({ tools: t });
    }

    // ------------------------------------------------------------
    // FORM FIELDS
    //   { id, label, type, hint, need, value, placeholder, options, cols, lines, min, max, step, desk }
    //   type: text | number | date | time | area | list | pick | choice | check | rows
    // ------------------------------------------------------------
    function optionPair(o) { return Array.isArray(o) ? o : [o, o]; }

    function control(f, uid) {
        const type = f.type || 'text';
        if (type === 'area' || type === 'list') {
            const t = el('textarea', { id: uid, rows: f.lines || (type === 'list' ? 5 : 4), placeholder: f.placeholder });
            if (f.value) t.value = Array.isArray(f.value) ? f.value.join('\n') : f.value;
            return {
                node: t,
                read: function () {
                    if (type === 'area') return t.value.trim();
                    return t.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
                },
                write: function (v) { t.value = Array.isArray(v) ? v.join('\n') : (typeof v === 'string' || typeof v === 'number' ? String(v) : ''); },
            };
        }
        if (type === 'pick') {
            const s = el('select', { id: uid }, f.options.map(function (o) { const p = optionPair(o); return el('option', { value: p[0], text: p[1] }); }));
            if (f.value !== undefined) s.value = f.value;
            return { node: s, read: function () { return s.value; }, write: function (v) { s.value = v; } };
        }
        if (type === 'choice') {
            const box = el('div', { class: 'choices', role: 'radiogroup', 'aria-labelledby': uid + '-label' });
            f.options.forEach(function (o, i) {
                const p = optionPair(o);
                box.appendChild(el('label', { class: 'choice' }, [
                    el('input', { type: 'radio', name: uid, value: p[0], checked: f.value === undefined ? i === 0 : f.value === p[0] }),
                    el('b', { text: p[1] }), p[2] ? el('span', { text: p[2] }) : null,
                ]));
            });
            const all = function () { return [].slice.call(box.querySelectorAll('input')); };
            return {
                node: box,
                read: function () { const c = all().filter(function (i) { return i.checked; })[0]; return c ? c.value : ''; },
                write: function (v) { all().forEach(function (i) { i.checked = i.value === v; }); },
            };
        }
        if (type === 'check') {
            const c = el('input', { type: 'checkbox', id: uid, checked: !!f.value });
            return { node: c, inline: true, read: function () { return c.checked; }, write: function (v) { c.checked = !!v; } };
        }
        if (type === 'rows') {
            const list = el('div', { class: 'rows' });
            const made = [];
            const addRow = function (vals) {
                const parts = f.cols.map(function (c, i) {
                    const id = uid + '-' + made.length + '-' + i + '-' + Math.random().toString(36).slice(2, 6);
                    const ctl = control(c, id);
                    if (vals && vals[c.id] !== undefined) ctl.write(vals[c.id]);
                    return { col: c, ctl: ctl, node: el('div', { class: 'field small' }, [el('label', { for: id, text: c.label }), ctl.node]) };
                });
                const row = { parts: parts, node: null };
                row.node = el('div', { class: 'row' }, parts.map(function (p) { return p.node; }).concat([
                    el('button', { class: 'drop-row', type: 'button', 'aria-label': 'Remove this one', text: 'Remove', on: { click: function () { row.node.remove(); made.splice(made.indexOf(row), 1); } } }),
                ]));
                made.push(row); list.appendChild(row.node);
                return row;
            };
            const start = Math.max(1, f.start || 1);
            for (let i = 0; i < start; i++) addRow((f.value || [])[i]);
            const wrap = el('div', {}, [list, btn(f.add || 'Add another', function () { const r = addRow(); const first = r.node.querySelector('input,textarea,select'); if (first) first.focus(); }, true)]);
            return {
                node: wrap,
                read: function () {
                    return made.map(function (r) {
                        const o = {}; let any = false;
                        r.parts.forEach(function (p) { o[p.col.id] = p.ctl.read(); if (o[p.col.id] !== '' && o[p.col.id] !== false && p.col.type !== 'pick') any = true; });
                        return any ? o : null;
                    }).filter(Boolean);
                },
                write: function (v) { made.slice().forEach(function (r) { r.node.remove(); }); made.length = 0; (Array.isArray(v) && v.length ? v : [undefined]).forEach(addRow); },
            };
        }
        const i = el('input', { id: uid, type: type, placeholder: f.placeholder, min: f.min, max: f.max, step: f.step, inputmode: type === 'number' ? 'decimal' : null, autocomplete: 'off' });
        if (f.value !== undefined) i.value = f.value;
        return { node: i, read: function () { return i.value.trim(); }, write: function (v) { i.value = typeof v === 'string' || typeof v === 'number' ? v : ''; } };
    }

    /**
     * Builds a set of fields. Returns { node, read(), write(values), missing(), fromDesk, deskPatch() }.
     * A field with  desk: 'name'  arrives filled in from the person's desk.
     */
    function fields(list) {
        const made = {}, fromDesk = [];
        const node = el('div', { class: 'fields' });
        list.forEach(function (f) {
            const uid = 'f-' + f.id;
            const ctl = control(f, uid);
            made[f.id] = { f: f, ctl: ctl };
            if (f.desk && (f.value === undefined || f.value === '')) {
                const known = deskValue(f.desk);
                if (known) { ctl.write(known); fromDesk.push(f.id); }
            }
            const label = el('label', { for: ctl.inline || f.type === 'choice' || f.type === 'rows' ? null : uid, id: uid + '-label', text: f.label });
            made[f.id].node = node.appendChild(ctl.inline
                ? el('div', { class: 'field tick' }, [ctl.node, el('label', { for: uid, text: f.label })])
                : el('div', { class: 'field' }, [label, f.hint ? el('p', { class: 'hint', text: f.hint }) : null, ctl.node]));
        });
        // What the desk already knew is folded into one line at the end, so the form shows only what is new this time.
        if (fromDesk.length) {
            const inner = el('div', { class: 'fields' }, fromDesk.map(function (id) { return made[id].node; }));
            const line = function () { return WORDS.deskFrom + fromDesk.map(function (id) { return made[id].ctl.read(); }).filter(Boolean).join(', ') + '. '; };
            const said = el('span', { text: line() });
            inner.addEventListener('input', function () { said.textContent = line(); });
            node.appendChild(el('details', { class: 'from-desk' }, [
                el('summary', {}, [said, el('span', { class: 'change', text: WORDS.deskChange })]),
                inner,
                el('p', { class: 'hint' }, ['These edits apply to this session.']),
            ]));
        }
        return {
            node: node,
            read: function () { const v = {}; for (const id in made) v[id] = made[id].ctl.read(); return v; },
            write: function (v) { for (const id in made) if (v && typeof v === 'object' && v[id] !== undefined && v[id] !== null) made[id].ctl.write(v[id]); },
            missing: function () {
                for (const id in made) {
                    const x = made[id].ctl.read();
                    if (made[id].f.need && (x === '' || (Array.isArray(x) && !x.length))) return made[id];
                }
                return null;
            },
            fromDesk: fromDesk,
            /** The details typed here that the desk does not have yet, ready for deskSet(). */
            deskPatch: function () {
                const out = {};
                for (const id in made) {
                    const tag = made[id].f.desk;
                    if (!tag) continue;
                    const v = made[id].ctl.read();
                    if (typeof v === 'string' && v && v !== deskValue(tag)) out[tag.split('|')[0]] = v;
                }
                return out;
            },
        };
    }

    // ------------------------------------------------------------
    // THE FINISHED TEXT: the one light thing on the page
    // ------------------------------------------------------------
    /**
     * Shows text the person can still edit, with Copy, Save, Print and Share.
     * opts: { title, by, file, did, minutes, speak, translate, extra: [nodes], note }
     * Returns { panel, text() }.
     */
    function paper(text, opts) {
        const o = opts || {};
        const old = doc.getElementById('paper');
        if (old) old.remove();
        const lines = String(text).split('\n').length;
        const area = el('textarea', { class: 'paper', rows: Math.min(24, Math.max(6, lines + 1)), 'aria-label': o.title || 'The finished text' });
        area.value = text;
        const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const done = function (msg) { say(status, msg); return finish({ did: o.did, by: o.by, minutes: o.minutes }); };
        const acts = el('div', { class: 'actions' }, [
            btn('Copy', async function () { done((await copy(area.value)) ? 'Copied.' : 'Select the text and copy it by hand.'); }),
            btn('Save as a file', function () { done(saveText((o.file || me.id || 'darby-tools') + '.txt', area.value) ? 'Saved to your device.' : ''); }, true),
            btn('Print', function () { print(area.value); done(''); }, true),
            global.navigator.share ? btn('Share', async function () { const r = await share(area.value); done(r === 'shared' ? 'Shared.' : ''); }, true) : null,
            btn('Done', function () { const last = done(''); if (last && last.scrollIntoView) last.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, true),
        ]);
        const kids = [o.note ? el('p', { class: 'status', text: o.note }) : null, area, acts];
        if (o.speak && AI && AI.hasVoice()) {
            let reading = null;
            const b = btn('Read it aloud', function () {
                if (reading) { reading.stop(); return; }
                reading = AI.speak(area.value, { rate: 0.95, onEnd: function () { reading = null; b.textContent = 'Read it aloud'; } });
                if (!reading) { say(status, NO_VOICE); return; }
                b.textContent = 'Stop reading';
                lastBy = lastBy || (o.by === 'device-ai' ? null : 'voice');
            }, true);
            acts.appendChild(b);
        }
        if (o.translate && AI && AI.hasTranslator()) kids.push(translateBar(area, status));
        (o.extra || []).forEach(function (n) { if (n) kids.push(n); });
        kids.push(status);
        const p = panel(o.title || 'Here it is', kids, { id: 'paper' });
        area.style.height = Math.min(1400, area.scrollHeight + 4) + 'px';        // show the whole text, not a small window onto it
        p.querySelector('h2').setAttribute('tabindex', '-1');
        p.querySelector('h2').focus({ preventScroll: true });
        p.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return { panel: p, text: function () { return area.value; }, set: function (t) { area.value = t; } };
    }

    function translateBar(area, status) {
        const pick = el('select', { 'aria-label': 'Language' }, AI.LANGS.filter(function (l) { return l[0] !== 'en'; }).map(function (l) { return el('option', { value: l[0], text: l[1] }); }));
        const go = btn('Put it in this language', async function () {
            go.disabled = true;
            say(status, 'Translating on this device.');
            try {
                const from = (await AI.detect(area.value)) || 'en';
                const state = await AI.canTranslate(from, pick.value);
                if (state === 'no') { say(status, 'This browser cannot translate that pair of languages on the device.', true); return; }
                area.value = await AI.translate(area.value, from, pick.value, function (p) { say(status, 'Getting the language ready: ' + Math.round(p * 100) + '%.'); });
                say(status, 'Translated on this device by AI. Have a speaker of the language check it before it matters.');
                lastBy = 'device-ai';
            } catch (e) { say(status, 'The translation did not work on this device.', true); }
            finally { go.disabled = false; }
        }, true);
        return el('div', { class: 'actions' }, [pick, go]);
    }

    const NO_VOICE = 'This device has no voice of its own that a web page may use, so the words stay on the screen.';
    const NO_LISTEN = 'This browser cannot turn speech into text on the device itself, so this page will not listen here. It works today in Chrome or Edge on a computer. On a phone, the microphone key on your keyboard types as you talk, into any box on this page.';

    /**
     * Speech to text, on the device or not at all. opts: { label, stopLabel, lang, onText(done, unfinished), onState(listening), track() }
     * `track` may return an audio track to listen to in place of the microphone.
     * Returns { node, stop(), ready() }. On a device that cannot do it, the node says so plainly.
     */
    function listener(opts) {
        const o = opts || {}, lang = o.lang || global.navigator.language || 'en-US';
        const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const label = o.label || 'Start listening';
        // 'unasked' until the person presses the button: the browser is only asked about listening then
        let session = null, state = 'unasked';
        const none = function (words) { state = 'no'; b.hidden = true; say(status, words); if (o.onNo) o.onNo(); };
        const b = btn(label, async function () {
            if (session) { session.stop(); return; }
            if (state === 'unasked') {
                state = await AI.canListen(lang);
                if (state === 'no') { none(NO_LISTEN); return; }
            }
            if (state === 'download') {
                say(status, 'Your browser is fetching its own speech pack for this language. This happens once, and after it the listening happens on this device.');
                if (!(await AI.prepareListening(lang))) { say(status, 'The speech pack could not be fetched just now.', true); return; }
                state = 'ready';
            }
            try {
                const track = o.track ? await o.track() : null;
                session = AI.listen({ lang: lang, track: track, onText: o.onText, onEnd: function (why) {
                    session = null; b.textContent = label;
                    say(status, why === 'stopped' ? '' : 'Listening stopped: ' + why + '.', why !== 'stopped');
                    if (o.onState) o.onState(false);
                } });
            } catch (e) { say(status, (e && e.plain) || 'Listening could not start on this device.', true); return; }
            b.textContent = o.stopLabel || 'Stop listening';
            say(status, 'Listening on this device. Nothing you say is sent anywhere.');
            if (o.onState) o.onState(true);
        }, o.quiet);
        if (PREVIEW) none('Listening' + OFF);
        else if (!AI.mayListen()) none(NO_LISTEN);
        return { node: el('div', {}, [el('div', { class: 'actions' }, [b]), status]), stop: function () { if (session) session.stop(); }, ready: function () { return state; } };
    }

    // ------------------------------------------------------------
    // THE LAST SCREEN: names what the tool did, shows the minutes, opens the hour
    // ------------------------------------------------------------
    let lastBy = null;
    function hourTools(n) {
        const pool = SITE.tools.filter(function (t) { return t.hour && t.id !== me.id; });
        const seed = new Date().getDate() + me.id.length;
        const out = [];
        for (let i = 0; i < pool.length && out.length < n; i++) out.push(pool[(seed + i * 7) % pool.length]);
        return out.filter(function (t, i) { return out.indexOf(t) === i; });
    }

    /** opts: { did, by, minutes, kind: 'time' | 'hour' }. Safe to call more than once. */
    function finish(opts) {
        const o = opts || {};
        const did=o.did || (def && def.did) || 'Done.';
        const old=doc.getElementById('last');
        if(old)old.remove();
        const kids=[el('p',{text:'Review any outputs you want to keep before leaving the page.'})];
        const p = panel(did, kids, { id: 'last', cls: 'last' });
        p.setAttribute('aria-label', 'What you just did');
        return p;
    }

    // ------------------------------------------------------------
    // A FILL-IN TOOL
    //   def: { ask, fields, go, write(v, H), prompt(v, H), sample, did, minutes, by, outTitle, file,
    //          speak, translate, keep, keepWord, after(v, out, kit), notes }
    //   keep: true offers to keep every answer on the device. keep: ['welcome', 'order'] offers to keep only
    //   the answers that stay the same from one week to the next. keepWord is what that button says.
    //   write() returns the finished text. prompt() returns what to ask an AI.
    //   When the browser has its own AI and the tool has a prompt, the AI can do the writing.
    // ------------------------------------------------------------
    const SYSTEM = 'You write short, plain, kind text for one ordinary person. Follow the request exactly. Use only the facts given. Do not add facts, names, dates or promises. No headings unless asked. No commentary before or after.';

    function mountForm(d) {
        const set = fields(d.fields);
        const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        let who = null;         // the "who writes it" choice, shown only when the device has its own AI
        const kept = d.keep ? Keep.get(me.id, {}) : null;
        if (kept) { try { set.write(kept); } catch (e) { set.write({}); } }      // kept by an older version of this tool: start from empty boxes

        async function run(mode) {
            const miss = set.missing();
            if (miss) {
                say(status, 'One thing is still needed: ' + miss.f.label, true);
                const fold = miss.node && miss.node.closest ? miss.node.closest('details') : null;
                if (fold) fold.open = true;
                const n = miss.ctl.node.querySelector ? (miss.ctl.node.querySelector('input,textarea,select') || miss.ctl.node) : miss.ctl.node;
                if (n.focus) n.focus();
                return;
            }
            const v = set.read();
            let text, by = d.by || 'form';
            lastBy = null;
            if (mode === 'own') {
                paper(d.prompt(v, H), { title: 'Give this to your AI assistant', by: 'own-ai', did: d.did, minutes: d.minutes, file: me.id + '-prompt',
                    note: 'Copy it, then paste it into the AI assistant you already use. Read what it gives back before you send it anywhere.' });
                return;
            }
            const useAi = d.prompt && who && who.read() === 'ai';
            if (useAi) {
                say(status, 'The AI on this device is writing.');
                try {
                    text = await AI.write(d.prompt(v, H), { system: d.system || SYSTEM, onProgress: function (p) { say(status, 'Your browser is fetching its AI model: ' + Math.round(p * 100) + '%. This happens once.'); } });
                    by = 'device-ai';
                } catch (e) { text = null; }
            }
            if (!text) {
                try { text = d.write(v, H); } catch (e) { say(status, 'Something in the form could not be read. Check the dates and numbers.', true); return; }
                if (useAi) say(status, 'The AI on this device did not answer, so the fill-in version was used.'); else say(status, '');
            } else say(status, '');
            const out = paper(text, { title: d.outTitle, by: by, did: d.did, minutes: d.minutes, file: d.file, speak: d.speak, translate: d.translate,
                note: by === 'device-ai' ? 'Written by the AI on this device. Read it and change anything that is not right.' : 'You can still change any word.' });
            if (d.after) d.after(v, out, api);
            if (d.keep) keepLine(out.panel, function () {
                const all = set.read();
                if (!Array.isArray(d.keep)) return all;
                const some = {};
                d.keep.forEach(function (id) { some[id] = all[id]; });
                return some;
            }, null, d.keepWord);
            deskLine(out.panel, set.deskPatch);
        }

        const acts = el('div', { class: 'actions' }, [btn(d.go || 'Write it', function () { run('go'); })]);
        if (d.prompt) acts.appendChild(btn('Get a prompt for my own AI', function () { run('own'); }, true));
        if (d.sample) acts.appendChild(btn('Show me an example', function () { set.write(d.sample); say(status, 'Example filled in. Change anything, then press the first button.'); }, true));
        const p = panel(d.ask || 'Fill this in', [set.node], { id: 'ask' });
        if (kept) p.insertBefore(keptNote(function () { Keep.erase(me.id); }), set.node);
        if (d.prompt && AI) {
            AI.canWrite().then(function (state) {
                if (state === 'no') return;
                who = control({ type: 'choice', value: state === 'ready' ? 'ai' : 'form', options: [
                    ['ai', 'The AI on this device', state === 'ready' ? 'Your browser has its own AI. Nothing you type leaves this device.' : 'Your browser can fetch its own AI model first. It is a large file and it is fetched once.'],
                    ['form', 'The fill-in version', 'No AI. The page puts your words into a plain form letter.'],
                ] }, 'who');
                p.insertBefore(el('div', { class: 'field' }, [el('label', { id: 'who-label', text: 'Who writes it?' }), who.node]), acts);
            });
        }
        p.appendChild(acts);
        p.appendChild(status);
        api._form = { set: set, run: run };      // for the page checks in test/
    }

    /** Under a result: one button that keeps the name and details just typed, for every tool. */
    function deskLine(into, getPatch) {
        const first = getPatch(), keys = Object.keys(first).filter(function (k) { return DESK_WORDS[k]; });
        if (!keys.length) return null;
        const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const b = btn(WORDS.deskKeep, function () {
            const ok = deskSet(getPatch());
            if (ok) b.disabled = true;
            say(status, ok ? (Keep.lasting() ? WORDS.deskKept : 'Kept until you close this window. This browser will not hold it longer.') : 'This device would not keep it.', !ok);
        }, true);
        const row = el('div', { class: 'desk-line' }, [
            el('p', { class: 'hint', text: 'So you do not type ' + H.join(keys.map(function (k) { return DESK_WORDS[k]; })) + ' again:' }),
            el('div', { class: 'actions' }, [b]), status,
        ]);
        into.appendChild(row);
        return row;
    }

    function keptNote(onErase) {
        const n = el('p', { class: 'status kept' }, ['Filled in from what this device kept for you. ']);
        n.appendChild(el('button', { class: 'link', type: 'button', text: 'Erase what was kept', on: { click: function () { onErase(); n.textContent = 'Erased from this device.'; } } }));
        return n;
    }
    /** Adds "Keep this on this device" under a result. getValue() returns what to keep. `word` is another label for the button: it must still say that it keeps. */
    function keepLine(into, getValue, key, word) {
        const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const k = key || me.id;
        into.appendChild(el('div', { class: 'actions' }, [btn(word || 'Keep this on this device', function () {
            const ok = Keep.set(k, getValue());
            say(status, ok ? (Keep.lasting() ? 'Kept on this device only. It will be filled in next time. Nothing was sent anywhere.' : 'Kept until you close this window. This browser will not hold it longer.') : 'This device would not keep it.', !ok);
        }, true), btn('Erase what was kept', function () { Keep.erase(k); say(status, 'Erased from this device.'); }, true)]));
        into.appendChild(status);
    }

    // ------------------------------------------------------------
    // THE MICROPHONE
    // ------------------------------------------------------------
    const MIC_PROBLEMS = {
        NotAllowedError: 'The browser was not allowed to use the microphone. Allow it for this page, then try again.',
        NotFoundError: 'No microphone was found. Connect one, then try again.',
        NotReadableError: 'Another app is using the microphone. Close it, then try again.',
    };
    function micProblem(e) { return MIC_PROBLEMS[e && e.name] || 'The microphone could not be opened. Check it, then try again.'; }

    /**
     * Records raw samples for the audio math (short recordings: a greeting, a sentence).
     * opts: { maxSec, signal, onLevel(dB), onTime(sec), onBlock(samples, rate), onFull(), onError(error) }.
     * Resolves to { stop() -> { channels, sampleRate } }. Abort and setup failures always release acquired tracks.
     */
    async function record(opts) {
        const o = opts || {};
        if (PREVIEW) throw new Error('The microphone' + OFF);
        if (!global.navigator.mediaDevices || !global.navigator.mediaDevices.getUserMedia) throw new Error('This browser cannot use a microphone here.');
        const Ctx = global.AudioContext || global.webkitAudioContext;
        if (typeof Ctx !== 'function') throw new Error('This browser cannot measure microphone samples.');
        const seconds = o.maxSec === undefined ? 120 : Number(o.maxSec);
        if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('Recording duration must be a positive number.');
        const abortError = function () { const err = new Error('Microphone capture cancelled.'); err.name = 'AbortError'; return err; };
        if (o.signal && o.signal.aborted) throw abortError();
        let stream = null, ctx = null, node = null, src = null, mute = null, deadline = null, fs = 0, max = 0;
        const ended = [];
        const blocks = []; let total = 0, stopped = false;
        const release = function () {
            stopped = true;
            if (deadline !== null) { clearTimeout(deadline); deadline = null; }
            if (o.signal) o.signal.removeEventListener('abort', release);
            ended.splice(0).forEach(function (item) { if (item.track.removeEventListener) item.track.removeEventListener('ended', item.listener); });
            [node, src, mute].forEach(function (item) { try { if (item && item.disconnect) item.disconnect(); } catch (_) {} });
            if (stream) { const acquired = stream; stream = null; acquired.getTracks().forEach(function (t) { try { t.stop(); } catch (_) {} }); }
            if (ctx) { const opened = ctx; ctx = null; try { if (opened.close) Promise.resolve(opened.close()).catch(function () {}); } catch (_) {} }
        };
        const fail = function (message) { release(); if (o.onError) { try { o.onError(new Error(message)); } catch (_) {} } };
        const ensureActive = function () { if (stopped || (o.signal && o.signal.aborted)) { release(); throw abortError(); } };
        if (o.signal) o.signal.addEventListener('abort', release, { once: true });
        const push = function (b) {
            if (stopped) return;
            const remaining = max - total;
            if (remaining <= 0) { release(); return; }
            if (b.length > remaining) b = b.slice(0, remaining);
            blocks.push(b); total += b.length;
            try {
                if (o.onBlock) o.onBlock(b, fs);
                if (o.onLevel) { let m = 0; for (let i = 0; i < b.length; i++) { const a = b[i] < 0 ? -b[i] : b[i]; if (a > m) m = a; } o.onLevel(m > 0 ? 20 * Math.log10(m) : -90); }
                if (o.onTime) o.onTime(total / fs);
                if (total >= max) {
                    release();
                    if (o.onFull) { const f = o.onFull; o.onFull = null; f(); }
                }
            } catch (_) { fail('The microphone measurement could not finish. Please try again.'); }
        };
        try {
            try { stream = await global.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } }); }
            catch (e) { if (o.signal && o.signal.aborted) throw abortError(); throw new Error(micProblem(e)); }
            ensureActive();
            ctx = new Ctx();
            const opened = ctx;
            if (opened.state === 'suspended') await opened.resume();
            ensureActive();
            fs = opened.sampleRate;
            if (!Number.isFinite(fs) || fs <= 0) throw new Error('The microphone returned an invalid sample rate.');
            max = Math.max(1, Math.round(seconds * fs));
            src = opened.createMediaStreamSource(stream); mute = opened.createGain();
            mute.gain.value = 0; mute.connect(opened.destination);
            try {
                await opened.audioWorklet.addModule(BASE + 'capture-worklet.js');
                ensureActive();
                node = new AudioWorkletNode(opened, 'darby-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
                node.port.onmessage = function (e) { push(e.data); };
            } catch (e) {
                ensureActive();
                node = opened.createScriptProcessor(4096, 1, 1);
                node.onaudioprocess = function (ev) { push(new Float32Array(ev.inputBuffer.getChannelData(0))); };
            }
            ensureActive();
            src.connect(node); node.connect(mute);
            stream.getTracks().forEach(function (track) {
                if (!track.addEventListener) return;
                const listener = function () { if (!stopped) fail('The microphone disconnected before the measurement finished.'); };
                track.addEventListener('ended', listener, { once: true }); ended.push({ track: track, listener: listener });
            });
            deadline = setTimeout(function () { if (!stopped) fail('Microphone capture stalled. Keep this tab visible and try again.'); }, Math.ceil(seconds * 1000) + 5000);
        } catch (e) {
            release();
            throw e;
        }
        return {
            sampleRate: fs,
            stop: function () {
                release();
                const n = Math.min(total, max), out = new Float32Array(n);
                let off = 0;
                for (const b of blocks) { if (off >= n) break; const take = Math.min(b.length, n - off); out.set(take === b.length ? b : b.subarray(0, take), off); off += take; }
                return { channels: [out], sampleRate: fs };
            },
        };
    }

    /**
     * Records a long take (a walk, an interview) as a compressed file, so it fits on a phone.
     * Resolves to { stop() -> Promise<{ blob, ext }> }.
     */
    async function recordLong() {
        if (PREVIEW) throw new Error('The microphone' + OFF);
        if (!global.MediaRecorder || !global.navigator.mediaDevices) throw new Error('This browser cannot record here.');
        let stream;
        try { stream = await global.navigator.mediaDevices.getUserMedia({ audio: true }); }
        catch (e) { throw new Error(micProblem(e)); }
        const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].filter(function (t) { return global.MediaRecorder.isTypeSupported(t); })[0] || '';
        const rec = type ? new global.MediaRecorder(stream, { mimeType: type }) : new global.MediaRecorder(stream);
        const parts = [];
        rec.ondataavailable = function (e) { if (e.data && e.data.size) parts.push(e.data); };
        rec.start(1000);
        return {
            stop: function () {
                return new Promise(function (resolve) {
                    rec.onstop = function () {
                        stream.getTracks().forEach(function (t) { t.stop(); });
                        const mime = rec.mimeType || type || 'audio/webm';
                        resolve({ blob: new Blob(parts, { type: mime }), ext: /mp4/.test(mime) ? 'm4a' : (/ogg/.test(mime) ? 'ogg' : 'webm') });
                    };
                    rec.stop();
                });
            },
        };
    }

    // ------------------------------------------------------------
    // AUDIO TOOLS: choose or record, do one job, hand back a WAV
    // The sound itself is handled by audio-core.js through audio-jobs.js. Nothing here changes a sample.
    // ------------------------------------------------------------
    let jobsRunner = null;
    function jobs() { return jobsRunner || (jobsRunner = Shell.startJobs(BASE + 'audio-worker.js')); }

    /**
     * The "Choose a recording" panel. opts: { title, button, record: seconds or 0, onLoaded(info, name) }.
     * Returns { panel, feed(decoded, name), status }.
     */
    function pickAudio(opts) {
        const o = opts || {};
        const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const input = el('input', { type: 'file', id: 'file', accept: 'audio/*' });
        const drop = el('div', { class: 'drop' }, [el('label', { class: 'btn', for: 'file', text: o.button || 'Choose a file' }), input,
            el('p', { class: 'hint', text: 'Or drop it here. WAV, MP3, M4A, FLAC or OGG, up to ' + Shell.limitText() + '.' })]);
        const kids = [drop];
        async function feed(decoded, name) {
            const info = await Shell.loadInto(jobs(), decoded);
            say(status, name + ', ' + Shell.spoken(info.durationSec) + '.');
            await o.onLoaded(info, name);
        }
        async function take(file) {
            say(status, 'Reading ' + file.name + '.');
            try { await feed(await Shell.decodeFile(file), file.name); } catch (e) { say(status, Shell.explain(e), true); }
        }
        if (o.record) {
            let rec = null;
            const b = btn('Or record it now', async function () {
                if (rec) {
                    const taken = rec.stop(); rec = null; b.textContent = 'Or record it now';
                    try { await feed(taken, 'My recording'); } catch (e) { say(status, Shell.explain(e), true); }
                    return;
                }
                try {
                    rec = await record({ maxSec: o.record, onTime: function (t) { if (rec) say(status, 'Recording: ' + Shell.clock(t) + ' of ' + Shell.clock(o.record) + '.'); }, onFull: function () { b.click(); } });
                    b.textContent = 'Stop recording';
                } catch (e) { say(status, e.message, true); }
            }, true);
            kids.push(el('div', { class: 'actions' }, [b]));
            api._recordButton = b;
        }
        kids.push(status);
        const p = panel(o.title || 'Choose a recording', kids, { id: 'pick' });
        Shell.wireDrop(drop, input, take);
        return { panel: p, feed: feed, status: status };
    }

    /** A finished recording: a player and a Save button. */
    function wavResult(chunks, name) {
        const url = Shell.wavBlobUrl(chunks);
        return el('div', { class: 'wav' }, [el('audio', { controls: true, src: url }), el('div', { class: 'actions' }, [
            PREVIEW ? btn('Save the file', function () { refuse('Saving a file'); }) : el('a', { class: 'btn', href: url, download: fileName(name), text: 'Save the file' })])]);
    }

    /**
     * A whole audio tool in one call. opts:
     *   record            seconds a person may record instead of choosing a file (0 or missing: files only)
     *   loaded(ctx)       optional: nodes to show once the recording is read (a measurement, say)
     *   fields(ctx)       optional: the choices to offer
     *   go, working       the button, and what to say while it runs
     *   run(values, ctx, onProgress) -> { title, say: [sentences], wav, suffix, extra: [nodes] }
     *   keeps             true when the job leaves the recording loaded, so it can run again
     */
    function audioFlow(o) {
        const ctx = { jobs: jobs(), info: null, name: 'recording' };
        const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const bar = el('div', { class: 'progress', hidden: true }, [el('i')]);
        let set = null, options = null;
        const clear = function (id) { const n = doc.getElementById(id); if (n) n.remove(); };
        const pick = pickAudio({ title: o.pickTitle, button: o.pickButton, record: o.record, onLoaded: async function (info, name) {
            ctx.info = info; ctx.name = name;
            clear('options'); clear('result'); clear('last');
            const kids = [];
            if (o.loaded) [].concat((await o.loaded(ctx)) || []).forEach(function (n) { kids.push(n); });
            set = o.fields ? fields(o.fields(ctx)) : null;
            if (set) kids.push(set.node);
            kids.push(el('div', { class: 'actions' }, [btn(o.go, run)]), bar, status);
            say(status, '');
            options = panel(o.optionsTitle || 'Ready', kids, { id: 'options' });
        } });
        async function run() {
            say(status, o.working || 'Working.');
            bar.hidden = false; bar.firstChild.style.width = '4%';
            let r;
            try { r = await o.run(set ? set.read() : {}, ctx, function (p) { bar.firstChild.style.width = Math.round(Math.max(0.04, p) * 100) + '%'; }); }
            catch (e) { bar.hidden = true; say(status, (o.explain && o.explain(e)) || Shell.explain(e), true); return null; }
            bar.hidden = true; say(status, '');
            clear('result');
            const kids = (r.say || []).map(function (t) { return el('p', { text: t }); });
            if (r.wav) kids.push(wavResult(r.wav, Shell.baseName(ctx.name) + ' (' + (r.suffix || 'done') + ').wav'), el('p', { class: 'status', text: 'The saved file is a 16-bit WAV. Your original is untouched.' }));
            (r.extra || []).forEach(function (n) { if (n) kids.push(n); });
            const out = panel(r.title || 'Done', kids, { id: 'result' });
            if (!o.keeps && options) { options.remove(); options = null; say(pick.status, 'To run it again, choose the recording again.'); }
            out.scrollIntoView({ behavior: 'smooth', block: 'start' });
            if (r.wav || r.finish) finish({ did: r.did, by: r.by || 'math' });
            return r;
        }
        api._audio = { ctx: ctx, run: run, feed: pick.feed, values: function (v) { if (set) set.write(v); } };
        return ctx;
    }

    /** For the page checks: a made-up recording of someone talking in bursts, with optional hum and hiss. */
    function testTalk(sec, opts) {
        const o = opts || {}, fs = 48000, n = Math.round(sec * fs), x = new Float32Array(n);
        let seed = 7;
        for (let i = 0; i < n; i++) {
            const t = i / fs, on = (t % 1.6) < 1.1 && t > 0.8 && t < sec - 0.8;
            let v = 0;
            if (on) for (let h = 1; h <= 4; h++) v += Math.sin(2 * Math.PI * 190 * h * t) * (o.level || 0.12) / h;
            if (o.hum) v += 0.02 * Math.sin(2 * Math.PI * 60 * t);
            seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
            x[i] = v + ((seed >>> 0) / 4294967296 - 0.5) * (o.hiss === undefined ? 0.0006 : o.hiss);
        }
        return { channels: [x], sampleRate: fs };
    }
    /** For the page checks: reads a WAV this page just made back into samples. */
    function readWav(chunks) {
        let total = 0;
        chunks.forEach(function (c) { total += c.byteLength; });
        const all = new Uint8Array(total);
        let off = 0;
        chunks.forEach(function (c) { all.set(new Uint8Array(c), off); off += c.byteLength; });
        return global.DarbyAudio.decodeWav(all.buffer);
    }

    /**
     * The camera, shown to the person and to nobody else. Nothing is recorded and nothing is sent.
     * Resolves to { video, stop(), light() }. light() says how bright the picture is, from 0 (black) to 255 (white),
     * for the whole picture, its middle and its edges, or null before the first picture arrives.
     */
    const CAM_PROBLEMS = {
        NotAllowedError: 'The browser was not allowed to use the camera. Allow it for this page, then try again.',
        NotFoundError: 'No camera was found on this device.',
        NotReadableError: 'Another app is using the camera. Close it, then try again.',
    };
    async function camera() {
        if (PREVIEW) throw new Error('The camera' + OFF);
        if (!global.navigator.mediaDevices || !global.navigator.mediaDevices.getUserMedia) throw new Error('This browser cannot use a camera here.');
        let stream;
        try { stream = await global.navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false }); }
        catch (e) { throw new Error(CAM_PROBLEMS[e && e.name] || 'The camera could not be opened. Check it, then try again.'); }
        const video = el('video', { class: 'look', playsinline: true, autoplay: true, 'aria-label': 'What your camera sees. Only you can see this.' });
        video.muted = true;
        video.srcObject = stream;
        try { await video.play(); } catch (e) { /* it starts when the browser allows */ }
        const W = 32, Hh = 24, c = doc.createElement('canvas');
        c.width = W; c.height = Hh;
        const g = c.getContext('2d', { willReadFrequently: true });
        return {
            video: video,
            stop: function () { stream.getTracks().forEach(function (t) { t.stop(); }); video.srcObject = null; },
            light: function () {
                if (!video.videoWidth) return null;
                g.drawImage(video, 0, 0, W, Hh);
                const d = g.getImageData(0, 0, W, Hh).data;
                let all = 0, mid = 0, midN = 0;
                for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
                    const i = (y * W + x) * 4, v = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
                    all += v;
                    if (x >= W / 4 && x < W * 3 / 4 && y >= Hh / 4 && y < Hh * 3 / 4) { mid += v; midN++; }
                }
                const n = W * Hh;
                return { all: all / n, middle: mid / midN, edges: (all - mid) / (n - midN) };
            },
        };
    }

    /**
     * The phone's motion sensor. onMove(strength) gets how hard the phone is moving right now,
     * in metres per second squared with gravity taken out (0 is perfectly still).
     * Resolves to { stop() }. Throws a plain sentence when there is no sensor or it was refused.
     */
    async function motion(onMove) {
        const DM = global.DeviceMotionEvent;
        if (PREVIEW) throw new Error('The motion sensor' + OFF);
        if (!DM) throw new Error('This device has no motion sensor. Open this page on a phone.');
        if (typeof DM.requestPermission === 'function') {
            let answer = 'denied';
            try { answer = await DM.requestPermission(); } catch (e) { answer = 'denied'; }
            if (answer !== 'granted') throw new Error('The phone did not allow this page to feel its motion. Allow "Motion and Orientation" for this page, then try again.');
        }
        let heard = false;
        const on = function (e) {
            const a = e.acceleration && e.acceleration.x !== null ? e.acceleration : null, g = e.accelerationIncludingGravity;
            if (a) { heard = true; onMove(Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z)); }
            else if (g && g.x !== null) { heard = true; onMove(Math.abs(Math.sqrt(g.x * g.x + g.y * g.y + g.z * g.z) - 9.81)); }
        };
        global.addEventListener('devicemotion', on);
        await new Promise(function (r) { setTimeout(r, 700); });
        if (!heard) { global.removeEventListener('devicemotion', on); throw new Error('No motion was felt. This works on a phone, held in your hand.'); }
        return { stop: function () { global.removeEventListener('devicemotion', on); } };
    }

    /** Keeps the screen awake while a timer or a reading runs, where the browser allows it. */
    async function stayAwake() {
        try { if (global.navigator.wakeLock) return await global.navigator.wakeLock.request('screen'); } catch (e) { /* not allowed: carry on */ }
        return null;
    }

    // ------------------------------------------------------------
    // starting a tool
    // ------------------------------------------------------------
    function notes(list) {
        const box = doc.getElementById('notes');
        if (!box || !list || !list.length) return;
        box.querySelector('dl').replaceChildren.apply(box.querySelector('dl'), list.map(function (n) {
            return el('div', {}, [el('dt', { text: n[0] }), el('dd', { text: n[1] })]);
        }));
        box.hidden = false;
        seeAlso(box);
    }

    /** "See also": the other tools for the same person, in the order the site lists them. Fixed links, nothing guessed. */
    function seeAlso(box) {
        const old = box.querySelector('.see-also');
        if (old) old.remove();
        if (!me.id) return;
        const others = SITE.tools.filter(function (t) { return t.id !== me.id; });
        let near = others.filter(function (t) { return me.for && t.for === me.for; });
        if (near.length < 3) near = near.concat(others.filter(function (t) { return near.indexOf(t) < 0 && t.shelf === me.shelf; }));
        near = near.slice(0, 6);
        if (!near.length) return;
        box.appendChild(el('div', { class: 'see-also' }, [el('h3', { text: 'See also' }), el('ul', {}, near.map(function (t) {
            return el('li', {}, [el('a', { href: t.path, text: t.name })]);
        }).concat([el('li', {}, [el('a', { href: '../index.html', text: 'The index of every tool' })])]))]));
    }

    /**
     * A tool could not open. The usual cause is something this device kept for it that it can no longer read: kept
     * by an older version of the tool, or damaged. The person is told so, and is offered a way out in two steps:
     * erase what this tool kept, and, only if that was not it, erase everything kept on this device.
     * A blank page is never the answer. Nothing is erased until the person presses the button.
     */
    const SHARED_KEPT = { desk: 1, look: 1, 'hour-back': 1 };
    function couldNotOpen(error) {
        if (global.console && global.console.warn) global.console.warn('This tool could not open:', error);
        root.replaceChildren();
        const own = Keep.touched().filter(function (k) { return !SHARED_KEPT[k]; });
        const hash = String(global.location.hash || '');
        const step = PREVIEW ? 2 : (/^#fresh2$/.test(hash) ? 2 : (/^#fresh$/.test(hash) || !own.length ? 1 : 0));
        const again = function (mark) { global.location.hash = mark; global.location.reload(); };
        const kids = [];
        if (step === 0) {
            kids.push(el('p', { text: 'Something this device kept for this tool can no longer be read. That can happen after a tool has been changed. Erasing what this tool kept lets it start fresh. Your desk, your colors, your hour and your other tools stay as they are.' }));
            kids.push(el('div', { class: 'actions' }, [btn('Erase what this tool kept, and open it', function () { own.forEach(function (k) { Keep.erase(k); }); again('fresh'); })]));
        } else if (step === 1) {
            kids.push(el('p', { text: 'Something this device kept can no longer be read, and it is not what this one tool kept. It may be your desk, your colors or your hour. Erasing everything Darby Tools has kept on this device lets every tool start fresh.' }));
            kids.push(el('div', { class: 'actions' }, [btn('Clear all creator settings in this browser and start again', function () { Keep.keys().forEach(function (k) { Keep.erase(k); }); again('fresh2'); })]));
        } else {
            kids.push(el('p', { text: PREVIEW ? 'This tool could not open in this preview.' : 'This tool has a fault that erasing did not fix. Nothing more will be erased. The other tools still work.' }));
        }
        kids.push(el('div', { class: 'actions' }, [el('a', { class: 'btn quiet', href: '../index.html', text: 'See all the tools' })]));
        const p = panel('This tool could not open', kids, { id: 'couldNotOpen' });
        p.setAttribute('role', 'alert');
    }

    function start(d, mount) {
        def = d;
        const go = function () {
            root = doc.getElementById('tool');
            const id = doc.body.getAttribute('data-tool') || '';
            me = SITE.tools.filter(function (t) { return t.id === id; })[0] || { id: id, name: doc.title.split(' — ')[0], path: '/' + id + '/', shelf: '' };
            try { mount(root, api); }
            catch (e) { couldNotOpen(e); return; }
            notes(d.notes);
            // it opened after a fresh start: take the mark out of the address
            if (!PREVIEW && /^#fresh2?$/.test(String(global.location.hash || '')) && global.history && global.history.replaceState) global.history.replaceState(null, '', global.location.pathname + global.location.search);
        };
        if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', go); else go();
        global.DarbyTool = d;
    }

    const api = {
        WORDS: WORDS, H: H, site: SITE,
        me: function () { return me; },
        el: el, btn: btn, say: say, panel: panel, fields: fields, control: control,
        paper: paper, finish: finish, keepLine: keepLine, keptNote: keptNote,
        copy: copy, share: share, print: print, saveText: saveText, saveBlob: saveBlob, ics: ics,
        record: record, recordLong: recordLong, camera: camera, motion: motion, stayAwake: stayAwake, minutesText: minutesText,
        desk: desk, deskValue: deskValue, deskSet: deskSet, deskLine: deskLine, pinned: pinned, pin: pin,
        listener: listener, NO_VOICE: NO_VOICE, NO_LISTEN: NO_LISTEN,
        jobs: jobs, pickAudio: pickAudio, wavResult: wavResult, audioFlow: audioFlow, testTalk: testTalk, readWav: readWav,
        /** Any tool: { mount(root, kit), did, minutes, by, notes } */
        tool: function (d) { start(d, function (r, k) { d.mount(r, k); }); },
        /** A fill-in tool. */
        form: function (d) { start(d, function () { mountForm(d); }); },
    };
    global.DarbyKit = api;
})(typeof window !== 'undefined' ? window : globalThis);
