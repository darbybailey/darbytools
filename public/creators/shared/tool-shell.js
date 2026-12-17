/*
 * Darby Tools tool-shell.js
 * ------------------------------------------------------------
 * What the browser tools share: choosing a file, reading it, running a job in the
 * background, drawing a meter, saving a WAV. No audio math here (that is
 * audio-core.js) and no network calls anywhere.
 */
(function (global) {
    'use strict';
    const A = global.DarbyAudio;

    // The whole recording sits in the tab's memory, so there has to be a limit.
    // All channels together: about 17 minutes of stereo or 34 minutes of mono at 48 kHz
    // on a computer, and less than half of that on a phone or a small-memory device.
    const SMALL_DEVICE = (typeof navigator !== 'undefined') &&
        ((navigator.deviceMemory && navigator.deviceMemory <= 4) || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || ''));
    const MAX_TOTAL_SAMPLES = SMALL_DEVICE ? 40e6 : 100e6;
    const MINUS = '−';

    function db(x, digits) {
        if (!isFinite(x)) return 'none';
        const d = digits === undefined ? 1 : digits;
        const r = Number(Math.abs(x).toFixed(d));
        return (x < 0 && r !== 0 ? MINUS : '') + r.toFixed(d);
    }
    function clock(sec) {
        const s = Math.max(0, Math.round(sec));
        return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    }
    function spoken(sec) {
        if (sec < 10) return (Math.round(sec * 10) / 10) + ' seconds';
        const s = Math.round(sec), m = Math.floor(s / 60), r = s % 60;
        if (!m) return s + ' seconds';
        return m + (m === 1 ? ' minute' : ' minutes') + (r ? ' ' + r + (r === 1 ? ' second' : ' seconds') : '');
    }
    function limitText() {
        return 'about ' + Math.floor(MAX_TOTAL_SAMPLES / 48000 / 60) + ' minutes of mono or ' + Math.floor(MAX_TOTAL_SAMPLES / 96000 / 60) + ' minutes of stereo';
    }

    function wireDrop(zone, input, onFile) {
        zone.addEventListener('dragover', function (e) { e.preventDefault(); zone.classList.add('over'); });
        zone.addEventListener('dragleave', function () { zone.classList.remove('over'); });
        zone.addEventListener('drop', function (e) {
            e.preventDefault(); zone.classList.remove('over');
            const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
            if (f) onFile(f);
        });
        input.addEventListener('change', function () {
            const f = input.files && input.files[0];
            if (f) onFile(f);
            input.value = '';
        });
    }

    /** Length of a file without reading all of it. NaN when the browser cannot tell. */
    function probeDuration(file) {
        return new Promise(function (resolve) {
            let settled = false;
            const url = URL.createObjectURL(file);
            const a = new Audio();
            const done = function (v) { if (settled) return; settled = true; URL.revokeObjectURL(url); resolve(v); };
            a.preload = 'metadata';
            a.onloadedmetadata = function () { done(isFinite(a.duration) ? a.duration : NaN); };
            a.onerror = function () { done(NaN); };
            setTimeout(function () { done(NaN); }, 4000);
            a.src = url;
        });
    }

    function fail(code) { const e = new Error(code); e.code = code; return e; }

    /** Turns a file into samples. Plain WAV keeps its own sample rate. Everything else is read at 48 kHz. */
    async function decodeFile(file) {
        // Find out how long the recording is before loading all of it into memory.
        let head = null;
        try { head = A.wavHeader(await file.slice(0, 65536).arrayBuffer()); } catch (e) { head = null; }
        if (head) {
            const frames = Math.min(head.dataBytes, file.size - head.dataOffset) / head.bytesPerFrame;
            if (frames * Math.min(2, head.channels) > MAX_TOTAL_SAMPLES) throw fail('too-long');
        } else {
            const sec = await probeDuration(file);
            if (isFinite(sec) && sec * 48000 > MAX_TOTAL_SAMPLES) throw fail('too-long');
        }
        let buf;
        try { buf = await file.arrayBuffer(); } catch (e) { throw fail('unreadable'); }
        const wav = A.decodeWav(buf);
        let out;
        if (wav) {
            out = { channels: A.firstTwoChannels(wav.channels), sampleRate: wav.sampleRate };
        } else {
            const Ctx = global.AudioContext || global.webkitAudioContext;
            if (!Ctx) throw fail('no-decoder');
            let ctx;
            try { ctx = new Ctx({ sampleRate: 48000 }); } catch (e) { ctx = new Ctx(); }
            try {
                const ab = await new Promise(function (res, rej) {
                    const p = ctx.decodeAudioData(buf, res, rej);
                    if (p && typeof p.catch === 'function') p.catch(rej);
                });
                const chans = [];
                for (let c = 0; c < Math.min(2, ab.numberOfChannels); c++) chans.push(new Float32Array(ab.getChannelData(c)));
                out = { channels: chans, sampleRate: ab.sampleRate };
            } catch (e) {
                throw fail('not-audio');
            } finally {
                if (ctx.close) ctx.close().catch(function () {});
            }
        }
        if (!out.channels.length || !out.channels[0].length) throw fail('not-audio');
        if (out.channels.length * out.channels[0].length > MAX_TOTAL_SAMPLES) throw fail('too-long');
        return out;
    }

    const PROBLEMS = {
        'too-long': function () { return 'That recording is too long for this page. It can hold ' + limitText() + '. Cut it into parts and do one part at a time.'; },
        'not-audio': function () { return 'This page could not read that file as audio. Try a WAV, MP3 or M4A file.'; },
        'unreadable': function () { return 'The browser could not open that file. Pick it again.'; },
        'no-decoder': function () { return 'This browser cannot read audio files here. Try a current version of Chrome, Edge, Safari or Firefox.'; },
        'no-recording': function () { return 'The recording is no longer loaded. Choose the file again.'; },
    };
    function explain(err) {
        const f = PROBLEMS[(err && (err.code || err.message)) || ''];
        return f ? f() : 'Something went wrong on this page. Reload it and try again.';
    }

    /** Runs audio-jobs.js in a background worker, or on the page when workers are missing. */
    function startJobs(workerUrl) {
        let worker = null;
        try { worker = new Worker(workerUrl); } catch (e) { worker = null; }
        let seq = 0;
        const waiting = new Map();
        if (worker) {
            worker.onmessage = function (e) {
                const m = e.data, h = waiting.get(m.id);
                if (!h) return;
                if (m.progress !== undefined) { if (h.onProgress) h.onProgress(m.progress); return; }
                waiting.delete(m.id);
                if (m.error) h.reject(fail(m.error)); else h.resolve(m.result);
            };
            worker.onerror = function () {
                waiting.forEach(function (h) { h.reject(fail('worker')); });
                waiting.clear();
            };
        }
        return {
            background: !!worker,
            call: function (kind, data, transfer, onProgress) {
                if (!worker) {
                    return new Promise(function (resolve, reject) {
                        setTimeout(function () {
                            try { resolve(global.DarbyJobs[kind](data || {}, onProgress).result); }
                            catch (e) { reject(fail(e.message)); }
                        }, 30);
                    });
                }
                return new Promise(function (resolve, reject) {
                    const id = ++seq;
                    waiting.set(id, { resolve: resolve, reject: reject, onProgress: onProgress });
                    worker.postMessage({ id: id, kind: kind, data: data || {} }, transfer || []);
                });
            },
        };
    }

    /** Sends a freshly read recording to the jobs runner. */
    function loadInto(jobs, decoded) {
        return jobs.call('load', { channels: decoded.channels, sampleRate: decoded.sampleRate },
            jobs.background ? decoded.channels.map(function (c) { return c.buffer; }) : []);
    }

    function wavBlobUrl(chunks) {
        return URL.createObjectURL(new Blob(chunks, { type: 'audio/wav' }));
    }
    function baseName(name) {
        return String(name || 'recording').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[^\w .\-()]+/g, '_').slice(0, 80) || 'recording';
    }

    // ------------------------------------------------------------
    // The dial: a ruler with a needle. One drawing for every meter on the site.
    //   opts { min, max, value, zone:[lo,hi], majors:[numbers], minorStep, label, bad, unit }
    // Returns an <svg>. Move the needle later with setNeedle(svg, value).
    // ------------------------------------------------------------
    const NS = 'http://www.w3.org/2000/svg';
    const DW = 600, PAD = 10;
    function el(name, attrs) {
        const n = document.createElementNS(NS, name);
        for (const k in attrs) n.setAttribute(k, attrs[k]);
        return n;
    }
    function dial(opts) {
        const min = opts.min, max = opts.max;
        const x = function (v) { return PAD + (DW - 2 * PAD) * (Math.min(max, Math.max(min, v)) - min) / (max - min); };
        const pct = function (v) { return (x(v) / DW * 100).toFixed(3) + '%'; };
        const wrap = document.createElement('div');
        wrap.className = 'dial';
        wrap.setAttribute('role', 'img');
        wrap.setAttribute('aria-label', opts.label || '');
        const svg = el('svg', { viewBox: '0 0 ' + DW + ' 40', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
        if (opts.zone) svg.appendChild(el('rect', { class: 'zone', x: x(opts.zone[0]), y: 8, width: Math.max(0, x(opts.zone[1]) - x(opts.zone[0])), height: 32 }));
        const step = opts.minorStep || (max - min) / 60;
        const majors = opts.majors || [];
        for (let v = min; v <= max + 1e-9; v += step) {
            const major = majors.some(function (m) { return Math.abs(m - v) < step / 2; });
            svg.appendChild(el('line', { class: 'tick' + (major ? ' major' : ''), x1: x(v), x2: x(v), y1: major ? 4 : 20, y2: 40 }));
        }
        wrap.appendChild(svg);
        const needle = document.createElement('div');
        needle.className = 'needle';
        wrap.appendChild(needle);
        const marks = document.createElement('div');
        marks.className = 'marks';
        marks.setAttribute('aria-hidden', 'true');
        majors.forEach(function (m, i) {
            const t = document.createElement('span');
            if (i === 0) t.className = 'first'; else if (i === majors.length - 1) t.className = 'last';
            t.style.left = pct(m);
            t.textContent = opts.format ? opts.format(m) : String(m);
            marks.appendChild(t);
        });
        wrap.appendChild(marks);
        wrap._pct = pct;
        wrap._needle = needle;
        wrap._min = min;
        setNeedle(wrap, opts.value === undefined ? min : opts.value, !!opts.bad);
        return wrap;
    }
    function setNeedle(wrap, value, bad) {
        if (!wrap || !wrap._needle) return;
        wrap._needle.style.left = wrap._pct(isFinite(value) ? value : wrap._min);
        if (bad !== undefined) wrap._needle.className = 'needle' + (bad ? ' bad' : '');
    }
    const dbMarks = function (m) { return m === 0 ? '0' : MINUS + Math.abs(m); };

    global.DarbyShell = {
        MAX_TOTAL_SAMPLES: MAX_TOTAL_SAMPLES, db: db, clock: clock, spoken: spoken, limitText: limitText,
        wireDrop: wireDrop, probeDuration: probeDuration, decodeFile: decodeFile, explain: explain,
        startJobs: startJobs, loadInto: loadInto, wavBlobUrl: wavBlobUrl, baseName: baseName,
        dial: dial, setNeedle: setNeedle, dbMarks: dbMarks,
    };
})(typeof window !== 'undefined' ? window : globalThis);
