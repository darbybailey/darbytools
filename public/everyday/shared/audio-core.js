// Adapted from Darby Tools audio-core.js by Pip Projects, Inc. Selected functions only.
(function (global) {
    "use strict";
    function frameLevelsDb(channels, fs, frameMs) {
        const len = Math.max(1, Math.round(fs * (frameMs || 10) / 1000));
        const n = channels.length ? channels[0].length : 0;
        const frames = Math.floor(n / len);
        const out = new Float32Array(frames);
        for (let f = 0; f < frames; f++) {
            let best = 0;
            const a = f * len, b = a + len;
            for (let c = 0; c < channels.length; c++) {
                const ch = channels[c];
                let acc = 0;
                for (let i = a; i < b; i++) acc += ch[i] * ch[i];
                if (acc > best) best = acc;
            }
            out[f] = best > 0 ? Math.max(-100, 10 * Math.log10(best / len)) : -100;
        }
        return out;
    }

    function percentileDb(frames, pct) {
        // 0.5 dB bins from -100 to 0
        const bins = new Uint32Array(201);
        for (let i = 0; i < frames.length; i++) {
            let b = Math.round((frames[i] + 100) * 2);
            if (b < 0) b = 0; else if (b > 200) b = 200;
            bins[b]++;
        }
        const want = frames.length * pct;
        let seen = 0;
        for (let b = 0; b <= 200; b++) {
            seen += bins[b];
            if (seen >= want) return b / 2 - 100;
        }
        return 0;
    }

    /**
     * A sensible "quieter than this is a pause" level for this recording: partway
     * between the room (the quietest tenth of the slices) and the voice (the loudest
     * tenth), never closer than 12 to the voice and never closer than 6 to the room.
     */
    function autoPauseThresholdDb(frames) {
        if (!frames.length) return -45;
        const floor = Math.max(percentileDb(frames, 0.10), -80);
        const voice = percentileDb(frames, 0.90);
        // Preserve a continuous low-level recording when the signal and floor cannot be separated.
        // Frame levels are capped below at -100 dB. The pause detector uses a strict inequality.
        if (voice - floor < 12) return -100;
        let thr = floor + 0.4 * (voice - floor);
        if (thr > voice - 12) thr = voice - 12;
        if (thr < floor + 6) thr = floor + 6;
        if (thr < -70) thr = -70;
        if (thr > -20) thr = -20;
        return Math.round(thr * 2) / 2;
    }

    /**
     * Stretches where every slice is under the threshold for at least minPauseSec.
     * Silence at the very start or very end counts sooner (edgeMinSec), because nobody
     * wants dead air before the first word however short it is.
     */
    function findPauses(frames, frameSec, opts) {
        const o = opts || {};
        const thr = Number(o.thresholdDb);
        const minSec = o.minPauseSec === undefined ? 0.8 : Number(o.minPauseSec);
        const edgeSec = o.edgeMinSec === undefined ? Math.min(minSec, 0.35) : Number(o.edgeMinSec);
        const minFrames = Math.max(1, Math.round(minSec / frameSec));
        const edgeFrames = Math.max(1, Math.round(edgeSec / frameSec));
        const total = frames.length * frameSec;
        const pauses = [];
        let run = -1;
        for (let f = 0; f <= frames.length; f++) {
            const quiet = f < frames.length && frames[f] < thr;
            if (quiet) { if (run < 0) run = f; continue; }
            if (run >= 0) {
                const edge = run === 0 ? 'start' : (f === frames.length ? 'end' : null);
                if (f - run >= (edge ? edgeFrames : minFrames)) {
                    pauses.push({ start: run * frameSec, end: f === frames.length ? total : f * frameSec, edge });
                }
                run = -1;
            }
        }
        return pauses;
    }

    /**
     * Decide what to cut. Each long pause inside the recording is shortened to keepSec.
     * Silence before the first word and after the last is shortened to edgeKeepSec.
     * Returns the cuts (in seconds) and how much time comes out.
     */
    function planTrim(pauses, totalSec, opts) {
        const o = opts || {};
        const keep = o.keepSec === undefined ? 0.4 : Number(o.keepSec);
        const edgeKeep = o.edgeKeepSec === undefined ? 0.25 : Number(o.edgeKeepSec);
        const trimEnds = o.trimEnds !== false;
        const cuts = [];
        let removed = 0, shortened = 0;
        for (const p of pauses) {
            let a, b;
            if (p.edge === 'start') { if (!trimEnds) continue; a = 0; b = p.end - edgeKeep; }
            else if (p.edge === 'end') { if (!trimEnds) continue; a = p.start + edgeKeep; b = totalSec; }
            else { a = p.start + keep * 0.4; b = p.end - keep * 0.6; shortened += b > a + 1e-9 ? 1 : 0; }
            if (b > a + 1e-9) { cuts.push({ start: a, end: b, edge: p.edge || null }); removed += b - a; }
        }
        return { cuts, removedSec: removed, pausesShortened: shortened, newLengthSec: Math.max(0, totalSec - removed) };
    }

    /**
     * Apply the cuts. Works in place and returns shorter views of the same arrays.
     * Joins are blended over fadeMs so there is no click.
     */
    function trimPauses(channels, fs, cuts, opts) {
        const o = opts || {};
        const N = channels.length ? channels[0].length : 0;
        const F = Math.max(1, Math.round(fs * (o.fadeMs === undefined ? 12 : o.fadeMs) / 1000));
        // kept segments [a, b) in samples
        const keeps = [];
        let pos = 0;
        const sorted = cuts.slice().sort((x, y) => x.start - y.start);
        for (const c of sorted) {
            const a = Math.max(pos, Math.min(N, Math.round(c.start * fs)));
            const b = Math.max(a, Math.min(N, Math.round(c.end * fs)));
            if (a > pos) keeps.push([pos, a]);
            pos = b;
        }
        if (pos < N) keeps.push([pos, N]);

        let w = 0;
        for (let c = 0; c < channels.length; c++) {
            const ch = channels[c];
            w = 0;
            let prevLen = 0;
            for (let s = 0; s < keeps.length; s++) {
                const a = keeps[s][0], b = keeps[s][1];
                const len = b - a;
                let j = 0;
                if (s === 0) {
                    if (a > 0) {                          // start was cut: fade in
                        const f = Math.min(F, len);
                        for (; j < f; j++) ch[w + j] = ch[a + j] * Math.sin((j + 0.5) / f * Math.PI / 2);
                    }
                } else {                                  // join: blend with the tail already written
                    const f = Math.min(F, len >> 1, prevLen >> 1);
                    w -= f;
                    for (; j < f; j++) {
                        const th = (j + 0.5) / f * Math.PI / 2;
                        ch[w + j] = ch[w + j] * Math.cos(th) + ch[a + j] * Math.sin(th);
                    }
                }
                for (; j < len; j++) ch[w + j] = ch[a + j];
                w += len;
                prevLen = len;
            }
            if (keeps.length && keeps[keeps.length - 1][1] < N) {   // end was cut: fade out
                const f = Math.min(F, w);
                for (let j = 0; j < f; j++) ch[w - 1 - j] *= Math.sin((j + 0.5) / f * Math.PI / 2);
            }
        }
        return { channels: channels.map((ch) => ch.subarray(0, w)), length: w, durationSec: w / fs };
    }
    function wavChunks(channels, fs, opts) {
        const o = opts || {};
        const C = channels.length;
        const N = C ? channels[0].length : 0;
        const dataBytes = N * C * 2;
        const header = new ArrayBuffer(44);
        const v = new DataView(header);
        const put = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
        put(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); put(8, 'WAVE');
        put(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, C, true);
        v.setUint32(24, fs, true); v.setUint32(28, fs * C * 2, true); v.setUint16(32, C * 2, true); v.setUint16(34, 16, true);
        put(36, 'data'); v.setUint32(40, dataBytes, true);
        const chunks = [header];
        const dither = o.dither !== false;
        let seed = 0x9e3779b9;
        const framesPer = 1 << 18;
        for (let a = 0; a < N; a += framesPer) {
            const b = Math.min(N, a + framesPer);
            const pcm = new Int16Array((b - a) * C);
            let k = 0;
            for (let i = a; i < b; i++) {
                for (let c = 0; c < C; c++) {
                    let x = channels[c][i] * 32767;
                    if (dither) {
                        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
                        const r1 = (seed >>> 0) / 4294967296;
                        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
                        const r2 = (seed >>> 0) / 4294967296;
                        x += r1 - r2;
                    }
                    x = Math.round(x);
                    pcm[k++] = x > 32767 ? 32767 : (x < -32768 ? -32768 : x);
                }
            }
            chunks.push(pcm.buffer);
        }
        return chunks;
    }
    global.DarbyAudio = {frameLevelsDb,autoPauseThresholdDb,findPauses,planTrim,trimPauses,wavChunks};
})(window);
