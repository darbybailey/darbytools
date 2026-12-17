// From Darby Tools kit.js by Pip Projects, Inc. Controls adapted to the local pilot.
"use strict";
const doc=document,root=doc.querySelector("#root");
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
    function panel(title, kids, opts) {
        const o = opts || {};
        const p = el('section', { class: 'panel' + (o.cls ? ' ' + o.cls : ''), id: o.id }, [title ? el('h2', { text: title }) : null].concat(kids || []));
        (o.into || root).appendChild(p);
        return p;
    }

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
            try { return new Intl.DateTimeFormat(undefined, short ? { month: 'short', day: 'numeric' } : { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(d); }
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
        lines: function () { return [].concat.apply([], arguments).filter(function (x) { return x !== null && x !== undefined && x !== false; }).join('\n'); },
    };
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
            const start = Math.max(1, f.start || 1, f.value?.length || 0);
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
