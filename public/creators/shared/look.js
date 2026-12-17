/*
 * Darby Tools look.js
 * ------------------------------------------------------------
 * THE COLOURS A PERSON CHOSE.
 *
 * One table of looks, one function that puts a look on the page, and the row of buttons
 * that lets a person choose. Every page loads this file in its <head>, straight after
 * keep.js, so the page is drawn in the chosen colours from its first moment.
 *
 * Rules:
 *   - A look gives every colour role its own value. The roles are described at the top of suite.css.
 *     The first look, Night, is what suite.css holds, and `npm test` checks that the two agree.
 *   - Every look must be readable: `npm test` measures the contrast of each one (test/look.test.mjs).
 *   - The choice is kept through keep.js, on the person's own device, and the buttons say so.
 *     Choosing Night keeps nothing, because Night is what the site opens in.
 *   - No network calls.
 *
 * The names of the looks and the words beside the buttons are Darby's to set: change them here only.
 */
(function (global) {
    'use strict';
    const doc = global.document, Keep = global.DarbyKeep;
    const KEY = 'look', FIRST = 'night';

    const WORDS = {
        title: 'Colors',
        ask: 'Pick the colors you like. Your pick is kept on this device, for every page.',
        group: 'Colors for this site',
        kept: function (name) { return name + '. Kept on this device, for every page.'; },
        untilClose: function (name) { return name + ', until you close this window. This browser will not hold it longer.'; },
        first: function (name) { return name + '. This is what the site opens in, so nothing needs keeping.'; },
    };

    const DARK = 'rgba(0, 0, 0, 0.8)';
    const LOOKS = [
        { id: 'night', name: 'Night', scheme: 'dark', colors: {
            'night': '#0b0e1c', 'deck': '#141a31', 'deck-2': '#1b2240', 'rail': '#2b3358', 'edge': '#6672ad',
            'paper': '#f3efe6', 'haze': '#a3a8c0', 'faint': '#7d83a3',
            'pollen': '#e7c94f', 'pollen-2': '#f1d768', 'on-pollen': '#17130a',
            'lilac': '#a99be0', 'flare': '#ff8f7a', 'focus': '#e7c94f',
            'sheet': '#f3efe6', 'sheet-ink': '#17130a', 'sheet-edge': 'transparent', 'shadow': DARK } },
        { id: 'morning', name: 'Morning', scheme: 'light', colors: {
            'night': '#f3efe6', 'deck': '#fbf8f1', 'deck-2': '#ffffff', 'rail': '#d9d2c2', 'edge': '#8c8672',
            'paper': '#171b33', 'haze': '#555a70', 'faint': '#7a7f93',
            'pollen': '#1f2a5c', 'pollen-2': '#2c3a7a', 'on-pollen': '#fbf8f1',
            'lilac': '#4631b0', 'flare': '#a8321a', 'focus': '#4631b0',
            'sheet': '#fffdf7', 'sheet-ink': '#17130a', 'sheet-edge': '#d9d2c2', 'shadow': 'rgba(60, 50, 30, 0.28)' } },
        { id: 'garden', name: 'Garden', scheme: 'dark', colors: {
            'night': '#0c1a13', 'deck': '#13261c', 'deck-2': '#1a3326', 'rail': '#2a4a39', 'edge': '#66927a',
            'paper': '#f2efe2', 'haze': '#a9b9a8', 'faint': '#7f927f',
            'pollen': '#f2b5c4', 'pollen-2': '#f7cdd7', 'on-pollen': '#2a0f17',
            'lilac': '#a6dcae', 'flare': '#ff9d85', 'focus': '#f2b5c4',
            'sheet': '#f3efe6', 'sheet-ink': '#17130a', 'sheet-edge': 'transparent', 'shadow': DARK } },
        { id: 'lake', name: 'Lake', scheme: 'light', colors: {
            'night': '#e9f0f2', 'deck': '#f6fafb', 'deck-2': '#ffffff', 'rail': '#c9d6da', 'edge': '#7b8f96',
            'paper': '#0f2430', 'haze': '#4a5f69', 'faint': '#71848c',
            'pollen': '#0d5a6b', 'pollen-2': '#12707f', 'on-pollen': '#f6fafb',
            'lilac': '#1a56a8', 'flare': '#a3311c', 'focus': '#1a56a8',
            'sheet': '#ffffff', 'sheet-ink': '#17130a', 'sheet-edge': '#c9d6da', 'shadow': 'rgba(20, 50, 60, 0.25)' } },
        { id: 'rose', name: 'Rose', scheme: 'dark', colors: {
            'night': '#1f0f1c', 'deck': '#2b1628', 'deck-2': '#371d33', 'rail': '#573352', 'edge': '#a2729b',
            'paper': '#f8edf0', 'haze': '#cdaec6', 'faint': '#a07f99',
            'pollen': '#f4a9bf', 'pollen-2': '#f9c4d3', 'on-pollen': '#2b0d18',
            'lilac': '#d7bdf7', 'flare': '#ffb199', 'focus': '#f4a9bf',
            'sheet': '#f8f0ea', 'sheet-ink': '#17130a', 'sheet-edge': 'transparent', 'shadow': DARK } },
        { id: 'mars', name: 'Mars', scheme: 'dark', colors: {
            'night': '#1c0f0b', 'deck': '#281611', 'deck-2': '#331d16', 'rail': '#553024', 'edge': '#a36a52',
            'paper': '#f6eadf', 'haze': '#c8a999', 'faint': '#9a7a6b',
            'pollen': '#f0a45b', 'pollen-2': '#f6bb80', 'on-pollen': '#24120a',
            'lilac': '#9fc6e8', 'flare': '#ffb199', 'focus': '#f0a45b',
            'sheet': '#f6eadf', 'sheet-ink': '#17130a', 'sheet-edge': 'transparent', 'shadow': DARK } },
        { id: 'contrast', name: 'High contrast', scheme: 'dark', colors: {
            'night': '#000000', 'deck': '#000000', 'deck-2': '#0f0f0f', 'rail': '#9a9a9a', 'edge': '#ffffff',
            'paper': '#ffffff', 'haze': '#d6d6d6', 'faint': '#b0b0b0',
            'pollen': '#ffe100', 'pollen-2': '#fff27a', 'on-pollen': '#000000',
            'lilac': '#8fd3ff', 'flare': '#ff9c8a', 'focus': '#ffe100',
            'sheet': '#ffffff', 'sheet-ink': '#000000', 'sheet-edge': '#ffffff', 'shadow': 'rgba(0, 0, 0, 0)' } },
    ];

    function byId(id) { for (let i = 0; i < LOOKS.length; i++) if (LOOKS[i].id === id) return LOOKS[i]; return null; }

    /** The look this device has kept, or the one the site opens in. */
    function current() {
        let id = null;
        try { id = Keep ? Keep.get(KEY, null) : null; } catch (e) { id = null; }
        return byId(id) ? id : FIRST;
    }

    let worn = FIRST;
    /** Puts a look on this page. Keeps nothing. */
    function wear(id) {
        const look = byId(id) || byId(FIRST);
        worn = look.id;
        if (!doc || !doc.documentElement) return look;
        const root = doc.documentElement, first = look.id === FIRST;
        for (const role in look.colors) {
            if (first) root.style.removeProperty('--' + role);      // Night is what the stylesheet already holds
            else root.style.setProperty('--' + role, look.colors[role]);
        }
        if (first) root.style.removeProperty('color-scheme'); else root.style.setProperty('color-scheme', look.scheme);
        root.setAttribute('data-look', look.id);
        const bar = doc.querySelector('meta[name="theme-color"]');
        if (bar) bar.setAttribute('content', look.colors.night);
        return look;
    }

    /** Puts a look on this page and keeps the choice on this device. Called only from the buttons below. */
    function choose(id) {
        const look = wear(id);
        let kept = true;
        if (look.id === FIRST) { if (Keep) Keep.erase(KEY); }
        else kept = Keep ? Keep.set(KEY, look.id) : false;
        if (doc && typeof global.CustomEvent === 'function') doc.dispatchEvent(new global.CustomEvent('darby:look', { detail: look.id }));
        return { look: look, kept: kept, lasting: !!(Keep && Keep.lasting()) };
    }

    function node(tag, cls, text) { const n = doc.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; }

    /** The row of buttons. Returns a node to put anywhere on a page. Several can sit on one page and stay in step. */
    function picker() {
        const box = node('div', 'looks-in');
        const row = node('div', 'look-row');
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', WORDS.group);
        const says = node('p', 'status', WORDS.ask);
        says.setAttribute('role', 'status');
        says.setAttribute('aria-live', 'polite');
        const chips = LOOKS.map(function (look) {
            const b = node('button', 'look-chip');
            b.type = 'button';
            b.setAttribute('data-look', look.id);
            const dot = node('i', 'dot');
            dot.setAttribute('aria-hidden', 'true');
            dot.style.background = 'radial-gradient(circle, ' + look.colors.pollen + ' 0 34%, ' + look.colors.night + ' 37% 100%)';
            dot.style.borderColor = look.colors.paper;
            b.appendChild(dot);
            b.appendChild(node('span', '', look.name));
            b.addEventListener('click', function () {
                const r = choose(look.id);
                says.textContent = look.id === FIRST ? WORDS.first(look.name) : (r.kept && r.lasting ? WORDS.kept(look.name) : WORDS.untilClose(look.name));
            });
            row.appendChild(b);
            return b;
        });
        const mark = function () { chips.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-look') === worn)); }); };
        doc.addEventListener('darby:look', mark);
        mark();
        box.appendChild(row);
        box.appendChild(says);
        return box;
    }

    /** Fills the place every page leaves for the colours, just above its footer. */
    function mount() {
        const slot = doc.getElementById('looks');
        if (!slot || slot.children.length) return;
        const h = node('h2', '', WORDS.title);
        h.id = 'looksTitle';
        slot.appendChild(h);
        slot.appendChild(picker());
    }

    const api = { LOOKS: LOOKS, WORDS: WORDS, FIRST: FIRST, current: current, wear: wear, choose: choose, picker: picker, mount: mount, worn: function () { return worn; } };
    global.DarbyLook = api;
    if (typeof module === 'object' && module.exports) module.exports = api;

    if (doc && doc.documentElement) {
        wear(current());
        if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mount); else mount();
    }
})(typeof window !== 'undefined' ? window : globalThis);
