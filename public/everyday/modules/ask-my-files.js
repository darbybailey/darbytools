// Ask My Files: choose text files from your device and type the words you are after. It shows the passages that hold them. No AI.
// needs: plan
// stays: file
DarbyKit.tool({
    did: 'You found it in your own files.',
    minutes: 0,
    by: 'math',
    notes: [
        ['How it finds things', 'It cuts your files into short passages and shows the ones that hold every word you typed, with the name of the file each came from and the words it found in bold. Small words such as "the" and "is" are passed over. Capitals and accents make no difference.'],
        ['Small words', 'Words such as "the", "is", "will" and "can" are passed over. To look for one of them, put it in quotation marks: "will".'],
        ['A word and its endings', 'A word finds itself with its plain endings: filter finds filters and filtered. A word of four letters or more also finds a longer word that starts with it, after the whole words. It never works the other way round: planet does not find plan.'],
        ['Either word, or not that word', 'Type OR in capitals to take either of two words: furnace OR boiler. Put a minus sign before a word to leave out passages that have it. Put quotation marks round words that must stand together exactly as typed. Put a star at the end to find every word that starts that way: filt*'],
        ['No AI', 'Nothing here writes an answer or guesses what you meant. It shows your own words back to you, and the same search gives the same passages in the same order every time.'],
        ['Your files stay put', 'The files are read in this tab and are gone when you close it. Nothing is uploaded and nothing is kept.'],
        ['Which files', 'Plain text in any language: notes, exported chats, .txt, .md and .csv files, up to 25 MiB in total. It does not open PDF, Word or picture files, and it says so when you choose one.'],
    ],
    mount: function (root, kit) {
        const el = kit.el, H = kit.H, P = DarbyPlan, def = this;
        const MOST = 25 * 1024 * 1024, STEP = 8;
        let totalBytes = 0, all = [], names = [], last = null, showing = STEP;
        const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const says = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const question = kit.control({ type: 'text', placeholder: 'furnace filter' }, 'q');
        const found = el('div', { class: 'sheet', hidden: true });
        const more = kit.btn('Show more', function () { showing += STEP; show(); }, true);
        more.hidden = true;
        const again = kit.btn('Take these files away', function () {
            totalBytes = 0; all = []; names = []; last = null; found.hidden = true; more.hidden = true; again.hidden = true; found.replaceChildren(); question.write("");
            kit.say(says, ''); kit.say(status, 'No files are open now.');
        }, true);
        again.hidden = true;
        const count = function () { return H.plural(names.length, 'file') + ', ' + H.plural(all.length, 'passage') + ' read.'; };

        /** Takes one file in. Says plainly when it is not something this tool can read. */
        async function take(f) {
            if (totalBytes + f.size > MOST) return f.name + ' would exceed the total 25 MiB limit, so it was left out.';
            let bytes;
            try { bytes = await f.arrayBuffer(); } catch (e) { return f.name + ' could not be read.'; }
            if (/\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|gif|zip)$/i.test(f.name) || !P.isPlainText(bytes)) return f.name + ' is not plain text, so it was left out. This tool reads notes and .txt, .md and .csv files, not PDF, Word or picture files.';
            const cut = P.passages(P.decodeBytes(bytes), f.name);
            if (!cut.length) return f.name + ' has no words in it.';
            totalBytes += f.size; names.push(f.name); all = all.concat(cut);
            return '';
        }
        async function takeAll(files) {
            const problems = [];
            for (const f of files) { const p = await take(f); if (p) problems.push(p); }
            again.hidden = !names.length;
            kit.say(status, (problems.length ? problems.join(' ') + ' ' : '') + (names.length ? count() : ''), problems.length > 0 && !names.length);
            return problems;
        }
        const file = el('input', { type: 'file', id: 'files', 'aria-label':'Choose text files', multiple: true, on: { change: async function () { file.disabled = true; again.disabled = true;
                try { await takeAll([].slice.call(file.files)); }
                finally { file.disabled = false; again.disabled = false; file.value = ''; } } } });

        /** One passage, with the words that were found in bold. */
        function passage(h, q) {
            const p = el('p', { class: 'passage' }, P.marks(q, h.item.text).map(function (bit) { return bit.hit ? el('mark', { text: bit.text }) : bit.text; }));
            return el('div', {}, [p, el('p', {}, [el('strong', { text: 'From ' + h.item.source }), h.missed.length ? ' It does not have: ' + H.join(h.missed) + '.' : null])]);
        }
        function show() {
            if (!last) return;
            const r = last.r, n = r.hits.length, shown = r.hits.slice(0, showing);
            found.hidden = false;
            found.replaceChildren.apply(found, shown.length ? shown.map(function (h) { return passage(h, last.q); })
                : [el('p', { text: 'Nothing in these files has those words. Try the words the file itself would use.' })]);
            more.hidden = n <= showing;
            kit.say(says, !n ? '' : P.sayFound(last.q, r, 'passage', 'passages') + (n > showing ? ' The first ' + showing + ' are shown.' : ''));
        }
        function ask() {
            if (!all.length) { kit.say(status, 'Choose at least one file first.', true); return { hits: [], every: true }; }
            const q = P.parseQuery(question.read());
            if (!q.groups.length) {
                last = null; found.hidden = true; more.hidden = true;
                kit.say(says, q.small ? P.sayFound(q, { hits: [] }, 'passage', 'passages') : 'Type at least one word to look for.', true);
                return { hits: [], every: true };
            }
            last = { q: q, r: P.searchPassages(q, all) };
            showing = STEP;
            show();
            if (last.r.hits.length) kit.finish({ did: def.did, by: 'math', minutes: def.minutes });
            return last.r;
        }
        question.node.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); ask(); } });
        kit.panel('Your files', [el('div', { class: 'drop' }, [el('label', { class: 'btn', for: 'files', text: 'Choose text files' }), file, el('p', { class: 'hint', text: 'Select small TXT, Markdown or CSV files up to 25 MiB combined. Larger searches may take a moment.' })]),
            status, el('div', { class: 'actions' }, [again])]);
        question.node.setAttribute('enterkeyhint', 'search');
        question.node.setAttribute('autocomplete', 'off');
        kit.panel('The words you are after', [
            el('div', { class: 'field' }, [el('label', { for: 'q', text: 'Words to look for' }), question.node,
                el('p', { class: 'hint', text: 'Every word must be found. OR in capitals takes either word. A minus sign leaves a word out. Quotation marks keep words exactly as typed. A star finds every word that starts that way: filt*' })]),
            el('div', { class: 'actions' }, [kit.btn('Find it', ask)]), says, found, el('div', { class: 'actions' }, [more])]);
    },
});
