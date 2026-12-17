// Go Live Kit: a desk for going live. Type one line about tonight, and the posts, the checks, the countdown and the clock are ready.
// needs: audio
// stays: camera
const DARBY_LIVE_DESK_SCRIPT = new URL('../shared/live-desk.js', document.currentScript.src).href;
DarbyKit.tool({
    did: 'You prepared your live desk.',
    minutes: 20,
    by: 'you',
    notes: [
        ['What the desk does', 'You type one line: what the stream is about. From that it writes the three posts people forget (before, during and after), checks how you look and sound, counts down to the start, and keeps the clock and your notes in front of you while you are on.'],
        ['What it does not do', 'It does not start a broadcast or verify that you are live. You manage stream delivery in X or your encoder. "I am live" records your own report, not a confirmation from X.'],
        ['The camera and the microphone', 'The preparation preview and short microphone check stay in this browser. The check discards its take. These checks stop when you leave the page or report that you are live. Separate studio controls record locally only when you choose Record.'],
        ['Posting', '"Post on X" opens X with the words already written. You read them and press Post there. Nothing is posted for you.'],
        ['From a phone or a computer', 'Check current account eligibility and stream setup in X. This desk does not verify your account or store a stream key. Keep the clock and notes on the device or screen that suits your setup.'],
        ['Next time', '"Keep this on this device" remembers your show, your usual time and your notes, so next time you type one line.'],
    ],
    mount: function (root, kit) {
        const el = kit.el, H = kit.H, def = this;
        const kept = DarbyKeep.get('go-live-kit', null);
        const k = kept || {};
        const pad = function (n) { return String(n).padStart(2, '0'); };
        let disposed = false;
        const releaseExtras = [], waits = new Set();
        function nextHalfHour() {
            const d = new Date(Date.now() + 30 * 60000);
            d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
            return pad(d.getHours()) + ':' + pad(d.getMinutes());
        }
        let state = 'before';            // before, live, done
        const LENGTHS = [['15', '15 minutes'], ['30', '30 minutes'], ['45', '45 minutes'], ['60', '1 hour'], ['90', '1 hour 30 minutes']];

        // ---- the bar that stays in view: how long until you are live, or how long you have been on ----
        const bar = el('button', { class: 'desk-bar', type: 'button', title: 'Go to the clock' });
        root.appendChild(bar);

        // ---- tonight: one line to type. Everything else is set once. ----
        const setA = kit.fields([{ id: 'about', label: 'What is tonight about?', placeholder: 'Three questions I get every week about sourdough' }]);
        const setB = kit.fields([
            { id: 'at', label: 'You start at', type: 'time', value: k.at || nextHalfHour() },
            { id: 'mins', label: 'For', type: 'pick', value: String(k.mins || 30), options: LENGTHS },
        ]);
        setB.node.classList.add('pair');
        const setC = kit.fields([
            { id: 'show', label: 'Your show, or your name', value: k.show || kit.deskValue('org|name') },
            { id: 'notes', label: 'Notes to keep in front of you', type: 'area', lines: 4, hint: 'A few words on each line. They show in large type while you are live.', value: k.notes || '' },
        ]);
        const parts = [setA, setB, setC];
        const set = {
            read: function () { return Object.assign.apply(Object, [{}].concat(parts.map(function (p) { return p.read(); }))); },
            write: function (v) { parts.forEach(function (p) { p.write(v); }); },
        };
        const onceSays = el('span');
        const once = el('details', { class: 'from-desk' }, [el('summary', {}, [onceSays, el('span', { class: 'change', text: kit.WORDS.deskChange })]), setC.node]);
        function onceLine() {
            const v = setC.read(), n = v.notes.split('\n').filter(function (x) { return x.trim(); }).length;
            onceSays.textContent = v.show || n ? (v.show ? v.show + '. ' : '') + (n ? H.plural(n, 'note') + ' for while you are live. ' : 'No notes yet. ') : 'Your show, and notes for while you are live. ';
        }
        const tonight = kit.panel('Tonight', [setA.node, setB.node, once], { id: 'tonight' });
        kit.keepLine(once, function () { const v = set.read(); return { show: v.show, at: v.at, mins: Number(v.mins), notes: v.notes }; });
        if (kept) once.appendChild(el('p', { class: 'hint', text: 'Your show, your usual time and your notes were filled in from what this device kept for you.' }));

        /** The start as a moment: today at that time, or tomorrow once it is more than half an hour gone. */
        function startAt(hhmm, now) {
            const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '');
            const n = now || new Date();
            if (!m) return null;
            const d = new Date(n.getFullYear(), n.getMonth(), n.getDate(), Number(m[1]), Number(m[2]), 0, 0);
            if (d.getTime() < n.getTime() - 30 * 60000) d.setDate(d.getDate() + 1);
            return d;
        }
        const isToday = function (d, now) { const n = now || new Date(); return d.getDate() === n.getDate() && d.getMonth() === n.getMonth(); };

        // ---- the posts, written ----
        function words(v, now) {
            const about = v.about.trim().replace(/[.!?]+$/, '');
            const when = startAt(v.at, now);
            const day = when ? (isToday(when, now) ? 'today' : 'tomorrow') : 'today';
            const length = (LENGTHS.filter(function (o) { return o[0] === String(v.mins); })[0] || LENGTHS[1])[1];
            const show = v.show.trim().replace(/[.!?]+$/, '');
            return {
                title: H.cap(about),
                before: (show ? show + '. ' : '') + 'Going live ' + day + ' at ' + H.time(v.at) + ': ' + about + '. About ' + length + '. Come and say hello.',
                live: 'Live now: ' + about + '. Come in and say hello.',
                after: 'Thank you for spending time with ' + about + '. I will share a replay link if one is available.',
            };
        }
        const CARDS = [
            ['before', 'Before: tell people it is happening', 'Post it when you sit down to get ready.'],
            ['live', 'During: tell the other places you post', 'Review this draft after you have confirmed that your broadcast is live.'],
            ['after', 'After: thank them', 'Post it when you have ended. It is the one most people skip.'],
        ];
        const cards = {};
        const titleOut = el('output', { class: 'title-out' });
        const titleStatus = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const postsHint = el('p', { text: 'Type what it is about, above, and your posts are written here.' });
        const postsBody = el('div', { class: 'posts', hidden: true }, [
            el('div', { class: 'post' }, [el('h3', { text: 'The title to type into X' }), titleOut,
                el('div', { class: 'actions' }, [kit.btn('Copy the title', async function () { kit.say(titleStatus, (await kit.copy(titleOut.textContent)) ? 'Copied.' : 'Select the title and copy it by hand.'); }, true)]), titleStatus]),
        ]);
        CARDS.forEach(function (c) {
            const area = el('textarea', { rows: 3, 'aria-label': c[1] });
            const link = el('a', { class: 'btn', target: '_blank', rel: 'noopener', text: 'Post on X' });
            const size = el('p', { class: 'status' });
            const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
            const card = { area: area, link: link, size: size, edited: false, made: '' };
            const fresh = function () {
                const n = area.value.length;
                const blank = !area.value.trim();
                if (blank) link.removeAttribute?.('href');
                else link.href = 'https://x.com/intent/tweet?text=' + encodeURIComponent(area.value);
                link.setAttribute('aria-disabled', String(blank));
                for (const action of acts.slice(1)) action.disabled = blank;
                kit.say(size, blank ? 'Type a draft or add a show topic to enable sharing.' : n + ' characters. Check the current limit for your account in X.');
                if (area.offsetParent) { area.style.height = 'auto'; area.style.height = (area.scrollHeight + 4) + 'px'; }      // show all of it
            };
            card.fresh = fresh;
            area.addEventListener('input', function () { card.edited = area.value !== card.made; fresh(); });
            const acts = [link, kit.btn('Copy', async function () { kit.say(status, (await kit.copy(area.value)) ? 'Copied. Paste it wherever you post.' : 'Select the words and copy them by hand.'); }, true)];
            if (navigator.share) acts.push(kit.btn('Share', async function () { const r = await kit.share(area.value); kit.say(status, r === 'shared' ? 'Sent.' : (r === 'copied' ? 'Copied.' : '')); }, true));
            card.node = el('div', { class: 'post', id: 'post-' + c[0] }, [el('h3', { text: c[1] }), el('p', { class: 'hint', text: c[2] }), area, size, el('div', { class: 'actions' }, acts), status]);
            cards[c[0]] = card;
            postsBody.appendChild(card.node);
        });
        let showAll = false;
        const moreSays = el('p', { class: 'hint', text: 'The "live now" post and the thank-you post are written too. Each one is put in front of you when its moment comes.' });
        const moreBtn = kit.btn('Show all three now', function () { showAll = true; stage(); }, true);
        const more = el('div', { class: 'post' }, [moreSays, el('div', { class: 'actions' }, [moreBtn])]);
        postsBody.appendChild(more);
        const posts = kit.panel('Your posts, written', [postsHint, postsBody], { id: 'posts' });
        /** Before the stream only the first post shows, unless the person asks for all three. */
        function stage() {
            const early = state === 'before' && !showAll;
            if (postsBody.contains(cards.live.node)) cards.live.node.hidden = early;
            if (postsBody.contains(cards.after.node)) cards.after.node.hidden = early;
            more.hidden = !early;
            CARDS.forEach(function (c) { cards[c[0]].fresh(); });
        }

        function refresh() {
            const v = set.read();
            onceLine();
            const has = !!v.about.trim();
            postsHint.hidden = has; postsBody.hidden = !has;
            if (!has) {
                // The live and closing cards can appear beside the clock without a topic.
                titleOut.textContent = '';
                for (const card of Object.values(cards)) {
                    if (!card.edited) card.area.value = card.made = '';
                    card.fresh();
                }
                return;
            }
            const w = words(v);
            titleOut.textContent = w.title;
            CARDS.forEach(function (c) {
                const card = cards[c[0]];
                if (!card.edited) { card.area.value = w[c[0]]; card.made = w[c[0]]; }
            });
            stage();
        }
        tonight.addEventListener('input', refresh);
        tonight.addEventListener('change', refresh);

        // ---- how you look and sound ----
        function lightWords(l) {
            if (l.all < 55) return { text: 'It is dark. Face a window, or put a lamp in front of you.', bad: true };
            if (l.edges > 150 && l.middle < l.edges * 0.6) return { text: 'The light is behind you. Turn so that it falls on your face.', bad: true };
            if (l.all > 215) return { text: 'The picture is very bright. Step back from the light a little.', bad: true };
            return { text: 'The light is good. Put your eyes near the line.', bad: false };
        }
        function soundWords(a) {
            if (!a.heard) return { text: 'I could not hear you. Check that the right microphone is chosen, then try again.', bad: true };
            const room = a.room === 'noisy' ? ' The room is noisy. Close a door or a window if you can.' : (a.room === 'some' ? ' There is a little room noise. Most people will not notice.' : ' The room is quiet.');
            if (a.level === 'clipping') return { text: 'You are too loud, and the sound is breaking up. Move back, or turn the microphone down.' + room, bad: true };
            if (a.level === 'hot') return { text: 'You are a little too loud. Move back a hand\'s width.' + room, bad: true };
            if (a.level === 'low') return { text: 'You are too quiet. Move closer to the microphone.' + room, bad: true };
            return { text: 'Your voice is at a good level.' + room, bad: a.room === 'noisy' };
        }
        const lookBox = el('div', { class: 'look-box', hidden: true });
        const lookSays = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const soundSays = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        let cam = null, lookTimer = null, listening = false, cameraPending = false, cameraTicket = 0, micTicket = 0, micTake = null;
        function camOff() {
            if (lookTimer) clearInterval(lookTimer);
            if (cam) cam.stop();
            cam = null; lookTimer = null;
            lookBox.hidden = true; lookBox.replaceChildren();
            camBtn.textContent = 'See how I look';
            kit.say(lookSays, '');
        }
        const camBtn = kit.btn('See how I look', async function () {
            if (disposed) return;
            if (cam || cameraPending) { cameraTicket++; cameraPending = false; camOff(); return; }
            cameraPending = true;
            const ticket = ++cameraTicket;
            camBtn.textContent = 'Cancel camera request';
            let opened;
            try { opened = await kit.camera(); }
            catch (e) { if (!disposed && ticket === cameraTicket) { cameraPending = false; camOff(); kit.say(lookSays, e.message, true); } return; }
            if (disposed || ticket !== cameraTicket || document.hidden) { opened.stop(); if (!disposed && ticket === cameraTicket) { cameraPending = false; camOff(); } return; }
            cameraPending = false; cam = opened;
            lookBox.replaceChildren(cam.video, el('i', { class: 'eye-line', 'aria-hidden': 'true' }));
            lookBox.hidden = false;
            camBtn.textContent = 'Turn off the camera';
            kit.say(lookSays, 'Only you can see this. Nothing is recorded.');
            lookTimer = setInterval(function () { const l = cam && cam.light(); if (l) { const w = lightWords(l); kit.say(lookSays, w.text, w.bad); } }, 1000);
        });
        // X needs the camera. When the person leaves this page for X, the camera here lets go of it.
        function cancelMic() {
            micTicket++;
            if (micTake) { micTake.stop(); micTake = null; }
            listening = false; soundBtn.disabled = false;
        }
        function hidden() {
            if (!document.hidden) return;
            if (cam || cameraPending) { cameraTicket++; cameraPending = false; camOff(); kit.say(lookSays, 'The preparation camera turned itself off when you left this page, so another app can use it.'); }
            if (listening) { cancelMic(); kit.say(soundSays, 'The preparation microphone check stopped when you left this page.'); }
        }
        document.addEventListener('visibilitychange', hidden);
        const wait = function (ms) { return new Promise(function (resolve) { const item = { timer: null, resolve: resolve }; item.timer = setTimeout(function () { waits.delete(item); resolve(true); }, ms); waits.add(item); }); };
        const soundBtn = kit.btn('Check my sound', async function () {
            if (disposed || listening) return;
            listening = true; soundBtn.disabled = true;
            const ticket = ++micTicket;
            try {
                const rec = await kit.record({ maxSec: 7 });
                if (disposed || ticket !== micTicket || document.hidden) { rec.stop(); return; }
                micTake = rec;
                kit.say(soundSays, 'Stay quiet for two seconds.');
                await wait(2200);
                if (disposed || ticket !== micTicket) return;
                kit.say(soundSays, 'Now talk the way you will when you are live. Say what tonight is about.');
                await wait(4000);
                if (disposed || ticket !== micTicket) return;
                const take = rec.stop(), fs = take.sampleRate, x = take.channels[0], cut = Math.min(x.length, Math.round(2 * fs));
                micTake = null;
                const w = soundWords(DarbyAudio.assessMic(x.subarray(0, cut), x.subarray(cut), fs));
                kit.say(soundSays, w.text, w.bad);
            } catch (e) { if (!disposed && ticket === micTicket) kit.say(soundSays, e.message, true); }
            finally { if (ticket === micTicket) { if (micTake) { micTake.stop(); micTake = null; } listening = false; soundBtn.disabled = false; } }
        }, true);
        kit.panel('How you look and sound', [
            el('div', { class: 'actions' }, [camBtn, soundBtn]),
            lookBox, lookSays, soundSays,
            el('p', { class: 'hint' }, ['For a full report on your microphone and your room, open ', el('a', { href: '#mic-check', text: 'Mic Check' }), '.']),
        ], { id: 'look' });

        // ---- the four things only you can do ----
        const TICKS = ['I checked current broadcast eligibility and settings in X.', 'My device has enough power for the session.', 'I checked notifications and interruptions.', 'My camera or phone is supported steadily at a useful height.'];
        kit.panel('Before you press Live', [el('div', { class: 'check-list' }, TICKS.map(function (t) {
            return el('label', {}, [el('input', { type: 'checkbox' }), el('span', { text: t })]);
        }))], { id: 'ticks' });

        // ---- the clock ----
        const clock = el('p', { class: 'big', role: 'timer' });
        const under = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const prompter = el('div', { class: 'read-big prompter', hidden: true });
        const liveBox = el('div', { class: 'stack', hidden: true });
        const afterBox = el('div', { class: 'stack', hidden: true });
        let began = 0, ticker = null, awake = null, said = '';
        const span = function (ms) {
            const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
            return (h ? h + ':' + pad(m) : String(m)) + ':' + pad(s % 60);
        };
        function tell(text, bad) { if (text !== said) { said = text; kit.say(under, text, bad); } }
        function tick(now) {
            const n = now || new Date(), v = set.read();
            if (state === 'before') {
                const when = startAt(v.at, n);
                if (!when) { clock.textContent = ''; bar.textContent = 'Set a start time'; tell('Set a start time above.'); return; }
                const left = when.getTime() - n.getTime();
                if (left > 0) { clock.textContent = span(left); bar.textContent = 'Live in ' + span(left); tell('until you are live, at ' + H.time(v.at) + (isToday(when, n) ? ' today.' : ' tomorrow.')); }
                else { clock.textContent = 'It is time.'; bar.textContent = 'It is time. Go live.'; tell('Open X, press Live, then come back and press "I am live".'); }
            } else if (state === 'live') {
                const gone = n.getTime() - began, left = Number(v.mins) * 60000 - gone;
                clock.textContent = span(gone);
                bar.textContent = 'Reported live ' + span(gone) + (left > 0 ? ', ' + span(left) + ' left' : ', over time');
                bar.classList.toggle('warn', left <= 5 * 60000);
                if (left > 5 * 60000) tell(span(left) + ' left of your ' + H.minutes(Number(v.mins)) + '.');
                else if (left > 0) tell('Under five minutes left. Start wrapping up.', true);
                else tell('That is your time. Thank them, and say when you will be live next.', true);
            }
        }
        const liveBtn = kit.btn('I am live', async function () {
            if (disposed || state !== 'before') return;
            const v = set.read();
            state = 'live'; began = Date.now(); said = '';
            const lines = ['Say your name.', 'Say what this is, in one sentence.', 'Say how long you will be on.'].concat(v.notes.split('\n').map(function (s) { return s.trim(); }).filter(Boolean));
            prompter.replaceChildren.apply(prompter, lines.map(function (t, i) { return el('p', { class: i < 3 ? 'opening' : null, text: t }); }));
            prompter.hidden = false;
            liveBtn.hidden = true; openX.hidden = true; xHint.hidden = true; endBtn.hidden = false;
            camOff();
            cameraTicket++; cameraPending = false; cancelMic();
            cards.live.node.hidden = false;
            liveBox.replaceChildren(el('p', { class: 'hint', text: 'When you have a moment, or if someone is helping you:' }), cards.live.node);
            liveBox.hidden = false;
            stage();
            tick();
            clock.scrollIntoView({ behavior: 'smooth', block: 'start' });
            const lock = await kit.stayAwake();
            if (disposed || state !== 'live') { if (lock && lock.release) lock.release().catch(function () {}); }
            else awake = lock;
        });
        const endBtn = kit.btn('I have ended', function () {
            if (disposed || state !== 'live') return;
            const minutes = Math.max(1, Math.round((Date.now() - began) / 60000));
            state = 'done';
            if (ticker) clearInterval(ticker);
            if (awake && awake.release) awake.release().catch(function () {});
            awake = null;
            endBtn.hidden = true; prompter.hidden = true; liveBox.hidden = true; bar.hidden = true;
            cards.after.node.hidden = false;
            clock.replaceChildren(H.minutes(minutes), el('small', { text: 'in your live-desk session.' }));
            tell('');
            afterBox.replaceChildren(
                el('p', { text: 'One thing left: thank the people who came.' }),
                cards.after.node,
                el('p', {}, [el('a',{href:'../index.html',text:'Browse DarbyTools'})]));
            afterBox.hidden = false;
            cards.after.fresh();
            kit.finish({ did: 'You finished your live-desk session: ' + H.minutes(minutes) + '.', by: 'you', minutes: def.minutes });
        });
        endBtn.hidden = true;
        const openX = el('a', { class: 'btn quiet', href: 'https://x.com/', target: '_blank', rel: 'noopener', text: 'Open X' });
        const xHint = el('p', { class: 'hint' }, ['X moves the Live button from time to time. ', el('a', { href: 'https://help.x.com/en/using-x/x-live', target: '_blank', rel: 'noopener', text: 'X\'s own steps are here' }), '.']);
        const clockPanel = kit.panel('The clock', [
            clock, under,
            el('p', { class: 'hint', text: 'The timer records your own status. This page does not receive live or ended confirmations from X.' }),
            el('div', { class: 'actions' }, [liveBtn, endBtn, openX]),
            prompter, liveBox, afterBox, xHint,
        ], { id: 'clock' });

        bar.addEventListener('click', function () {
            const heading = clockPanel.querySelector('h2') || clockPanel;
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
            clockPanel.scrollIntoView({ block: 'start' });
        });
        refresh();
        tick();
        ticker = setInterval(tick, 500);

        function dispose() {
            if (disposed) return;
            disposed = true; cameraTicket++; cameraPending = false;
            camOff(); cancelMic();
            if (ticker) clearInterval(ticker);
            ticker = null;
            waits.forEach(function (item) { clearTimeout(item.timer); item.resolve(false); }); waits.clear();
            if (awake && awake.release) awake.release().catch(function () {});
            awake = null;
            document.removeEventListener('visibilitychange', hidden);
            releaseExtras.splice(0).forEach(function (fn) { try { fn(); } catch (_) {} });
        }
        window.addEventListener('pagehide', dispose, { once: true });
        root.addEventListener('darby:dispose', dispose, { once: true });
        def.operator = { dispose: dispose, getShow: set.read, isDisposed: function () { return disposed; } };

        // Optional browser studio: this is local preview/recording, not stream transport.
        const studioStatus = el('p', { class: 'status', role: 'status', text: 'Opening the local studio controls…' });
        root.appendChild(studioStatus);
        const studioHooks = {
            registerCleanup: function (fn) { if (typeof fn !== 'function') return; if (disposed) fn(); else releaseExtras.push(fn); },
            reportStatus: function (text) { if (!disposed) kit.say(studioStatus, text); },
            getShow: function () { return set.read(); },
            isDisposed: function () { return disposed; }
        };
        async function attachStudio() {
            if (disposed) return;
            if (!window.DarbyLiveDesk || typeof window.DarbyLiveDesk.mount !== 'function') throw new Error('Studio module is unavailable.');
            const cleanup = await window.DarbyLiveDesk.mount(root, kit, studioHooks);
            if (typeof cleanup === 'function') studioHooks.registerCleanup(cleanup);
            if (!disposed) kit.say(studioStatus, 'Local studio ready. Broadcasting remains in X or your encoder.');
        }
        if (window.DarbyLiveDesk) { attachStudio().catch(function (e) { if (!disposed) kit.say(studioStatus, 'Local studio unavailable: ' + e.message, true); }); }
        else {
            const script = document.createElement('script');
            script.src = DARBY_LIVE_DESK_SCRIPT;
            script.onload = function () { attachStudio().catch(function (e) { if (!disposed) kit.say(studioStatus, 'Local studio unavailable: ' + e.message, true); }); };
            script.onerror = function () { if (!disposed) kit.say(studioStatus, 'Local studio did not load. The preparation tools remain available.', true); };
            document.head.appendChild(script);
        }

        def.check = async function () {
            if (!postsBody.hidden || postsHint.hidden) throw new Error('with nothing typed there should be no posts yet');
            if (once.open) throw new Error('the set-once boxes should start folded away');
            if (!/^Live in \d/.test(bar.textContent) && !/^It is time/.test(bar.textContent)) throw new Error('the bar should count down: ' + bar.textContent);
            if (!/^\d{2}:(00|30)$/.test(set.read().at)) throw new Error('the start time should begin on a half hour: ' + set.read().at);
            // one line, and the posts are written
            set.write({ about: 'three questions I get every week about sourdough.', show: 'River Road Bakery', at: '19:00', mins: '30', notes: 'Starter\nFlour\n\nOven' });
            refresh();
            const noon = new Date(2026, 10, 14, 12, 0, 0), w = words(set.read(), noon);
            if (w.title !== 'Three questions I get every week about sourdough') throw new Error('the title is wrong: ' + w.title);
            if (!/^River Road Bakery\. Going live today at 7:00\sPM: three questions I get every week about sourdough\. About 30 minutes\. Come and say hello\.$/.test(w.before)) throw new Error('the first post is wrong: ' + w.before);
            if (!/tomorrow/.test(words(set.read(), new Date(2026, 10, 14, 20, 0, 0)).before)) throw new Error('a start time that has gone by should mean tomorrow');
            if (!/today/.test(words(set.read(), new Date(2026, 10, 14, 19, 20, 0)).before)) throw new Error('twenty minutes late is still today');
            for (const id of ['before', 'live', 'after']) {
                const c = cards[id], text = c.area.value;
                if (text.length < 40 || text.length > 280 || /undefined|NaN|\.\./.test(text)) throw new Error('the "' + id + '" post is not right: ' + text);
                if (c.link.href.indexOf('https://x.com/intent/tweet?text=') !== 0 || decodeURIComponent(c.link.href.split('text=')[1]) !== text) throw new Error('the "' + id + '" link does not carry the post');
            }
            // before the stream only the first post is shown, and each box shows all of its words
            if (cards.before.node.hidden || !cards.live.node.hidden || !cards.after.node.hidden || more.hidden) throw new Error('only the first post should show before the stream');
            if (cards.before.area.scrollHeight > cards.before.area.clientHeight + 6) throw new Error('the first post is cut off');
            if (!/^River Road Bakery\. 3 notes for while you are live\./.test(onceSays.textContent)) throw new Error('the set-once line reads: ' + onceSays.textContent);
            moreBtn.click();
            if (cards.live.node.hidden || cards.after.node.hidden || !more.hidden) throw new Error('"Show all three now" did not show them');
            // a post the person has reworded is left alone
            cards.live.area.value = 'My own words.'; cards.live.area.dispatchEvent(new Event('input'));
            set.write({ about: 'bread' }); refresh();
            if (cards.live.area.value !== 'My own words.' || !/bread/.test(cards.before.area.value)) throw new Error('a reworded post was overwritten');
            // the light and the sound are judged in plain words
            if (!lightWords({ all: 30, middle: 30, edges: 30 }).bad || !/behind you/.test(lightWords({ all: 150, middle: 70, edges: 180 }).text) || lightWords({ all: 120, middle: 125, edges: 118 }).bad) throw new Error('the light is judged wrongly');
            const fs = 48000, talk = kit.testTalk(4, { level: 0.12 }).channels[0], hush = new Float32Array(2 * fs);
            for (let i = 0, seed = 11; i < hush.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; hush[i] = (seed / 0x7fffffff - 0.5) * 0.0006; }    // an empty room
            const good = soundWords(DarbyAudio.assessMic(hush, talk, fs));
            if (good.bad || !/good level/.test(good.text)) throw new Error('a good voice was judged: ' + good.text);
            const faint = soundWords(DarbyAudio.assessMic(hush, kit.testTalk(4, { level: 0.012 }).channels[0], fs));
            if (!faint.bad || !/too quiet/.test(faint.text)) throw new Error('a faint voice was judged: ' + faint.text);
            if (!soundWords(DarbyAudio.assessMic(hush, hush, fs)).bad) throw new Error('silence was judged as a voice');
            // the camera shows a picture and measures the light; nothing is recorded
            let note = 'camera not tried';
            if (navigator.mediaDevices && !window.DARBY_PREVIEW) {
                camBtn.click();
                for (let i = 0; i < 40 && !(cam && cam.light()); i++) await wait(100);
                if (!cam || !cam.light()) throw new Error('the camera gave no picture');
                const l = cam.light();
                if (!(l.all >= 0 && l.all <= 255) || lookBox.hidden) throw new Error('the light was not measured');
                note = 'camera light ' + Math.round(l.all);
                camBtn.click();
                if (cam || !lookBox.hidden) throw new Error('the camera did not turn off');
                // leaving the page for X lets go of the camera, so X can have it
                camBtn.click();
                for (let i = 0; i < 40 && !cam; i++) await wait(100);
                if (!cam) throw new Error('the camera did not open a second time');
                Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return true; } });
                document.dispatchEvent(new Event('visibilitychange'));
                delete document.hidden;
                if (cam || !lookBox.hidden || !/turned itself off/.test(lookSays.textContent)) throw new Error('the camera stayed on after the person left the page');
                note += ', let go of when the page is left';
            }
            // the clock: before, live, ended
            tick(new Date(2026, 10, 14, 18, 58, 30));
            if (clock.textContent !== '1:30' || !/7:00\sPM today/.test(under.textContent)) throw new Error('the countdown reads ' + clock.textContent + ' ' + under.textContent);
            tick(new Date(2026, 10, 14, 19, 0, 5));
            if (clock.textContent !== 'It is time.') throw new Error('at the start time the clock reads ' + clock.textContent);
            liveBtn.click();
            await wait(50);
            if (state !== 'live' || prompter.children.length !== 6 || prompter.hidden) throw new Error('going live did not show the notes: ' + prompter.children.length);
            if (liveBox.hidden || !liveBox.contains(cards.live.node)) throw new Error('the "live now" post was not put by the clock');
            began = Date.now() - 26 * 60000;
            tick();
            if (!/^26:0\d$/.test(clock.textContent) || !/Under five minutes/.test(under.textContent)) throw new Error('on air the clock reads ' + clock.textContent + ' ' + under.textContent);
            if (!/^Reported live 26:0\d, 3:5\d left$|^Reported live 26:0\d, 4:00 left$/.test(bar.textContent)) throw new Error('reported-live timer reads ' + bar.textContent);
            endBtn.click();
            const last = document.getElementById('last');
            if (!last || last.querySelector('h2').textContent !== 'You finished your live-desk session: 26 minutes.') throw new Error('ending did not bring the last screen');
            if (afterBox.hidden || !afterBox.contains(cards.after.node)) throw new Error('the thank-you post was not put in front of the person');
            // kept only when asked
            if (DarbyKeep.get('go-live-kit', null)) throw new Error('the show was kept before the button was pressed');
            once.open = true;
            [].filter.call(tonight.querySelectorAll('button'), function (b) { return b.textContent === 'Keep this on this device'; })[0].click();
            const saved = DarbyKeep.get('go-live-kit', {});
            if (saved.show !== 'River Road Bakery' || saved.at !== '19:00' || saved.about !== undefined) throw new Error('the show was not kept as it should be');
            return 'posts written from one line, light and sound judged, ' + note + ', clock ran to the last screen';
        };
    },
});
