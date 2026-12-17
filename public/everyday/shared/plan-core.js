// Adapted from Darby Tools plan-core.js by Pip Projects, Inc. Selected functions only.
(function (global) {
    "use strict";
    function rotation(names, slots, per) {
        const people = names.map(function (name, i) { return { name: name, count: 0, last: -1000 + i - names.length, order: i }; });
        const out = [];
        for (let s = 0; s < slots; s++) {
            const pick = people.slice().sort(function (a, b) { return a.count - b.count || a.last - b.last || a.order - b.order; }).slice(0, Math.min(per, people.length));
            pick.forEach(function (p) { p.count++; p.last = s; });
            out.push(pick.sort(function (a, b) { return a.order - b.order; }).map(function (p) { return p.name; }));
        }
        return out;
    }
    const STOP = Object.create(null);      // no borrowed names: "constructor" is a word like any other
    ('a an and are as at be but by can do for from have how i if in into is it its me my need not of on or our so that the their them then there ' +
     'this to up was we what when where which who will with would you your want help get make some just really thing things something ' +
     'about all also am any been being did does had has he her here him his she should than they these those too us very were why even ' +
     'dont cant wont im ive isnt arent didnt doesnt').split(' ').forEach(function (w) { STOP[w] = 1; });
    // Words that look as if they carry an ending and do not: "news" is not more than one "new".
    const ODD = Object.create(null);
    ('news series species always perhaps evening morning during wedding ceiling sibling pudding inning outing nothing anything everything ' +
     'hundred sacred indeed proceed exceed succeed').split(' ').forEach(function (w) { ODD[w] = 1; });
    // The common words that change shape instead of taking an ending: children is more than one child, wrote is write.
    const BENT = Object.create(null);
    ('children child people person men man women woman feet foot teeth tooth mice mouse geese goose shelves shelf leaves leaf wives wife ' +
     'knives knife halves half loaves loaf wolves wolf lives life selves self ' +
     'wrote write written write sang sing sung sing ran run said say took take taken take gave give given give came come knew know known know ' +
     'thought think told tell kept keep held hold brought bring bought buy paid pay sent send built build heard hear met meet sat sit stood stand ' +
     'lost lose began begin begun begin drove drive driven drive ate eat eaten eat grew grow grown grow slept sleep taught teach caught catch ' +
     'sold sell won win wore wear worn wear chose choose chosen choose forgot forget forgotten forget broke break broken break spent spend ' +
     'spoke speak spoken speak drawn draw flew fly flown fly threw throw thrown throw swam swim rode ride ridden ride rang ring rung ring ' +
     'fed feed led lead hid hide hidden hide froze freeze frozen freeze woke wake shook shake shaken shake stole steal stolen steal found find ' +
     'meant mean understood understand became become fell fall gone go went go goes go going go').split(' ').forEach(function (w, i, all) { if (i % 2 === 0) BENT[w] = all[i + 1]; });

    // Letters, marks and digits of any language. A very old browser reads plain letters only.
    let WORD;
    try { WORD = new RegExp("[\\p{L}\\p{M}\\p{N}'\\u2019\\u02bc]+", 'gu'); } catch (e) { WORD = /[a-z0-9']+/gi; }
    // Writing that puts no spaces between words (Chinese, Japanese, Thai, Lao, Khmer, Burmese): there, the characters only have to be present.
    const NOSPACE = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
    const LETTERS = { '\u00df': 'ss', '\u00e6': 'ae', '\u0153': 'oe', '\u00f8': 'o', '\u0142': 'l', '\u0111': 'd', '\u00f0': 'd', '\u00fe': 'th', '\u0131': 'i' };

    /** One plain form for comparing: lower case, accents off, curly marks straight. "Café" and "cafe" are then the same word. */
    function fold(text) {
        let s = String(text == null ? '' : text).toLowerCase();
        if (/^[\x00-\x7f]*$/.test(s)) return s;
        if (s.normalize) s = s.normalize('NFKD');
        return s.replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019\u02bc\u2032\u00b4]/g, "'").replace(/[\u201c\u201d\u201e\u201f\u00ab\u00bb\u2033]/g, '"')
            .replace(/[\u00df\u00e6\u0153\u00f8\u0142\u0111\u00f0\u00fe\u0131]/g, function (c) { return LETTERS[c]; });
    }
    /** Cuts a text into its words, each with its place: [{ at, raw, word }]. `word` is the plain form used for comparing. */
    function cut(text) {
        const s = String(text == null ? '' : text), out = [], re = new RegExp(WORD.source, WORD.flags);
        let m;
        while ((m = re.exec(s))) {
            const w = fold(m[0]).replace(/'s$/, '').replace(/'/g, '');
            if (w) out.push({ at: m.index, raw: m[0], word: w });
        }
        return out;
    }
    const carries = function (w) { return w.length > 0 && !STOP[w]; };
    /** Words joined by a hyphen, written as one: "e-mail" gives "email", "to-do" gives "todo". */
    function joined(text) {
        const s = String(text == null ? '' : text), cs = cut(s), out = [];
        for (let i = 0; i + 1 < cs.length; i++) {
            const end = cs[i].at + cs[i].raw.length;
            if (cs[i + 1].at === end + 1 && /[-\u2010\u2011]/.test(s.charAt(end))) out.push(cs[i].word + cs[i + 1].word);
        }
        return out;
    }
    /** The words of a text that carry meaning. Small words such as "the" and "to" are passed over. */
    function words(text) { return cut(text).map(function (c) { return c.word; }).filter(carries); }

    /**
     * A word and its plain forms, by fixed rules and no dictionary: gardens and gardening both give garden,
     * stories gives story, saved gives save, trimmed gives trim. Two words are the same word when they share a form.
     * Only the endings that do not change what a word means are taken off: more than one (s, es, ies), and
     * what somebody did or is doing (ed, ing). "Planet" is never "plan", and "ready" is never "read".
     * ones() is the first half on its own: the word without its "more than one" ending.
     */
    function ones(w) {
        if (w.length < 4 || ODD[w] || !/^[a-z]+$/.test(w)) return [];
        if (/ies$/.test(w)) return w.length > 4 ? [w.slice(0, -3) + 'y', w.slice(0, -1)] : [w.slice(0, -1)];     // stories gives story; ties gives tie
        if (/(s|x|z|ch|sh|o)es$/.test(w)) return [w.slice(0, -2), w.slice(0, -1)];                              // boxes gives box; houses gives house
        if (/s$/.test(w) && !/(ss|us|is)$/.test(w)) return [w.slice(0, -1)];                                    // gardens gives garden
        return [];
    }
    function forms(w) {
        const out = [w];
        if (BENT[w]) out.push(BENT[w]);
        if (w.length < 4 || ODD[w] || !/^[a-z]+$/.test(w)) return out;
        const add = function (x) { if (x.length >= 3 && out.indexOf(x) < 0) out.push(x); };
        ones(w).forEach(add);                                                                                // more than one, or "she walks"
        // "walked" and "walking", also inside "recordings"
        out.slice().forEach(function (x) {
            if (x.length < 4 || ODD[x]) return;
            let rest = null;
            if (/eed$/.test(x)) { if (/[aeiouy][^aeiouy]/.test(x.slice(0, -3))) add(x.slice(0, -1)); }      // agreed gives agree; feed stays feed
            else if (/ied$/.test(x)) add(x.length > 4 ? x.slice(0, -3) + 'y' : x.slice(0, -1));           // tried gives try; tied gives tie
            else if (/ying$/.test(x) && x.length === 5) add(x.slice(0, -4) + 'ie');                        // lying gives lie
            else if (/ed$/.test(x)) rest = x.slice(0, -2);
            else if (/ing$/.test(x)) rest = x.slice(0, -3);
            if (!rest || rest.length < 2 || !/[aeiouy]/.test(rest)) return;                                // "string" and "shed" carry no ending
            if (/([^aeiouy])\1$/.test(rest)) {
                add(rest.slice(0, -1));                                                                    // trimmed gives trim
                if (/(ll|ss|zz|ff)$/.test(rest) || rest.length <= 3) add(rest);                            // telling gives tell; added gives add
            } else if (rest.length === 2 || /^[^aeiou]*[aeiouy][^aeiouywx]$/.test(rest)) add(rest + 'e');  // making gives make; used gives use
            else { add(rest); add(rest + 'e'); }                                                           // walking gives walk; deciding gives decide
        });
        return out;
    }
    let FORMS = Object.create(null), formsCount = 0;
    function formsOf(w) {
        let f = FORMS[w];
        if (!f) { if (formsCount > 60000) { FORMS = Object.create(null); formsCount = 0; } f = FORMS[w] = forms(w); formsCount++; }
        return f;
    }
    const shares = function (a, b) { for (let i = 0; i < a.length; i++) if (b.indexOf(a[i]) >= 0) return true; return false; };

    // ------------------------------------------------------------
    // SEARCH: Boolean, and the same answer every time. No AI, no guessing, nothing learned.
    //
    //   garden notes        every word must be found (small words such as "the" and "to" are passed over)
    //   sermon OR bulletin  either word will do. OR is typed in capitals.
    //   audio -video        a minus sign leaves out anything with that word. NOT in capitals does the same.
    //   "family tree"       words in quotation marks must stand together, in that order, exactly as typed
    //   plan*               a star finds every word that starts that way: plan, planner, planet
    //
    // A word finds itself and its plain endings: garden finds gardens and gardening (see forms()).
    // A word of four letters or more also finds a longer word that starts with it: teach finds teacher.
    // Those come after the whole-word finds, and the page shows which word was found.
    // It never works the other way round: planet does not find plan.
    // Leaving out is strict: -read leaves out read, reads and reading, and never "ready".
    //
    // When nothing has every word, the things that have some of the words are returned and marked as such,
    // so the page can say so plainly. Order is fixed: more of the words first, then whole words before
    // starts of words, then where the words were found (a name counts for more than a description),
    // then how often, then the order the list was given in. No clock and no chance has a say.
    // ------------------------------------------------------------

    /**
     * Reads what a person typed. Returns { groups: [[term, or term]], none: [term], said, small }.
     * A term is { word, forms } or { phrase: [words] } or { start } (a star) or { word, inside } (writing without spaces).
     * opts.typing: the box is searched while the person types, so the last word may be unfinished and finds
     * every word that starts that way.
     * `small` is true when words were typed and every one of them was a small word that is passed over.
     */
    function parseQuery(text, opts) {
        const typing = !!(opts && opts.typing);
        const s = String(text == null ? '' : text).replace(/[\u201c\u201d\u201e\u201f\u00ab\u00bb\u2033]/g, '"').replace(/(^|\s)[\u2010-\u2015\u2212]+(?=\S)/g, '$1-');
        const tokens = s.match(/-?"[^"]*"?|\S+/g) || [];
        const unfinished = typing && !/\s$/.test(s);
        const groups = [], none = [];
        let orNext = false, notNext = false, passed = 0;
        // heads: what a longer word may start with. The word as typed, or without its "more than one" ending; never a guess at its root.
        const word = function (w, shown, loose) {
            const least = loose ? 2 : 4;
            return { word: w, forms: formsOf(w), heads: [w].concat(ones(w)).filter(function (h) { return h.length >= least; }), loose: loose, shown: shown };
        };
        const term = function (raw, last, minus) {
            const quoted = raw.charAt(0) === '"';
            const cs = cut(raw);
            if (!cs.length) return null;
            if (quoted || cs.length > 1) {                 // "family tree", and words joined by a mark such as read-along
                const open = quoted ? (raw.length < 2 || raw.charAt(raw.length - 1) !== '"') : true;
                const ws = cs.map(function (c) { return c.word; });
                const phrase = { phrase: ws, open: last && open && !minus, shown: quoted ? '"' + ws.join(' ') + '"' : ws.join('-') };
                const one = quoted ? [] : joined(raw);     // e-mail is also looked for as email
                return one.length === 1 && cs.length === 2 ? [phrase, word(one[0], one[0], last && !minus)] : phrase;
            }
            const w = cs[0].word, shown = cs[0].raw.toLowerCase().replace(/^['\u2019\u02bc]+|['\u2019\u02bc]+$/g, '');
            if (/\*$/.test(raw)) return (w.length > 1 || NOSPACE.test(w)) ? { start: w, shown: shown + '*' } : null;
            if (last && w.length === 1 && !/\d/.test(w) && !NOSPACE.test(w)) return null;       // one letter of a word still being typed
            // A small word is passed over. Asked to leave one out, the search does as it is told: -will leaves out what has "will".
            if (!carries(w)) { if (minus) return { phrase: [w], open: false, shown: shown }; passed++; return null; }
            if (NOSPACE.test(w)) return { word: w, inside: true, shown: shown };
            return word(w, shown, last && !minus);
        };
        tokens.forEach(function (tok, i) {
            if (tok === 'OR') { orNext = groups.length > 0; return; }
            if (tok === 'AND') return;
            if (tok === 'NOT') { notNext = true; return; }
            let minus = notNext; notNext = false;
            if (tok.charAt(0) === '-' && tok.length > 1) { minus = true; tok = tok.slice(1); }
            const got = term(tok, unfinished && i === tokens.length - 1, minus);
            const ts = !got ? [] : (Array.isArray(got) ? got : [got]);       // more than one when either spelling will do
            if (!ts.length) { orNext = false; return; }
            if (minus) ts.forEach(function (t) { none.push(t); });
            else if (orNext) ts.forEach(function (t) { groups[groups.length - 1].push(t); });
            else groups.push(ts);
            orNext = false;
        });
        const say = function (g) { return g.map(function (t) { return t.shown; }).join(' or '); };
        const parts = [];
        if (groups.length) parts.push('with ' + groups.map(say).join(', and '));
        if (none.length) parts.push('without ' + none.map(function (t) { return t.shown; }).join(' or '));
        return { groups: groups, none: none, said: parts.join(', '), small: !groups.length && !none.length && passed > 0 };
    }

    /** How one term stands against one word of a text: 2 the word itself or a plain form of it, 1 the start of a longer word, 0 not found. */
    function level(t, w) {
        if (t.inside) return w.indexOf(t.word) >= 0 ? 2 : 0;
        if (t.start) return w.indexOf(t.start) === 0 ? 2 : 0;
        if (w === t.word || shares(t.forms, formsOf(w))) return 2;
        for (let i = 0; i < t.heads.length; i++) if (w.length > t.heads[i].length && w.indexOf(t.heads[i]) === 0) return 1;
        return 0;
    }
    /** Where a phrase stands in a list of words: the places it starts at. The last word may be unfinished while a person types. */
    function phraseAt(t, all) {
        const p = t.phrase, at = [];
        for (let i = 0; i + p.length <= all.length; i++) {
            let ok = true;
            for (let k = 0; k < p.length && ok; k++) ok = (t.open && k === p.length - 1) ? all[i + k].indexOf(p[k]) === 0 : all[i + k] === p[k];
            if (ok) at.push(i);
        }
        return at;
    }
    /** Makes a field ready to be searched: its words, the ones that carry meaning, and every plain form among them. */
    function prep(f) {
        const all = cut(f.text).map(function (c) { return c.word; }), keys = all.filter(carries).concat(joined(f.text)), has = Object.create(null);
        keys.forEach(function (w) { const fs = formsOf(w); for (let i = 0; i < fs.length; i++) has[fs[i]] = true; });
        return { weight: f.weight || 1, all: all, keys: keys, has: has };
    }
    /** How one term is found in a thing: null, or { whole, weight, times, as }. `strict` takes whole words only (for leaving out). */
    function found(t, fields, strict) {
        let best = null;
        fields.forEach(function (f) {
            let whole = false, times = 0, self = false;
            const as = [];
            const note = function (w) { if (w === t.word) self = true; else if (as.indexOf(w) < 0) as.push(w); };
            if (t.phrase) { times = phraseAt(t, f.all).length; whole = times > 0; self = true; }
            else {
                // a quick look first: is a plain form of the word here at all, and could a longer word start with it?
                let maybe = !!(t.inside || t.start);
                if (!maybe) maybe = !strict && t.heads.length > 0;
                if (!maybe) for (let i = 0; i < t.forms.length && !maybe; i++) maybe = !!f.has[t.forms[i]];
                if (maybe) (t.inside ? f.all : f.keys).forEach(function (w) {
                    const l = level(t, w);
                    if (l === 2) { if (!whole) { whole = true; times = 0; as.length = 0; } times++; note(w); }
                    else if (l === 1 && !whole && !strict) { times++; note(w); }
                });
            }
            if (!times) return;
            if (!best) best = { whole: false, weight: 0, times: 0, as: [], self: false };
            if (whole && !best.whole) { best.whole = true; best.weight = f.weight; best.times = times; best.as = as; best.self = self; return; }
            if (whole !== best.whole) return;                 // this field only has the start of a word, and another has the word itself
            best.times += times;
            if (f.weight > best.weight) best.weight = f.weight;
            if (self) best.self = true;
            as.forEach(function (w) { if (best.as.indexOf(w) < 0) best.as.push(w); });
        });
        if (best) best.as = best.self ? [] : best.as.slice(0, 3);      // the word itself was there: nothing to explain
        return best;
    }

    /**
     * Searches a list. things: [{ item, fields: [{ text, weight }] }].
     * Returns { said, every, hits: [{ item, matched, found, missed, whole, score }] }.
     *   matched  the words asked for that this thing has, as typed
     *   found    beside each of those, the words it was found as when they differ (garden found as "gardens")
     *   missed   the words asked for that it does not have
     *   whole    true when every word was found as a whole word, false when one was only the start of a longer word
     * `every` is true when the hits have every word asked for, false when they only have some.
     */
    function search(query, things) {
        const q = typeof query === 'string' ? parseQuery(query) : query;
        if (!q.groups.length && !q.none.length) return { said: q.said, every: true, hits: [] };
        const rows = [];
        things.forEach(function (thing, at) {
            const fields = thing.ready || thing.fields.map(prep);
            for (let i = 0; i < q.none.length; i++) if (found(q.none[i], fields, true)) return;       // left out
            const row = { item: thing.item, matched: [], found: [], missed: [], wholes: 0, score: 0, times: 0, at: at };
            q.groups.forEach(function (g) {
                let best = null, shown = '';
                g.forEach(function (t) {
                    const r = found(t, fields, false);
                    if (r && (!best || (r.whole && !best.whole) || (r.whole === best.whole && r.weight > best.weight))) { best = r; shown = t.shown; }
                });
                if (!best) { row.missed.push(g.map(function (t) { return t.shown; }).join(' or ')); return; }
                row.matched.push(shown); row.found.push(best.as);
                row.score += best.weight; row.times += best.times; if (best.whole) row.wholes++;
            });
            if (row.matched.length || !q.groups.length) rows.push(row);
        });
        const full = rows.filter(function (r) { return !r.missed.length; });
        const hits = (full.length ? full : rows).sort(function (a, b) {
            return (b.matched.length - a.matched.length) || (b.wholes - a.wholes) || (b.score - a.score) || (b.times - a.times) || (a.at - b.at);
        });
        return { said: q.said, every: full.length > 0, hits: hits.map(function (r) {
            return { item: r.item, matched: r.matched, found: r.found, missed: r.missed, whole: r.wholes === r.matched.length, score: r.score };
        }) };
    }
    /**
     * Says in a sentence what a search found, for the line under a search box. one and many name the things
     * ("tool", "tools"). Returns '' when nothing was typed.
     */
    function sayFound(q, r, one, many) {
        if (q.small) return 'Small words such as "the" and "my" are passed over. Type the thing you are after, or put a small word in quotation marks to look for it.';
        if (!q.groups.length && !q.none.length) return '';
        const n = r.hits.length, count = function (k, a, b) { return k + ' ' + (k === 1 ? a : b); };
        if (!n) return 'No ' + one + ' has those words. Try fewer words.';
        if (!r.every) return 'No ' + one + ' has every one of those words. ' + count(n, one + ' has', many + ' have') + ' some of them.';
        const starts = r.hits.filter(function (h) { return !h.whole; }).length;
        return count(n, one, many) + ' ' + q.said + '.' + (starts ? ' In ' + (starts === n ? (n === 1 ? 'it' : 'all of them') : starts + ' of them') + ', a word you typed is the start of a longer word.' : '');
    }

    // A thing that does not change (a tool, a passage of a file) is made ready once and remembered while the page is open.
    const READY = typeof WeakMap === 'function' ? new WeakMap() : null;
    function ready(item, fields) {
        if (!READY || !item || typeof item !== 'object') return fields.map(prep);
        let r = READY.get(item);
        if (!r) { r = fields.map(prep); READY.set(item, r); }
        return r;
    }
    /**
     * Cuts a text into pieces and marks the words a search found, by the same rules as the search itself:
     * [{ text, hit }]. A page shows the marked pieces in bold, so a person sees why a passage was found.
     */
    function marks(query, text) {
        const q = typeof query === 'string' ? parseQuery(query) : query;
        const s = String(text == null ? '' : text), cs = cut(s), on = cs.map(function () { return false; });
        const all = cs.map(function (c) { return c.word; });
        q.groups.forEach(function (g) {
            g.forEach(function (t) {
                if (t.phrase) phraseAt(t, all).forEach(function (i) { for (let k = 0; k < t.phrase.length; k++) on[i + k] = true; });
                else cs.forEach(function (c, i) {
                    if ((t.inside || carries(c.word)) && level(t, c.word)) on[i] = true;
                    // "e-mail" in the text, found by "email"
                    const next = cs[i + 1], end = c.at + c.raw.length;
                    if (next && !t.inside && next.at === end + 1 && /[-\u2010\u2011]/.test(s.charAt(end)) && level(t, c.word + next.word) === 2) { on[i] = true; on[i + 1] = true; }
                });
            });
        });
        const out = [];
        let from = 0;
        const push = function (to, hit) { if (to > from) { out.push({ text: s.slice(from, to), hit: hit }); from = to; } };
        cs.forEach(function (c, i) { if (on[i]) { push(c.at, false); push(c.at + c.raw.length, true); } });
        push(s.length, false);
        return out;
    }

    /**
     * Cuts a long text into passages a person can read at a glance. A blank line ends a passage. A long
     * stretch is cut between its lines (so a row of a table or a line of a log stays whole), and a long
     * single line is cut at the end of a sentence.
     */
    function passages(text, source) {
        const out = [];
        // An ordinary paragraph is joined into one run of words. A long stretch of lines (a table, a list, a log) keeps its lines.
        const put = function (t, lines) {
            t = lines ? t.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim() : t.replace(/\s+/g, ' ').trim();
            if (t.length > 2) out.push({ text: t, source: source });
        };
        const long = function (p) {
            while (p.length > 700) {
                let at = p.lastIndexOf('. ', 600);
                if (at < 200) at = p.lastIndexOf(' ', 600);
                if (at < 200) at = 599;
                put(p.slice(0, at + 1), true);
                p = p.slice(at + 1);
            }
            put(p, true);
        };
        String(text == null ? '' : text).replace(/\r\n?/g, '\n').split(/\n\s*\n/).forEach(function (para) {
            if (para.length <= 700) { put(para); return; }
            let held = '';
            para.split('\n').forEach(function (line) {
                if (held && held.length + line.length + 1 > 600) { long(held); held = ''; }
                held = held ? held + '\n' + line : line;
            });
            long(held);
        });
        return out;
    }
    /** Searches passages cut by passages(). Same rules as every other search here. */
    function searchPassages(query, list) {
        return search(query, list.map(function (p) { return { item: p, ready: ready(p, [{ text: p.text, weight: 1 }]) }; }));
    }
    function isPlainText(buffer) {
        const b = new Uint8Array(buffer);
        if ((b[0] === 0xFF && b[1] === 0xFE) || (b[0] === 0xFE && b[1] === 0xFF)) return true;      // marked as two-byte text
        const n = Math.min(b.length, 16384);
        let odd = 0;
        for (let i = 0; i < n; i++) { const c = b[i]; if (c === 0) return false; if (c < 9 || (c > 13 && c < 32 && c !== 27)) odd++; }
        return odd * 100 <= n;
    }
    function decodeBytes(buffer) {
        const b = new Uint8Array(buffer), TD = global.TextDecoder;
        if (b[0] === 0xFF && b[1] === 0xFE) return new TD('utf-16le').decode(b);
        if (b[0] === 0xFE && b[1] === 0xFF) return new TD('utf-16be').decode(b);
        try { return new TD('utf-8', { fatal: true }).decode(b); } catch (e) { return new TD('windows-1252').decode(b); }
    }
    global.DarbyPlan = {rotation,isPlainText,decodeBytes,passages,parseQuery,marks,searchPassages,sayFound};
})(window);
