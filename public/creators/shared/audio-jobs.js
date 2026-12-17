/*
 * Darby Tools audio-jobs.js
 * ------------------------------------------------------------
 * The few whole jobs the pages ask for, built from audio-core.js.
 * The same file runs inside the background worker (audio-worker.js) and, when a
 * browser has no workers, on the page itself. No DOM here.
 *
 * A job gets a plain data object and returns { result, transfer? }.
 * `transfer` lists buffers handed over to the page without copying them.
 *
 * The recording is kept in `held` between jobs so a long file crosses to the
 * worker once. `level` and `trim` change it in place and then let it go.
 */
(function (global) {
    'use strict';
    const A = global.DarbyAudio || (typeof require === 'function' ? require('./audio-core.js') : null);
    let held = null;

    function need() {
        if (!held) throw new Error('no-recording');
        return held;
    }

    const jobs = {
        load(d) {
            held = { channels: A.firstTwoChannels(d.channels), sampleRate: d.sampleRate };
            return { result: { durationSec: held.channels[0].length / held.sampleRate, channels: held.channels.length, sampleRate: held.sampleRate } };
        },
        measure() {
            const h = need();
            const m = A.measureLoudness(h.channels, h.sampleRate);
            return { result: { lufs: m.integrated, truePeakDb: A.linToDb(A.truePeak(h.channels)), durationSec: m.durationSec, channels: h.channels.length } };
        },
        level(d, onProgress) {
            const h = need();
            const report = A.levelAudio(h.channels, h.sampleRate, { targetLufs: d.targetLufs, ceilingDb: d.ceilingDb, onProgress });
            if (!report.ok) return { result: { report } };
            const wav = A.wavChunks(h.channels, h.sampleRate);
            held = null;
            return { result: { report, wav }, transfer: wav };
        },
        pauses() {
            const h = need();
            const len = Math.max(1, Math.round(h.sampleRate * 0.01));
            const frames = A.frameLevelsDb(h.channels, h.sampleRate, 10);
            return {
                result: { frames, frameSec: len / h.sampleRate, thresholdDb: A.autoPauseThresholdDb(frames), durationSec: h.channels[0].length / h.sampleRate },
                transfer: [frames.buffer],
            };
        },
        trim(d) {
            const h = need();
            const out = A.trimPauses(h.channels, h.sampleRate, d.cuts, { fadeMs: 12 });
            const wav = A.wavChunks(out.channels, h.sampleRate);
            held = null;
            return { result: { durationSec: out.durationSec, wav }, transfer: wav };
        },
        drop() { held = null; return { result: true }; },

        // ---- the newer tools ----
        /** Where the liveliest stretch of `seconds` is. Leaves the recording loaded. */
        liveliest(d) {
            const h = need();
            const len = Math.max(1, Math.round(h.sampleRate * 0.01));
            const frames = A.frameLevelsDb(h.channels, h.sampleRate, 10);
            return { result: A.liveliest(frames, len / h.sampleRate, d.seconds, A.autoPauseThresholdDb(frames)) };
        },
        /** A copy of one stretch, as a WAV. Leaves the recording loaded, so another stretch can be cut. */
        cut(d) {
            const h = need();
            const out = A.cut(h.channels, h.sampleRate, d.start, d.end, 15);
            const wav = A.wavChunks(out, h.sampleRate);
            return { result: { durationSec: out[0].length / h.sampleRate, wav }, transfer: wav };
        },
        clean(d) {
            const h = need();
            const report = { hum: null, hiss: null };
            if (d.hum !== false) {
                report.hum = A.findHum(h.channels, h.sampleRate);
                if (report.hum.base) A.removeHumInPlace(h.channels, h.sampleRate, report.hum.base);
            }
            if (d.hiss !== false) report.hiss = A.reduceNoiseInPlace(h.channels, h.sampleRate, { strengthDb: d.strengthDb });
            const wav = A.wavChunks(h.channels, h.sampleRate);
            held = null;
            return { result: { report, wav }, transfer: wav };
        },
        audiobookCheck() {
            const h = need();
            return { result: A.audiobookCheck(h.channels, h.sampleRate) };
        },
        audiobookFix(d, onProgress) {
            const h = need();
            const report = A.audiobookFix(h.channels, h.sampleRate, onProgress);
            if (!report.ok) return { result: { report } };
            const wav = A.wavChunks(h.channels, h.sampleRate);
            held = null;
            return { result: { report, wav }, transfer: wav };
        },
        /** Trim the long pauses, then level: the two cleanup steps in one go. */
        onepass(d, onProgress) {
            const h = need(), fs = h.sampleRate;
            const before = h.channels[0].length / fs;
            let chans = h.channels, removed = 0;
            if (d.trim !== false) {
                const len = Math.max(1, Math.round(fs * 0.01));
                const frames = A.frameLevelsDb(chans, fs, 10);
                const pauses = A.findPauses(frames, len / fs, { thresholdDb: A.autoPauseThresholdDb(frames), minPauseSec: d.minPauseSec || 1.5 });
                const plan = A.planTrim(pauses, before, { keepSec: d.keepSec || 0.6, trimEnds: true });
                if (plan.cuts.length) { const out = A.trimPauses(chans, fs, plan.cuts, { fadeMs: 12 }); chans = out.channels; removed = before - out.durationSec; }
            }
            const report = A.levelAudio(chans, fs, { targetLufs: d.targetLufs, ceilingDb: -1, onProgress });
            if (!report.ok) return { result: { report } };
            const wav = A.wavChunks(chans, fs);
            held = null;
            return { result: { report, removedSec: removed, durationSec: chans[0].length / fs, wav }, transfer: wav };
        },
        /** Silent ends off, level evened, then the format telephone systems ask for. */
        phone() {
            const h = need(), fs = h.sampleRate;
            const chans = tidy(h.channels, fs, -19);
            if (!chans) throw new Error('silent');
            const p = A.toPhone(chans, fs);
            const wav = A.wavChunks(p.channels, p.sampleRate);
            held = null;
            return { result: { durationSec: p.channels[0].length / p.sampleRate, wav }, transfer: wav };
        },
        /** The recording as it would arrive through the air of Mars. Leaves the recording loaded. */
        mars(d) {
            const h = need();
            const r = A.marsVoice(h.channels, h.sampleRate, d.meters, d.audible !== false);
            const wav = A.wavChunks(r.channels, h.sampleRate);
            return { result: { quieterDb: r.quieterDb, turnedUpDb: r.turnedUpDb, wav }, transfer: wav };
        },

        // ---- Hold Line: several recordings, each fitted to an exact length, joined into one loop ----
        addPart(d) {
            const h = need();
            let chans = tidy([A.monoMix(h.channels)], h.sampleRate, -19);
            if (!chans) throw new Error('silent');
            if (h.sampleRate !== PART_RATE) chans = A.resample(chans, h.sampleRate, PART_RATE);
            const natural = chans[0].length / PART_RATE;
            parts.push({ channels: A.fitLength(chans, PART_RATE, d.seconds, 600), seconds: d.seconds });
            held = null;
            return { result: { count: parts.length, naturalSec: natural, totalSec: parts.reduce(function (s, p) { return s + p.seconds; }, 0) } };
        },
        removePart(d) { parts.splice(d.index, 1); return { result: { count: parts.length } }; },
        clearParts() { parts.length = 0; return { result: true }; },
        buildLoop(d) {
            if (!parts.length) throw new Error('no-parts');
            let chans = A.joinParts(parts.map(function (p) { return p.channels; }), PART_RATE, d.gapSec || 0), rate = PART_RATE;
            if (d.phone) { const p = A.toPhone(chans, PART_RATE); chans = p.channels; rate = p.sampleRate; }
            const wav = A.wavChunks(chans, rate);
            return { result: { durationSec: chans[0].length / rate, sampleRate: rate, wav }, transfer: wav };
        },
    };

    const PART_RATE = 48000;
    const parts = [];
    /** Trims the silent ends and evens the level. Returns null for a silent recording. */
    function tidy(channels, fs, targetLufs) {
        const len = Math.max(1, Math.round(fs * 0.01));
        const frames = A.frameLevelsDb(channels, fs, 10);
        const edges = A.findPauses(frames, len / fs, { thresholdDb: A.autoPauseThresholdDb(frames), minPauseSec: 1e6, edgeMinSec: 0.3 });
        const plan = A.planTrim(edges, channels[0].length / fs, { trimEnds: true, edgeKeepSec: 0.15 });
        const chans = plan.cuts.length ? A.trimPauses(channels, fs, plan.cuts, { fadeMs: 12 }).channels : channels;
        const report = A.levelAudio(chans, fs, { targetLufs: targetLufs, ceilingDb: -2 });
        return report.ok ? chans : null;
    }

    global.DarbyJobs = jobs;
    if (typeof module === 'object' && module.exports) module.exports = jobs;
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : globalThis));
