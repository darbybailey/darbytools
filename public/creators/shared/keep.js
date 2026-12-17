/*
 * Darby Tools keep.js
 * ------------------------------------------------------------
 * THE ONE PLACE A TOOL MAY KEEP ANYTHING ON THE DEVICE.
 *
 * Some tools are only useful if they remember: tomorrow's list has to be there in the
 * morning, and the minutes a person got back have to add up. This file is how they do it.
 *
 * Rules:
 *   - Nothing is kept until the person presses a button that says it will be kept.
 *   - What is kept sits in this browser, on this device, under names that start "darby:".
 *   - Kept preferences can be cleared with the browser’s site-data controls.
 *   - Nothing here is ever sent anywhere. There is no network call in this file.
 *
 * No other file in suite/ may touch the browser's storage. `npm test` fails if one does.
 */
(function (global) {
    'use strict';
    const PRE = 'darby:creator:';
    let store = null;
    const mem = {};           // stands in when the browser refuses storage (a private window). Lasts until the tab closes.

    function probe(s) {
        try { const k = PRE + '__probe'; s.setItem(k, '1'); s.removeItem(k); return true; } catch (e) { return false; }
    }
    try { if (global.localStorage && probe(global.localStorage)) store = global.localStorage; } catch (e) { store = null; }

    function raw(key) {
        if (store) { try { return store.getItem(PRE + key); } catch (e) { return null; } }
        return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : null;
    }

    // What was kept may have been kept by an older version of a tool, or be damaged. A tool says what it expects
    // by the starting value it passes to get(). A kept value of another kind is answered with that starting value,
    // a list loses its empty places, and a part that is missing is filled in. So a tool never opens on something it cannot read.
    const kind = function (v) { return v === null ? 'nothing' : Array.isArray(v) ? 'list' : typeof v; };
    function fit(v, like) {
        if (like === undefined || like === null) return v;             // the tool said nothing about the shape
        if (kind(v) !== kind(like)) return like;
        if (kind(like) === 'list') return v.filter(function (x) { return x !== null && x !== undefined; });
        if (kind(like) === 'object') {
            for (const k in like) if (Object.prototype.hasOwnProperty.call(like, k)) v[k] = Object.prototype.hasOwnProperty.call(v, k) ? fit(v[k], like[k]) : like[k];
        }
        return v;
    }
    const read = Object.create(null);       // every key this page has asked for, so a tool that cannot open can be started fresh

    const api = {
        /** True when what is kept will still be there after the browser is closed. */
        lasting: function () { return !!store; },

        /** What was kept under a key. `fallback` is the starting value, and also says what shape the tool expects (see fit). */
        get: function (key, fallback) {
            read[key] = true;
            const text = raw(key);
            if (text === null || text === undefined) return fallback;
            let v;
            try { v = JSON.parse(text); } catch (e) { return fallback; }
            return fit(v, fallback);
        },

        /** The keys this page has asked for since it opened. */
        touched: function () { return Object.keys(read).sort(); },

        /** Returns false when the device has no room or refuses. */
        set: function (key, value) {
            const text = JSON.stringify(value);
            if (store) { try { store.setItem(PRE + key, text); return true; } catch (e) { return false; } }
            mem[key] = text;
            return true;
        },

        erase: function (key) {
            if (store) { try { store.removeItem(PRE + key); } catch (e) { /* nothing to erase */ } }
            delete mem[key];
        },

        /** Every key a Darby tool has kept on this device. */
        keys: function () {
            const out = [];
            if (store) {
                try {
                    for (let i = 0; i < store.length; i++) {
                        const k = store.key(i);
                        if (k && k.indexOf(PRE) === 0) out.push(k.slice(PRE.length));
                    }
                } catch (e) { /* treat as empty */ }
            } else {
                for (const k in mem) out.push(k);
            }
            return out.sort();
        },

        eraseAll: function () { api.keys().forEach(api.erase); },

        /** For tests: swap in another store with getItem, setItem, removeItem, key and length. */
        _use: function (s) { store = s; for (const k in mem) delete mem[k]; },
    };

    global.DarbyKeep = api;
    if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
