/*
 * Darby Tools plan-core.js
 * ------------------------------------------------------------
 * THE PLAIN LOGIC BEHIND THE PLANNING TOOLS: reading a calendar file, sharing turns
 * fairly, deciding which invoice reminder is due, scaling a recipe, the one Boolean search
 * that finds a tool or a passage, and reading a family tree file.
 *
 * Rules: no DOM, no timers, no network, no AI. Words and dates in, words and dates out.
 * That is what makes it testable in node.
 */
(function (global) {
    'use strict';
    const DAY = 86400000;

    // ------------------------------------------------------------
    // CALENDAR FILES (.ics): the format every calendar app can export
    // ------------------------------------------------------------
    /**
     * The moment at which a clock in a named place ("America/Chicago") shows a given date and time.
     * Null when the browser does not know the place: some calendar apps write names of their own.
     */
    function zoned(y, mo, d, h, mi, s, zone) {
        let fmt;
        try { fmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); }
        catch (e) { return null; }
        const want = Date.UTC(y, mo, d, h, mi, s);
        let guess = want;
        for (let i = 0; i < 3; i++) {
            const p = {};
            fmt.formatToParts(new Date(guess)).forEach(function (x) { p[x.type] = +x.value; });
            const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
            if (shown === want) break;
            guess += want - shown;
        }
        return new Date(guess);
    }
    function icsDate(value, zone) {
        const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(value).trim());
        if (!m) return null;
        const y = +m[1], mo = +m[2] - 1, d = +m[3];
        if (m[4] === undefined) return { date: new Date(y, mo, d), allDay: true };
        const h = +m[4], mi = +m[5], s = +(m[6] || 0);
        // A time marked Z is world time. A time that names its place is that place's clock. Any other time is read as
        // written, in the device's own time zone.
        if (m[7]) return { date: new Date(Date.UTC(y, mo, d, h, mi, s)), allDay: false };
        const wall = new Date(y, mo, d, h, mi, s), there = zone ? zoned(y, mo, d, h, mi, s, zone) : null;
        return there ? { date: there, allDay: false, zone: zone, wall: wall } : { date: wall, allDay: false };
    }
    const WEEKDAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
    function icsRule(value) {
        const r = { freq: '', interval: 1, byday: [], until: null, count: 0 };
        String(value).split(';').forEach(function (part) {
            const kv = part.split('='), k = (kv[0] || '').toUpperCase(), v = kv[1] || '';
            if (k === 'FREQ') r.freq = v.toUpperCase();
            else if (k === 'INTERVAL') r.interval = Math.max(1, parseInt(v, 10) || 1);
            else if (k === 'COUNT') r.count = parseInt(v, 10) || 0;
            else if (k === 'UNTIL') { const d = icsDate(v); if (d) r.until = d.allDay ? new Date(d.date.getTime() + DAY - 1) : d.date; }
            else if (k === 'BYDAY') v.split(',').forEach(function (d) { const w = WEEKDAYS[d.replace(/[^A-Z]/gi, '').toUpperCase()]; if (w !== undefined) r.byday.push(w); });
        });
        return r.freq ? r : null;
    }
    const unesc = function (s) { return String(s || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim(); };

    /** Reads a calendar file. Returns [{ title, where, start, end, allDay, rule, skip }]. */
    function parseIcs(text) {
        const events = [];
        let cur = null;
        String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n').forEach(function (line) {
            if (/^BEGIN:VEVENT/i.test(line)) { cur = { title: '(no title)', where: '', skip: [] }; return; }
            if (/^END:VEVENT/i.test(line)) { if (cur && cur.start && !cur.cancelled) events.push(cur); cur = null; return; }
            if (!cur) return;
            const i = line.indexOf(':');
            if (i < 0) return;
            const head = line.slice(0, i).split(';'), name = head[0].toUpperCase(), value = line.slice(i + 1);
            const tz = head.slice(1).map(function (x) { return /^TZID=/i.test(x) ? x.slice(5).replace(/^"|"$/g, '') : ''; }).filter(Boolean)[0] || '';
            if (name === 'SUMMARY') cur.title = unesc(value) || '(no title)';
            else if (name === 'LOCATION') cur.where = unesc(value);
            else if (name === 'DTSTART') { const d = icsDate(value, tz); if (d) { cur.start = d.date; cur.allDay = d.allDay; if (d.zone) { cur.zone = d.zone; cur.wall = d.wall; } } }
            else if (name === 'DTEND') { const d = icsDate(value, tz); if (d) cur.end = d.date; }
            else if (name === 'RRULE') cur.rule = icsRule(value);
            else if (name === 'EXDATE') value.split(',').forEach(function (v) { const d = icsDate(v, tz); if (d) cur.skip.push(d.date.getTime()); });
            else if (name === 'STATUS' && /CANCELLED/i.test(value)) cur.cancelled = true;
        });
        return events;
    }

    /** Every time an event happens between two moments, repeats included, in order. */
    function occurrences(events, from, to) {
        const out = [];
        const add = function (e, start) {
            if (e.skip.indexOf(start.getTime()) >= 0 || start < from || start >= to) return;
            out.push({ title: e.title, where: e.where, allDay: !!e.allDay, start: start, end: e.end ? new Date(start.getTime() + (e.end - e.start)) : null });
        };
        events.forEach(function (e) {
            const r = e.rule;
            if (!r) { add(e, e.start); return; }
            const stop = r.until && r.until < to ? new Date(r.until.getTime() + 1) : to;
            // An event that names its place repeats on that place's clock: 6 pm in Chicago stays 6 pm in Chicago when the
            // clocks change there. So the repeats are worked out on that clock (base), and each is then turned into its moment.
            const base = e.zone && e.wall ? e.wall : e.start;
            const real = function (d) { return base === e.start ? d : (zoned(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), 0, e.zone) || d); };
            const far = base === e.start ? stop : new Date(stop.getTime() + 2 * DAY);      // the two clocks can be most of a day apart
            const hh = base.getHours(), mm = base.getMinutes();
            let made = 0;
            if (r.freq === 'WEEKLY') {
                const days = (r.byday.length ? r.byday.slice() : [base.getDay()]).sort();
                let week = new Date(base.getFullYear(), base.getMonth(), base.getDate() - base.getDay());
                for (let guard = 0; guard < 3000 && week < far; guard++) {
                    for (const wd of days) {
                        const d = new Date(week.getFullYear(), week.getMonth(), week.getDate() + wd, hh, mm);
                        if (d < base || d >= far) continue;
                        const at = real(d);
                        if (at >= stop) continue;
                        if (r.count && made >= r.count) break;
                        made++; add(e, at);
                    }
                    if (r.count && made >= r.count) break;
                    week = new Date(week.getFullYear(), week.getMonth(), week.getDate() + 7 * r.interval);
                }
                return;
            }
            for (let n = 0; n < 6000; n++) {
                let d;
                if (r.freq === 'DAILY') d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + n * r.interval, hh, mm);
                else if (r.freq === 'MONTHLY') d = new Date(base.getFullYear(), base.getMonth() + n * r.interval, base.getDate(), hh, mm);
                else if (r.freq === 'YEARLY') d = new Date(base.getFullYear() + n * r.interval, base.getMonth(), base.getDate(), hh, mm);
                else { add(e, e.start); break; }
                if (d >= far || (r.count && made >= r.count)) break;
                if (r.freq !== 'DAILY' && d.getDate() !== base.getDate()) continue;         // no 31st in a short month
                const at = real(d);
                if (at >= stop) continue;
                made++; add(e, at);
            }
        });
        out.sort(function (a, b) { return a.start - b.start || (a.allDay === b.allDay ? 0 : (a.allDay ? -1 : 1)); });
        return out;
    }

    /** One short message: day by day, who needs to be where. `from` is the first day, at midnight. */
    function weekBrief(list, from, days) {
        const n = days || 7;
        const dayName = function (d) { return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(d); };
        const timeOf = function (d) { return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(d); };
        const lines = [], free = [];
        for (let i = 0; i < n; i++) {
            const a = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i), b = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i + 1);
            const todays = list.filter(function (o) { return o.start >= a && o.start < b; });
            if (!todays.length) { free.push(new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(a)); continue; }
            lines.push(dayName(a));
            todays.forEach(function (o) {
                lines.push('  ' + (o.allDay ? 'All day' : timeOf(o.start)) + '  ' + o.title + (o.where ? ', ' + o.where : ''));
            });
            lines.push('');
        }
        if (!lines.length) return 'Nothing is on the calendar for these ' + n + ' days.';
        if (free.length) lines.push('Nothing on ' + (free.length > 1 ? free.slice(0, -1).join(', ') + ' or ' + free[free.length - 1] : free[0]) + '.');
        return lines.join('\n').trim();
    }

    // ------------------------------------------------------------
    // TAKING TURNS FAIRLY
    // Each date gets `per` people. Whoever has served least goes next. Among equals,
    // whoever served longest ago goes first, so nobody is asked twice running while
    // someone else is waiting.
    // ------------------------------------------------------------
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

    // ------------------------------------------------------------
    // INVOICE REMINDERS
    //   schedule: { before: days ahead of the due date for a heads-up, after: [first, second, final] days late }
    // Returns null when no message is due, or { stage, days } where days is how late (or how soon).
    // ------------------------------------------------------------
    function reminderStage(due, today, schedule) {
        const s = schedule || { before: 3, after: [7, 14, 30] };
        const late = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(due.getFullYear(), due.getMonth(), due.getDate())) / DAY);
        if (late >= s.after[2]) return { stage: 'final', days: late };
        if (late >= s.after[1]) return { stage: 'second', days: late };
        if (late >= s.after[0]) return { stage: 'first', days: late };
        if (late > 0) return { stage: 'wait', days: late, next: s.after[0] - late };
        if (late === 0) return { stage: 'today', days: 0 };
        if (-late <= s.before) return { stage: 'soon', days: -late };
        return null;
    }

    // ------------------------------------------------------------
    // RECIPES: multiply the amount at the start of a line
    // ------------------------------------------------------------
    const GLYPHS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };
    function niceAmount(q) {
        if (q >= 20) return String(Math.round(q));
        const whole = Math.floor(q + 1e-9), frac = q - whole;
        let best = null;
        [2, 3, 4, 8].forEach(function (den) {
            const num = Math.round(frac * den);
            if (best === null && Math.abs(frac - num / den) < 0.021) best = [num, den];
        });
        if (!best) return String(Math.round(q * 100) / 100);
        if (best[0] === 0) return String(whole || (q > 0 ? Math.round(q * 100) / 100 : 0));
        if (best[0] === best[1]) return String(whole + 1);
        return (whole ? whole + ' ' : '') + best[0] + '/' + best[1];
    }
    function readAmount(text) {
        // "1 1/2", "3/4", "2.5", "2", "1½", "½"; returns [value, charsUsed] or null
        let m = /^(\d+)\s+(\d+)\s*\/\s*(\d+)/.exec(text);
        if (m && +m[3]) return [+m[1] + +m[2] / +m[3], m[0].length];
        m = /^(\d+)\s*\/\s*(\d+)/.exec(text);
        if (m && +m[2]) return [+m[1] / +m[2], m[0].length];
        m = /^(\d+(?:\.\d+)?)(?:\s*([½¼¾⅓⅔⅛⅜⅝⅞]))?/.exec(text);
        if (m) return [+m[1] + (m[2] ? GLYPHS[m[2]] : 0), m[0].length];
        m = /^([½¼¾⅓⅔⅛⅜⅝⅞])/.exec(text);
        if (m) return [GLYPHS[m[1]], 1];
        return null;
    }
    /** "1 1/2 cups flour" times 2 gives "3 cups flour". A line with no amount in front comes back unchanged. */
    function scaleLine(line, factor) {
        const lead = /^\s*/.exec(line)[0], rest = line.slice(lead.length);
        const a = readAmount(rest);
        if (!a) return line;
        let tail = rest.slice(a[1]);
        const range = /^\s*(?:-|–|to)\s*/.exec(tail);
        if (range) {
            const b = readAmount(tail.slice(range[0].length));
            if (b) return lead + niceAmount(a[0] * factor) + ' to ' + niceAmount(b[0] * factor) + tail.slice(range[0].length + b[1]);
        }
        return lead + niceAmount(a[0] * factor) + tail;
    }

    // ------------------------------------------------------------
    // WORDS: one plain way to compare what was typed with what is written
    // ------------------------------------------------------------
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

    /** Searches the tools. tools: [{ id, name, summary, for, words }]. A word in a name counts most, then the search words, then the description. */
    function searchTools(query, tools) {
        return search(query, tools.map(function (t) {
            return { item: t, ready: ready(t, [{ text: t.name, weight: 3 }, { text: t.words, weight: 2 }, { text: (t.summary || '') + ' ' + (t.for || ''), weight: 1 }]) };
        }));
    }

    /**
     * Searches the tools while a person types in a box: the last word may be unfinished, so it finds every word
     * that starts that way. One letter alone is a word only when a tool has that very word (X is one).
     * Returns what search() returns, with `q`: how the words were read.
     */
    function searchToolsLive(text, tools) {
        let q = parseQuery(text, { typing: true });
        if (!q.groups.length && !q.none.length && String(text == null ? '' : text).trim().length === 1) {
            const whole = parseQuery(text);
            if (searchTools(whole, tools).hits.length) q = whole;
        }
        const r = searchTools(q, tools);
        r.q = q;
        return r;
    }

    /** Says what a hit has, for a page to show: "mars, and plan (found as planets)". */
    function hasWords(h) {
        return h.matched.map(function (m, i) { const as = h.found[i] || []; return m + (as.length ? ' (found as ' + as.join(', ') + ')' : ''); });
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

    /** Splits an English word into rough syllables, for showing a child where the beats are. */
    function syllables(word) {
        const w = String(word || '');
        if (w.length < 4) return [w];
        const parts = w.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy]*$|[^aeiouy](?=[^aeiouy]))?/gi);
        if (!parts || parts.join('') !== w) return [w];
        if (parts.length > 1 && /^[^aeiouy]e$/i.test(parts[parts.length - 1])) { const last = parts.pop(); parts[parts.length - 1] += last; }   // silent e: "ca" + "ke" is one beat
        return parts;
    }

    // ------------------------------------------------------------
    // FAMILY TREE FILES (.ged, called GEDCOM): the format every family tree site can export
    // ------------------------------------------------------------
    /** The year in a date such as "12 MAR 1902", "ABT 1850" or "BET 1840 AND 1845" (the first year it names). */
    function gedYear(value) {
        const m = /(?:^|\D)(\d{4})(?!\d)/.exec(String(value || '')) || /(?:^|\D)(\d{3})(?!\d)/.exec(String(value || ''));
        return m ? Number(m[1]) : null;
    }
    /** "Maria Elena /Flores/ Jr" becomes "Maria Elena Flores Jr". */
    function gedName(raw) { return String(raw || '').replace(/\//g, ' ').replace(/\s+/g, ' ').trim(); }

    /**
     * Reads a family tree file.
     * Returns { people: { id: person }, families: { id: family }, order: [person ids as the file lists them] }.
     *   person: { id, name, sex, born, died, childOf: [family ids] }     born and died are years, or null
     *   family: { id, parents: [first, second], children: [person ids] }   either parent may be null
     * A father is put first and a mother second. Two fathers or two mothers keep the order the file gives.
     * Lines it does not know are skipped, so a file from any site reads.
     */
    function parseGedcom(text) {
        const people = {}, families = {}, order = [];
        let rec = null, kind = '', sub = '';
        const lines = String(text || '').replace(/^﻿/, '').split(/\r\n|\r|\n/);
        for (let i = 0; i < lines.length; i++) {
            const m = /^\s*(\d+)\s+(?:(@[^@]+@)\s+)?(\S+)(?: (.*))?$/.exec(lines[i]);
            if (!m) continue;
            const level = Number(m[1]), xref = m[2], tag = m[3].toUpperCase(), value = (m[4] || '').trim();
            if (level === 0) {
                rec = null; kind = ''; sub = '';
                if (xref && tag === 'INDI') { rec = people[xref] = { id: xref, name: '', sex: '', born: null, died: null, childOf: [] }; order.push(xref); kind = 'INDI'; }
                else if (xref && tag === 'FAM') { rec = families[xref] = { id: xref, parents: [null, null], children: [], h: [], w: [] }; kind = 'FAM'; }
                continue;
            }
            if (!rec) continue;
            if (level === 1) {
                sub = tag;
                if (kind === 'INDI') {
                    if (tag === 'NAME' && !rec.name) rec.name = gedName(value);
                    else if (tag === 'SEX') rec.sex = value.charAt(0).toUpperCase();
                    else if (tag === 'FAMC' && value) rec.childOf.push(value);
                } else if (value) {
                    if (tag === 'HUSB') rec.h.push(value);
                    else if (tag === 'WIFE') rec.w.push(value);
                    else if (tag === 'CHIL') rec.children.push(value);
                }
            } else if (level === 2 && kind === 'INDI' && tag === 'DATE') {
                if (sub === 'BIRT' && rec.born === null) rec.born = gedYear(value);
                else if (sub === 'DEAT' && rec.died === null) rec.died = gedYear(value);
            }
        }
        for (const id in families) {
            const f = families[id];
            let a = f.h[0] || null, b = f.w[0] || null;
            if (!a && f.w.length > 1) { a = f.w[0]; b = f.w[1]; }
            if (!b && f.h.length > 1) b = f.h[1];
            f.parents = [a, b];
            delete f.h; delete f.w;
        }
        // a file that lists children under a family but forgets the child's own line still joins up
        for (const id in families) {
            families[id].children.forEach(function (c) { if (people[c] && people[c].childOf.indexOf(id) < 0) people[c].childOf.push(id); });
        }
        return { people: people, families: families, order: order };
    }

    /**
     * The people a fan chart needs, numbered the way family historians number them:
     * 1 is the person at the centre, 2 the father, 3 the mother, and for person n the first parent is 2n and the second 2n + 1.
     * Returns { number: { id, name, born, died } }, going `generations` steps back from the centre.
     */
    function pedigree(tree, rootId, generations) {
        const out = {}, gens = Math.max(1, Math.min(8, generations || 4));
        (function walk(id, n, depth, trail) {
            const p = tree.people[id];
            if (!p || trail.indexOf(id) >= 0) return;                 // a file that loops back on itself stops here
            out[n] = { id: id, name: p.name, born: p.born, died: p.died };
            if (depth >= gens) return;
            for (let i = 0; i < p.childOf.length; i++) {
                const fam = tree.families[p.childOf[i]];
                if (!fam || (!fam.parents[0] && !fam.parents[1])) continue;
                const next = trail.concat(id);
                if (fam.parents[0]) walk(fam.parents[0], 2 * n, depth + 1, next);
                if (fam.parents[1]) walk(fam.parents[1], 2 * n + 1, depth + 1, next);
                break;                                                  // the first family that names a parent
            }
        })(rootId, 1, 0, []);
        return out;
    }

    /**
     * Finds people in a family tree by a few letters of their name. A name that starts with what was typed comes
     * first, then a name with a word that starts with it, then the rest, each in the order the file lists them.
     */
    function findPeople(tree, typed, limit) {
        const q = String(typed || '').toLowerCase().split(/\s+/).filter(Boolean), found = [];
        for (let i = 0; i < tree.order.length; i++) {
            const p = tree.people[tree.order[i]], name = p.name.toLowerCase();
            if (!p.name) continue;
            if (!q.every(function (w) { return name.indexOf(w) >= 0; })) continue;
            const at = q.length ? name.indexOf(q[0]) : 0;
            found.push({ p: p, at: at === 0 ? 0 : (name.charAt(at - 1) === ' ' ? 1 : 2), i: i });
        }
        found.sort(function (a, b) { return (a.at - b.at) || (a.i - b.i); });
        return found.slice(0, limit || 8).map(function (x) { return x.p; });
    }

    /** What to call place n on a fan chart: "You", "Your father", "Your mother's mother". */
    function kinLabel(n) {
        if (n === 1) return 'You';
        const path = [];
        for (let k = n; k > 1; k = Math.floor(k / 2)) path.unshift(k % 2 ? 'mother' : 'father');
        return 'Your ' + path.map(function (w, i) { return i < path.length - 1 ? w + "'s" : w; }).join(' ');
    }

    /** The years to print under a name: "1902–1987", "born 1902", "died 1987", or nothing. */
    function lifeYears(born, died) {
        if (born && died) return born + '–' + died;
        if (born) return 'born ' + born;
        if (died) return 'died ' + died;
        return '';
    }

    /** Turns the bytes of a text file into text, whatever a family tree site saved it as. */
    /**
     * Says whether the bytes of a file are words a person could read. Pictures, PDFs, Word files and other packed
     * files are full of control codes that plain text never has.
     */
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

    const api = {
        parseIcs: parseIcs, occurrences: occurrences, weekBrief: weekBrief, rotation: rotation, reminderStage: reminderStage,
        scaleLine: scaleLine, niceAmount: niceAmount, words: words, fold: fold, plainForms: forms, parseQuery: parseQuery, search: search, searchTools: searchTools, searchToolsLive: searchToolsLive, searchPassages: searchPassages,
        sayFound: sayFound, hasWords: hasWords, marks: marks, passages: passages, isPlainText: isPlainText,
        /** The small words a search passes over, in A to Z order, so a page can list them. */
        smallWords: function () { return Object.keys(STOP).sort(); }, syllables: syllables,
        parseGedcom: parseGedcom, pedigree: pedigree, findPeople: findPeople, kinLabel: kinLabel, lifeYears: lifeYears, decodeBytes: decodeBytes, gedYear: gedYear,
    };
    global.DarbyPlan = api;
    if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
