/*
 * Darby Tools find.js
 * ------------------------------------------------------------
 * THE SEARCH BOX ON THE HOME PAGE.
 *
 * As a person types, the shelves below show only the tools that have the words. The
 * search itself is the one Boolean search in plan-core.js: every word must be found,
 * OR in capitals takes either, a minus sign leaves a word out, quotation marks keep
 * words exactly as typed, a star finds every word that starts that way. The word
 * still being typed counts as the start of a word. The same words always give the
 * same tools.
 *
 * No AI reads what is typed, nothing is guessed, nothing typed is kept, and there is
 * no network call. `npm test` fails if this file or the search ever uses AI.
 */
(function (global) {
    'use strict';
    const doc = global.document, Plan = global.DarbyPlan, SITE = global.DARBY_SITE;
    if (!doc || !Plan || !SITE) return;

    function start() {
        const form = doc.getElementById('find'), box = doc.getElementById('findBox'), says = doc.getElementById('findSays');
        if (!form || !box || !says) return;
        const items = [].slice.call(doc.querySelectorAll('li.tool'));
        const each = function (sel, fn) { [].forEach.call(doc.querySelectorAll(sel), fn); };
        function run() {
            const r = Plan.searchToolsLive(box.value, SITE.tools), q = r.q;
            if (!q.groups.length && !q.none.length) {            // nothing to look for: every tool is shown
                items.forEach(function (li) { li.hidden = false; });
                each('.stage, section.shelf', function (n) { n.hidden = false; });
                says.textContent = Plan.sayFound(q, r, 'tool', 'tools');
                return [];
            }
            const keep = Object.create(null);
            r.hits.forEach(function (h) { keep[h.item.id] = true; });
            items.forEach(function (li) { li.hidden = !keep[li.id]; });
            each('.stage', function (n) { n.hidden = !n.querySelector('li.tool:not([hidden])'); });
            each('section.shelf', function (n) { n.hidden = !n.querySelector('li.tool:not([hidden])'); });
            says.textContent = Plan.sayFound(q, r, 'tool', 'tools') + (r.hits.length ? '' : ' The index has every tool.');
            return r.hits;
        }
        box.addEventListener('input', run);
        box.addEventListener('search', run);                     // the small cross that clears the box
        box.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const hits = run();
            const first = hits.length ? doc.getElementById(hits[0].item.id) : null;
            const calm = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
            if (first) first.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
        });
        if (box.value) run();                                    // a browser may bring back what was typed before
        global.DarbyFind = { run: run };
    }
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
})(typeof window !== 'undefined' ? window : globalThis);
