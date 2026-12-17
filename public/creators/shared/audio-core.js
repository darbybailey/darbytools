/*
 * Darby Tools audio-core.js
 * ------------------------------------------------------------
 * THE ONE PLACE AUDIO MATH LIVES.
 * Mic Check, Level My Audio, Trim the Silence and every other audio tool call this file.
 *
 * Rules: no DOM, no AudioContext, no timers, no network, no globals read.
 *        Samples in, numbers or samples out. That is what makes it testable in node.
 *
 * Every method here is public and published:
 *   - Loudness and true peak follow Recommendation ITU-R BS.1770. That is the measure
 *     Apple Podcasts and Spotify quote. Its unit is the LUFS (also written LKFS): a
 *     number for how loud a whole recording sounds on average. 0 is the loudest a
 *     file can be. Speech for podcasts is usually set near -16.
 *   - Limiting (holding the loudest moments under a ceiling) is a look-ahead limiter.
 *   - Pause finding compares the level of short slices of audio with a threshold.
 *   - Noise reduction is spectral subtraction (Boll, 1979). Hum removal is a notch filter.
 *   - Changing the sample rate is a windowed-sinc filter. Pitch is found by autocorrelation.
 *   - The Mars sound model is built from published rover measurements and says so where it is.
 * Local recording and signal analysis.
 *
 * Audio is passed as "channels": an array with one Float32Array per channel, samples
 * in -1..1. One channel is mono. Two channels is stereo. Longer arrays are not handled.
 */
(function (global) {
    'use strict';

    // ------------------------------------------------------------
    // small helpers
    // ------------------------------------------------------------
    function linToDb(x) { return x > 0 ? 20 * Math.log10(x) : -Infinity; }
    function dbToLin(db) { return Math.pow(10, db / 20); }

    /** Loudness the two big speech targets ask for. Sources are in docs/DARBY_TOOLS_SUITE.md. */
    const TARGETS = {
        podcast: { lufs: -16, label: 'Podcast' },   // Apple Podcasts: about -16, plus or minus 1
        social:  { lufs: -14, label: 'Video and social' }, // Spotify's published figure
    };
    /** A one-channel file plays out of both speakers, which adds 3.01 to its loudness. */
    const MONO_OFFSET_LU = 10 * Math.log10(2);
    const DEFAULT_CEILING_DB = -1;   // true-peak ceiling both Apple and Spotify publish

    // ------------------------------------------------------------
    // K-WEIGHTING  (ITU-R BS.1770)
    // Two filters in a row: a gentle treble shelf, then a low cut.
    // The standard prints the numbers for 48 kHz only. These formulas give the same
    // numbers at 48 kHz and the matching filters at any other sample rate.
    // ------------------------------------------------------------
    function kWeightingCoeffs(fs) {
        let f0 = 1681.974450955533;
        const G = 3.999843853973347;
        let Q = 0.7071752369554196;
        let K = Math.tan(Math.PI * f0 / fs);
        const Vh = Math.pow(10, G / 20);
        const Vb = Math.pow(Vh, 0.4996667741545416);
        const a0 = 1 + K / Q + K * K;
        const pre = {
            b0: (Vh + Vb * K / Q + K * K) / a0,
            b1: 2 * (K * K - Vh) / a0,
            b2: (Vh - Vb * K / Q + K * K) / a0,
            a1: 2 * (K * K - 1) / a0,
            a2: (1 - K / Q + K * K) / a0,
        };
        f0 = 38.13547087602444;
        Q = 0.5003270373238773;
        K = Math.tan(Math.PI * f0 / fs);
        const d = 1 + K / Q + K * K;
        const rlb = { b0: 1, b1: -2, b2: 1, a1: 2 * (K * K - 1) / d, a2: (1 - K / Q + K * K) / d };
        return { pre, rlb };
    }

    // ------------------------------------------------------------
    // LOUDNESS
    // Returns the integrated (whole-file) loudness in LUFS, measured the way the standard
    // says: 400 ms blocks that overlap by 75%, a floor at -70 so silence does not count,
    // then a second floor 10 below the average so long pauses do not drag the number down.
    //
    // A one-channel file is measured as one channel, the way ffmpeg and studio meters
    // read a mono file. Add MONO_OFFSET_LU to know how loud it plays on two speakers.
    // ------------------------------------------------------------
    function measureLoudness(channels, fs) {
        const C = channels.length;
        const n = C ? channels[0].length : 0;
        const hop = Math.round(fs * 0.1);
        const numHops = hop > 0 ? Math.floor(n / hop) : 0;
        const out = {
            integrated: -Infinity, momentaryMax: -Infinity, blocks: 0, gatedBlocks: 0,
            durationSec: fs > 0 ? n / fs : 0, relativeGate: -Infinity,
        };
        if (numHops < 4) return out;

        const energy = new Float64Array(numHops);
        const k = kWeightingCoeffs(fs);
        const pb0 = k.pre.b0, pb1 = k.pre.b1, pb2 = k.pre.b2, pa1 = k.pre.a1, pa2 = k.pre.a2;
        const ra1 = k.rlb.a1, ra2 = k.rlb.a2;
        for (let c = 0; c < C; c++) {
            const ch = channels[c];
            let z1a = 0, z1b = 0, z2a = 0, z2b = 0;
            let i = 0;
            for (let h = 0; h < numHops; h++) {
                let acc = 0;
                const end = i + hop;
                for (; i < end; i++) {
                    const x = ch[i];
                    const y1 = pb0 * x + z1a;
                    z1a = pb1 * x - pa1 * y1 + z1b;
                    z1b = pb2 * x - pa2 * y1;
                    const y2 = y1 + z2a;
                    z2a = -2 * y1 - ra1 * y2 + z2b;
                    z2b = y1 - ra2 * y2;
                    acc += y2 * y2;
                }
                energy[h] += acc;
            }
        }

        const numBlocks = numHops - 3;
        const blockLen = 4 * hop;
        const z = new Float64Array(numBlocks);
        let maxZ = 0;
        for (let j = 0; j < numBlocks; j++) {
            z[j] = (energy[j] + energy[j + 1] + energy[j + 2] + energy[j + 3]) / blockLen;
            if (z[j] > maxZ) maxZ = z[j];
        }
        out.blocks = numBlocks;
        out.momentaryMax = maxZ > 0 ? -0.691 + 10 * Math.log10(maxZ) : -Infinity;

        const absGate = Math.pow(10, (-70 + 0.691) / 10);
        let sum = 0, count = 0;
        for (let j = 0; j < numBlocks; j++) if (z[j] > absGate) { sum += z[j]; count++; }
        if (!count) return out;
        const relGateDb = -0.691 + 10 * Math.log10(sum / count) - 10;
        const relGate = Math.pow(10, (relGateDb + 0.691) / 10);
        out.relativeGate = relGateDb;
        sum = 0; count = 0;
        for (let j = 0; j < numBlocks; j++) if (z[j] > absGate && z[j] > relGate) { sum += z[j]; count++; }
        if (!count) return out;
        out.gatedBlocks = count;
        out.integrated = -0.691 + 10 * Math.log10(sum / count);
        return out;
    }

    // ------------------------------------------------------------
    // PEAKS
    // The sample peak is the largest stored number. The true peak is the largest value
    // the sound reaches between stored numbers once a speaker turns it back into a
    // wave. It can be higher. It is found here by rebuilding the wave at four times
    // the detail around the loud moments.
    // ------------------------------------------------------------
    function samplePeak(channels) {
        let m = 0;
        for (let c = 0; c < channels.length; c++) {
            const ch = channels[c];
            for (let i = 0; i < ch.length; i++) {
                const a = ch[i] < 0 ? -ch[i] : ch[i];
                if (a > m) m = a;
            }
        }
        return m;
    }

    function besselI0(x) {
        let sum = 1, term = 1;
        const q = x * x / 4;
        for (let k = 1; k < 40; k++) {
            term *= q / (k * k);
            sum += term;
            if (term < 1e-12 * sum) break;
        }
        return sum;
    }

    // Three sets of 12 weights. Set p rebuilds the wave p quarters of the way from
    // sample n to sample n+1 out of samples n-5 .. n+6.
    const TP_TAPS = 12;
    const TP_PHASES = (function () {
        const beta = 7.857;
        const i0b = besselI0(beta);
        const phases = [];
        for (let p = 1; p <= 3; p++) {
            const taps = new Float64Array(TP_TAPS);
            let total = 0;
            for (let i = 0; i < TP_TAPS; i++) {
                const t = (i - 5) - p / 4;
                const u = t / 6;
                const win = besselI0(beta * Math.sqrt(Math.max(0, 1 - u * u))) / i0b;
                const sinc = Math.abs(t) < 1e-12 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
                taps[i] = sinc * win;
                total += taps[i];
            }
            for (let i = 0; i < TP_TAPS; i++) taps[i] /= total;
            phases.push(taps);
        }
        return phases;
    })();

    /** Largest rebuilt value between sample n and sample n+1 of one channel. */
    function intervalPeak(ch, n) {
        const N = ch.length;
        const start = n - 5;
        let m = 0;
        for (let p = 0; p < 3; p++) {
            const taps = TP_PHASES[p];
            let acc = 0;
            if (start >= 0 && start + TP_TAPS <= N) {
                for (let i = 0; i < TP_TAPS; i++) acc += taps[i] * ch[start + i];
            } else {
                for (let i = 0; i < TP_TAPS; i++) {
                    const idx = start + i;
                    if (idx >= 0 && idx < N) acc += taps[i] * ch[idx];
                }
            }
            if (acc < 0) acc = -acc;
            if (acc > m) m = acc;
        }
        return m;
    }

    function truePeak(channels) {
        let m = samplePeak(channels);
        if (m === 0) return 0;
        for (let c = 0; c < channels.length; c++) {
            const ch = channels[c];
            const N = ch.length;
            let prev = 0;
            // n = -1 and n = N-1 are the gaps just before the first sample and just after the
            // last one. A file that starts or stops mid-wave overshoots there.
            for (let n = -1; n < N; n++) {
                let nx = n + 1 < N ? ch[n + 1] : 0;
                if (nx < 0) nx = -nx;
                // Only rebuild near moments that could beat the current maximum.
                if ((prev > nx ? prev : nx) >= 0.35 * m) {
                    const iv = intervalPeak(ch, n);
                    if (iv > m) m = iv;
                }
                prev = nx;
            }
        }
        return m;
    }

    function rms(samples, from, to) {
        const a = from || 0;
        const b = to === undefined ? samples.length : to;
        if (b <= a) return 0;
        let acc = 0;
        for (let i = a; i < b; i++) acc += samples[i] * samples[i];
        return Math.sqrt(acc / (b - a));
    }

    // ------------------------------------------------------------
    // LIMITER
    // Multiplies everything by `gain`, and wherever that would push the sound over
    // `ceil`, turns it down just enough, starting 5 ms early so the change is smooth.
    // Works in place: the arrays passed in are changed. All channels get the same
    // gain, so a stereo picture does not shift.
    // ------------------------------------------------------------
    function limitInPlace(channels, fs, gain, ceil, onProgress) {
        const C = channels.length;
        const N = C ? channels[0].length : 0;
        const L = Math.max(8, Math.round(fs * 0.005));
        const W = L + 1;
        const relCoef = 1 - Math.exp(-1 / (fs * 0.120));
        const cap = W + 2;
        const dqVal = new Float64Array(cap);
        const dqIdx = new Int32Array(cap);
        let head = 0, size = 0;
        const eRing = new Float64Array(W).fill(1);
        let eSum = W, ePrev = 1, minGain = 1, prevInterval = 0;
        const half = 0.5 * ceil;
        const step = 1 << 18;

        for (let n = 0; n < N + L; n++) {
            let r = 1;
            if (n < N) {
                let s = 0, nxt = 0;
                for (let c = 0; c < C; c++) {
                    const ch = channels[c];
                    let a = ch[n]; if (a < 0) a = -a; if (a > s) s = a;
                    if (n + 1 < N) { let b = ch[n + 1]; if (b < 0) b = -b; if (b > nxt) nxt = b; }
                }
                let iv = 0;
                if (gain * (s > nxt ? s : nxt) >= half) {
                    for (let c = 0; c < C; c++) {
                        const v = intervalPeak(channels[c], n);
                        if (v > iv) iv = v;
                    }
                }
                let p = s;
                if (prevInterval > p) p = prevInterval;
                if (iv > p) p = iv;
                p *= gain;
                prevInterval = iv;
                if (p > ceil) r = ceil / p;
            }
            // smallest r over samples n-L .. n
            while (size > 0 && dqVal[(head + size - 1) % cap] >= r) size--;
            const slot = (head + size) % cap;
            dqVal[slot] = r; dqIdx[slot] = n; size++;
            if (dqIdx[head] <= n - W) { head = (head + 1) % cap; size--; }

            const k = n - L;
            if (k >= 0) {
                const m = dqVal[head];
                let e = ePrev + (1 - ePrev) * relCoef;
                if (m < e) e = m;
                ePrev = e;
                if (k === 0) {
                    // Nothing came before the first sample. Start the average at the first value,
                    // so a peak in the first few milliseconds is held down like any other.
                    eRing.fill(e);
                    eSum = e * W;
                }
                const rs = k % W;
                eSum += e - eRing[rs];
                eRing[rs] = e;
                const avg = eSum / W;
                if (avg < minGain) minGain = avg;
                const g = gain * avg;
                for (let c = 0; c < C; c++) channels[c][k] *= g;
            }
            if (onProgress && (n & (step - 1)) === 0) onProgress(n / (N + L));
        }
        return { maxReductionDb: -linToDb(minGain) };
    }

    function scaleInPlace(channels, gain) {
        for (let c = 0; c < channels.length; c++) {
            const ch = channels[c];
            for (let i = 0; i < ch.length; i++) ch[i] *= gain;
        }
    }

    // ------------------------------------------------------------
    // LEVEL A RECORDING
    // Brings the whole file to `targetLufs` and keeps the true peak at or under
    // `ceilingDb`. Changes the arrays in place and returns a report.
    //
    //   ok              false when the file is silent or too short to measure
    //   before, after   { lufs, truePeakDb }
    //   gainDb          how much the file was turned up (or down, when negative)
    //   maxReductionDb  the most the limiter turned any one moment down
    //   reachedTarget   true when the result is within half a unit of the target
    //   heavyLimiting   true when loud moments were turned down by more than 6
    // ------------------------------------------------------------
    function levelAudio(channels, fs, opts) {
        const o = opts || {};
        const target = Number(o.targetLufs);
        const ceilingDb = o.ceilingDb === undefined ? DEFAULT_CEILING_DB : Number(o.ceilingDb);
        const maxReduction = o.maxReductionDb === undefined ? 12 : Number(o.maxReductionDb);
        const onProgress = o.onProgress || null;
        const before = { lufs: measureLoudness(channels, fs).integrated, truePeakDb: linToDb(truePeak(channels)) };
        if (!isFinite(before.lufs)) return { ok: false, reason: 'silent', before };
        if (!isFinite(target)) return { ok: false, reason: 'target', before };

        const ceil = dbToLin(ceilingDb - 0.15);
        const MAX_PASSES = 6;
        const peakBeforeDb = linToDb(samplePeak(channels));
        let current = before.lufs, gainDb = 0, held = 0, passes = 0;
        // How much of the gain asked for last time actually arrived. The limiter eats some
        // of it on a spiky recording, so the next pass asks for a little more to make up.
        let arrived = 1;
        // Progress: the first pass is most of the work. Each later pass takes half of what is left.
        let lo = 0.08, span = 0.6;
        if (onProgress) onProgress(lo);
        for (let pass = 0; pass < MAX_PASSES; pass++) {
            const need = target - current;
            if (pass > 0 && Math.abs(need) <= 0.1) break;
            const ask = need > 0 ? Math.min(need / Math.max(arrived, 0.35), need + 6) : need;
            const from = lo, width = span;
            const share = (p) => { if (onProgress) onProgress(from + width * p); };
            const r = limitInPlace(channels, fs, dbToLin(ask), ceil, share);
            lo += span; span = (0.92 - lo) / 2;
            gainDb += ask; passes++;
            const now = measureLoudness(channels, fs).integrated;
            if (ask > 0.05) arrived = Math.min(1, Math.max(0.2, (now - current) / ask));
            current = now;
            // how far the loudest moments were held back, compared with simply turning everything up
            held = Math.max(0, gainDb - (linToDb(samplePeak(channels)) - peakBeforeDb));
            if (onProgress) onProgress(lo);
            if (r.maxReductionDb < 0.01) break;        // nothing was held back, so the gain was exact
            if (held >= maxReduction && current <= target + 0.1) break;   // stop before the sound is squashed
        }
        const worst = held;
        let tpDb = linToDb(truePeak(channels));
        if (tpDb > ceilingDb + 0.02) {
            const trim = ceilingDb - tpDb;
            scaleInPlace(channels, dbToLin(trim));
            gainDb += trim; current += trim; tpDb = ceilingDb;
        }
        if (onProgress) onProgress(1);
        return {
            ok: true, before, after: { lufs: current, truePeakDb: tpDb },
            targetLufs: target, ceilingDb, gainDb, maxReductionDb: worst, passes,
            reachedTarget: Math.abs(current - target) <= 0.5,
            heavyLimiting: worst > 6,
        };
    }

    // ------------------------------------------------------------
    // PAUSES
    // ------------------------------------------------------------
    /** Level of each short slice of the recording, in dB. Loudest channel wins. */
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

    // ------------------------------------------------------------
    // MIC CHECK
    // `noise` is a few seconds of the room with nobody talking. `speech` is a few
    // seconds of the person talking. Both are one channel.
    //
    // The three published audiobook numbers (ACX) are used as the yardstick:
    //   peaks no higher than -3, level between -23 and -18 RMS, room noise at -60 or lower.
    // A raw recording is not a finished one, so the room is judged by the gap between
    // voice and room. That gap does not change when the file is turned up later.
    // ------------------------------------------------------------
    const MIC = { PEAK_HOT_DB: -3, PEAK_LOW_DB: -20, CLIP_LEVEL: 0.985, GAP_QUIET_DB: 40, GAP_SOME_DB: 30, REF_LEVEL_DB: -20 };

    function assessMic(noise, speech, fs) {
        const skip = Math.min(noise.length >> 1, Math.round(fs * 0.2));   // ignore the click of the button
        const noiseDb = linToDb(rms(noise, skip));
        const peakDb = linToDb(samplePeak([speech]));

        // clipping: three or more samples in a row pinned at the top
        let clippedRuns = 0, runLen = 0;
        for (let i = 0; i < speech.length; i++) {
            const a = speech[i] < 0 ? -speech[i] : speech[i];
            if (a >= MIC.CLIP_LEVEL) { runLen++; if (runLen === 3) clippedRuns++; } else runLen = 0;
        }

        // voice level: average power of the slices that stand clearly above the room
        const frames = frameLevelsDb([speech], fs, 10);
        const gate = Math.max(isFinite(noiseDb) ? noiseDb + 10 : -90, -60);
        let pow = 0, active = 0;
        for (let f = 0; f < frames.length; f++) {
            if (frames[f] > gate) { pow += Math.pow(10, frames[f] / 10); active++; }
        }
        const heard = active >= 20;                                   // at least 0.2 s of voice
        const voiceDb = heard ? 10 * Math.log10(pow / active) : -Infinity;
        const gapDb = heard && isFinite(noiseDb) ? voiceDb - noiseDb : (heard ? Infinity : 0);

        let level;
        if (!heard) level = 'none';
        else if (clippedRuns > 0 || peakDb >= -0.3) level = 'clipping';
        else if (peakDb > MIC.PEAK_HOT_DB) level = 'hot';
        else if (peakDb < MIC.PEAK_LOW_DB) level = 'low';
        else level = 'good';

        let room;
        if (!heard) room = 'unknown';
        else if (gapDb >= MIC.GAP_QUIET_DB) room = 'quiet';
        else if (gapDb >= MIC.GAP_SOME_DB) room = 'some';
        else room = 'noisy';

        return {
            heard, level, room,
            peakDb, voiceDb, noiseDb, gapDb, clippedRuns,
            // where the room would sit once the voice is leveled to the reference level
            roomAfterLevelingDb: heard && isFinite(gapDb) ? MIC.REF_LEVEL_DB - gapDb : -Infinity,
            // how far to move the input gain so peaks land near -9
            suggestGainDb: heard ? Math.round(-9 - peakDb) : 0,
        };
    }

    // ------------------------------------------------------------
    // WAV IN AND OUT
    // ------------------------------------------------------------
    /** 16-bit WAV, written as a list of pieces so a long file never needs one giant block. */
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

    function encodeWav(channels, fs, opts) {
        const chunks = wavChunks(channels, fs, opts);
        let total = 0;
        for (const c of chunks) total += c.byteLength;
        const out = new Uint8Array(total);
        let off = 0;
        for (const c of chunks) { out.set(new Uint8Array(c), off); off += c.byteLength; }
        return out.buffer;
    }

    /**
     * Reads the front of a WAV file: its format and where the sound starts. Works on the
     * first few kilobytes, so a page can learn how long a file is before loading all of it.
     * Returns null when this is not a plain WAV this file can read.
     */
    function wavHeader(buffer) {
        const v = new DataView(buffer);
        const tag = (off) => String.fromCharCode(v.getUint8(off), v.getUint8(off + 1), v.getUint8(off + 2), v.getUint8(off + 3));
        if (buffer.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
        let off = 12, fmt = null;
        while (off + 8 <= buffer.byteLength) {
            const id = tag(off), size = v.getUint32(off + 4, true);
            if (id === 'fmt ' && off + 24 <= buffer.byteLength) {
                let format = v.getUint16(off + 8, true);
                const channels = v.getUint16(off + 10, true);
                const sampleRate = v.getUint32(off + 12, true);
                const bits = v.getUint16(off + 22, true);
                if (format === 0xFFFE && size >= 26 && off + 34 <= buffer.byteLength) format = v.getUint16(off + 32, true);
                fmt = { format, channels, sampleRate, bits };
            } else if (id === 'data') {
                if (!fmt) return null;
                const { format, channels: C, sampleRate, bits } = fmt;
                if (C < 1 || C > 8 || sampleRate < 4000) return null;
                const float = format === 3 && bits === 32;
                if (!float && !(format === 1 && (bits === 8 || bits === 16 || bits === 24 || bits === 32))) return null;
                return { sampleRate, channels: C, bits, float, dataOffset: off + 8, dataBytes: size, bytesPerFrame: (bits / 8) * C };
            }
            off += 8 + size + (size & 1);
        }
        return null;
    }

    /** Reads plain WAV files (8, 16, 24 or 32-bit whole numbers, or 32-bit floats). Returns null for anything else. */
    function decodeWav(buffer) {
        const h = wavHeader(buffer);
        if (!h) return null;
        const v = new DataView(buffer);
        const { sampleRate, channels: C, bits, float: isFloat, dataOffset } = h;
        const bytes = bits / 8;
        const dataLen = Math.min(h.dataBytes, buffer.byteLength - dataOffset);
        const frames = Math.floor(dataLen / (bytes * C));
        const out = [];
        for (let c = 0; c < C; c++) out.push(new Float32Array(frames));
        let p = dataOffset;
        for (let i = 0; i < frames; i++) {
            for (let c = 0; c < C; c++) {
                let x;
                if (isFloat) x = v.getFloat32(p, true);
                else if (bits === 16) x = v.getInt16(p, true) / 32768;
                else if (bits === 24) x = ((v.getInt8(p + 2) << 16) | (v.getUint8(p + 1) << 8) | v.getUint8(p)) / 8388608;
                else if (bits === 32) x = v.getInt32(p, true) / 2147483648;
                else x = (v.getUint8(p) - 128) / 128;
                out[c][i] = x;
                p += bytes;
            }
        }
        return { sampleRate, channels: out, bits, float: isFloat };
    }

    /** The tools handle one or two channels. Anything wider keeps its first two. */
    function firstTwoChannels(channels) { return channels.length > 2 ? channels.slice(0, 2) : channels; }


    // ------------------------------------------------------------
    // SPECTRUM: looking at a sound one slice of pitch at a time
    // The fast Fourier transform, a public method from the 1960s. Arrays must be a power of two long.
    // ------------------------------------------------------------
    function fft(re, im, inverse) {
        const n = re.length;
        for (let i = 1, j = 0; i < n; i++) {
            let bit = n >> 1;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
        }
        for (let len = 2; len <= n; len <<= 1) {
            const ang = (inverse ? 2 : -2) * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
            for (let i = 0; i < n; i += len) {
                let cr = 1, ci = 0;
                for (let k = 0; k < half; k++) {
                    const a = i + k, b = a + half;
                    const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
                    re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
                    const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
                }
            }
        }
        if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
    }
    function hann(n) {
        const w = new Float64Array(n);
        for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
        return w;
    }

    /**
     * Walks through one channel in overlapping slices. For each slice, `shape(power, index)`
     * is given the strength of every pitch band and returns how much of each band to keep
     * (an array of numbers from 0 to 1), or null to only look. With `write` false nothing changes.
     */
    function eachSlice(ch, size, shape, write) {
        const N = size, hop = N >> 2, bins = (N >> 1) + 1, w = hann(N);
        const re = new Float64Array(N), im = new Float64Array(N), power = new Float64Array(bins);
        const out = write ? new Float32Array(ch.length) : null;
        let index = 0;
        for (let s = -(N - hop); s < ch.length; s += hop, index++) {
            for (let i = 0; i < N; i++) { const k = s + i; re[i] = k >= 0 && k < ch.length ? ch[k] * w[i] : 0; im[i] = 0; }
            fft(re, im, false);
            for (let b = 0; b < bins; b++) power[b] = re[b] * re[b] + im[b] * im[b];
            const keep = shape(power, index);
            if (!write || !keep) continue;
            for (let b = 0; b < bins; b++) {
                re[b] *= keep[b]; im[b] *= keep[b];
                if (b > 0 && b < N - b) { re[N - b] *= keep[b]; im[N - b] *= keep[b]; }
            }
            fft(re, im, true);
            for (let i = 0; i < N; i++) { const k = s + i; if (k >= 0 && k < ch.length) out[k] += re[i] * w[i] / 1.5; }
        }
        if (write) ch.set(out);
        return index;
    }

    /** One slice of sound as loudness per pitch band, in dB. Used to draw speech on the screen. */
    function spectrumDb(frame) {
        let N = 1;
        while (N * 2 <= frame.length) N *= 2;
        const w = hann(N), re = new Float64Array(N), im = new Float64Array(N), out = new Float32Array(N >> 1);
        for (let i = 0; i < N; i++) re[i] = frame[i] * w[i];
        fft(re, im, false);
        for (let b = 0; b < out.length; b++) {
            const p = (re[b] * re[b] + im[b] * im[b]) / (N * N / 16);       // a full-scale tone reads 0
            out[b] = p > 1e-12 ? 10 * Math.log10(p) : -120;
        }
        return out;
    }

    /** The pitch of a voice in one slice, in cycles per second (Hz). 0 when there is no clear pitch. */
    function pitchHz(frame, fs) {
        const n = frame.length;
        let energy = 0;
        for (let i = 0; i < n; i++) energy += frame[i] * frame[i];
        if (energy / n < 1e-5) return 0;                                   // quieter than -50 dB: silence
        const lo = Math.floor(fs / 600), hi = Math.min(n >> 1, Math.ceil(fs / 70));
        let best = 0, bestLag = 0, prev = -1, rising = false;
        for (let lag = lo; lag <= hi; lag++) {
            let acc = 0, e1 = 0, e2 = 0;
            for (let i = 0; i + lag < n; i++) { acc += frame[i] * frame[i + lag]; e1 += frame[i] * frame[i]; e2 += frame[i + lag] * frame[i + lag]; }
            const r = acc / (Math.sqrt(e1 * e2) + 1e-12);
            if (r > prev) rising = true;
            else if (rising && prev > best + 0.02 && prev > 0.55) { best = prev; bestLag = lag - 1; if (best > 0.9) break; rising = false; }
            else if (r < prev) rising = false;
            prev = r;
        }
        return bestLag ? fs / bestLag : 0;
    }

    // ------------------------------------------------------------
    // CLEANING: hum and hiss
    // ------------------------------------------------------------
    function monoMix(channels) {
        if (channels.length === 1) return channels[0];
        const n = channels[0].length, out = new Float32Array(n);
        for (let i = 0; i < n; i++) out[i] = 0.5 * (channels[0][i] + channels[1][i]);
        return out;
    }
    /** How strong one exact pitch is in a stretch of sound (Goertzel's method). */
    function toneStrength(x, fs, freq, from, to) {
        const w = 2 * Math.PI * freq / fs, c = 2 * Math.cos(w);
        let s1 = 0, s2 = 0;
        for (let i = from; i < to; i++) { const s0 = x[i] + c * s1 - s2; s2 = s1; s1 = s0; }
        const n = Math.max(1, to - from);
        return (s1 * s1 + s2 * s2 - c * s1 * s2) / (n * n / 4);
    }
    /** Looks for mains hum: 50 cycles a second in most of the world, 60 in the Americas. Returns { base, scoreDb }. */
    function findHum(channels, fs) {
        const x = monoMix(channels), to = Math.min(x.length, Math.round(fs * 20));
        let best = { base: 0, scoreDb: 0 };
        if (to < fs) return best;
        [50, 60].forEach(function (base) {
            let score = -Infinity;
            for (let h = 1; h <= 3; h++) {
                const f = base * h;
                const peak = toneStrength(x, fs, f, 0, to);
                const near = (toneStrength(x, fs, f - 7, 0, to) + toneStrength(x, fs, f + 7, 0, to) + toneStrength(x, fs, f - 13, 0, to) + toneStrength(x, fs, f + 13, 0, to)) / 4;
                score = Math.max(score, 10 * Math.log10((peak + 1e-18) / (near + 1e-18)));
            }
            if (score > best.scoreDb) best = { base: base, scoreDb: score };
        });
        return best.scoreDb >= 9 ? best : { base: 0, scoreDb: best.scoreDb };
    }
    /** Takes out a narrow band around one pitch (a "notch" filter), in place. */
    function notchInPlace(ch, fs, freq, q) {
        const w0 = 2 * Math.PI * freq / fs, alpha = Math.sin(w0) / (2 * q), cw = Math.cos(w0), a0 = 1 + alpha;
        const b0 = 1 / a0, b1 = -2 * cw / a0, b2 = 1 / a0, a1 = -2 * cw / a0, a2 = (1 - alpha) / a0;
        let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        for (let i = 0; i < ch.length; i++) {
            const x = ch[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
            x2 = x1; x1 = x; y2 = y1; y1 = y; ch[i] = y;
        }
    }
    function removeHumInPlace(channels, fs, base) {
        for (let h = 1; h <= 8 && base * h < fs * 0.45; h++) {
            for (let c = 0; c < channels.length; c++) notchInPlace(channels[c], fs, base * h, 30);
        }
    }

    /**
     * Turns down steady background noise (hiss, a fan, air conditioning). It learns what the
     * noise sounds like from the quietest moments of the recording, then turns down each pitch
     * band whenever it holds little more than that noise. This is spectral subtraction, a
     * public method from 1979 (Boll). Works in place.
     *   strengthDb  the most any band is turned down. 12 is gentle, 24 is heavy.
     * Returns { ok, reason?, floorBeforeDb, floorAfterDb }. reason 'no-quiet' means the recording
     * has no quiet moments to learn the noise from, and nothing was changed.
     */
    function reduceNoiseInPlace(channels, fs, opts) {
        const o = opts || {};
        const strength = Math.max(3, Math.min(30, o.strengthDb === undefined ? 12 : Number(o.strengthDb)));
        const N = fs >= 32000 ? 2048 : 1024, hop = N >> 2, bins = (N >> 1) + 1;
        const levels = frameLevelsDb(channels, fs, 10);
        if (!levels.length) return { ok: false, reason: 'silent' };
        const quiet = Math.max(percentileDb(levels, 0.10), -90), usual = percentileDb(levels, 0.60);
        if (usual - quiet < 8) return { ok: false, reason: 'no-quiet', floorBeforeDb: quiet };
        const per = Math.max(1, Math.round(fs * 0.01));
        // a slice is "only noise" when every 10 ms piece inside it is close to the quietest level
        const noiseOnly = function (index) {
            const s = index * hop - (N - hop), a = Math.max(0, Math.floor(s / per)), b = Math.min(levels.length, Math.ceil((s + N) / per));
            if (b - a < 4) return false;
            for (let f = a; f < b; f++) if (levels[f] > quiet + 4) return false;
            return true;
        };
        const mono = monoMix(channels), noise = new Float64Array(bins);
        let learned = 0;
        eachSlice(mono, N, function (power, index) {
            if (learned < 600 && noiseOnly(index)) { for (let b = 0; b < bins; b++) noise[b] += power[b]; learned++; }
            return null;
        }, false);
        if (learned < 3) return { ok: false, reason: 'no-quiet', floorBeforeDb: quiet };
        for (let b = 0; b < bins; b++) noise[b] /= learned;
        const least = Math.pow(10, -strength / 20), raw = new Float32Array(bins), keep = new Float32Array(bins), last = new Float32Array(bins);
        for (let c = 0; c < channels.length; c++) {
            last.fill(least);
            eachSlice(channels[c], N, function (power) {
                for (let b = 0; b < bins; b++) {
                    const g = Math.sqrt(Math.max(0, 1 - 2.5 * noise[b] / (power[b] + 1e-20)));
                    raw[b] = Math.max(least, g, 0.75 * last[b]);       // never close a band more quickly than a quarter per slice
                }
                for (let b = 0; b < bins; b++) {          // smooth across neighbouring bands, so no lone band sings
                    const a = raw[b > 0 ? b - 1 : b], z = raw[b < bins - 1 ? b + 1 : b];
                    keep[b] = Math.max(least, (a + 2 * raw[b] + z) / 4);
                    last[b] = keep[b];
                }
                return keep;
            }, true);
        }
        const after = Math.max(percentileDb(frameLevelsDb(channels, fs, 10), 0.10), -90);
        return { ok: true, floorBeforeDb: quiet, floorAfterDb: after };
    }

    // ------------------------------------------------------------
    // CUTTING, FITTING AND JOINING
    // ------------------------------------------------------------
    function fadeEnds(ch, fs, fadeMs) {
        const F = Math.min(ch.length >> 1, Math.max(1, Math.round(fs * (fadeMs === undefined ? 15 : fadeMs) / 1000)));
        for (let i = 0; i < F; i++) { const g = i / F; ch[i] *= g; ch[ch.length - 1 - i] *= g; }
    }
    /** A copy of the stretch from startSec to endSec, with a short fade at each end so it does not click. */
    function cut(channels, fs, startSec, endSec, fadeMs) {
        const n = channels.length ? channels[0].length : 0;
        const a = Math.max(0, Math.min(n, Math.round(startSec * fs))), b = Math.max(a, Math.min(n, Math.round(endSec * fs)));
        return channels.map(function (ch) { const out = ch.slice(a, b); fadeEnds(out, fs, fadeMs); return out; });
    }
    /**
     * The stretch of `seconds` with the most talking in it and the least silence.
     * `frames` are the 10 ms levels from frameLevelsDb. The start and end are moved to the
     * nearest pause within three seconds, so the clip begins and ends on a breath.
     */
    function liveliest(frames, frameSec, seconds, thresholdDb) {
        const total = frames.length * frameSec;
        if (total <= seconds) return { start: 0, end: total, voicedShare: 1 };
        const win = Math.round(seconds / frameSec), step = Math.max(1, Math.round(0.5 / frameSec));
        const voiced = new Uint32Array(frames.length + 1);
        for (let i = 0; i < frames.length; i++) voiced[i + 1] = voiced[i] + (frames[i] >= thresholdDb ? 1 : 0);
        let best = -1, at = 0;
        for (let a = 0; a + win <= frames.length; a += step) {
            const v = voiced[a + win] - voiced[a];
            if (v > best) { best = v; at = a; }
        }
        const reach = Math.round(3 / frameSec);
        let a = at, b = at + win;
        for (let k = 0; k <= reach && at - k >= 0; k++) if (frames[at - k] < thresholdDb) { a = at - k; break; }
        for (let k = 0; k <= reach && at + win + k < frames.length; k++) if (frames[at + win + k] < thresholdDb) { b = at + win + k; break; }
        return { start: a * frameSec, end: Math.min(total, b * frameSec), voicedShare: best / win };
    }
    /** Makes a recording exactly `seconds` long: a long one is faded out, a short one is followed by silence. */
    function fitLength(channels, fs, seconds, fadeMs) {
        const want = Math.max(1, Math.round(seconds * fs));
        return channels.map(function (ch) {
            const out = new Float32Array(want);
            out.set(ch.length > want ? ch.subarray(0, want) : ch);
            if (ch.length > want) { const F = Math.min(want, Math.round(fs * (fadeMs === undefined ? 400 : fadeMs) / 1000)); for (let i = 0; i < F; i++) out[want - 1 - i] *= i / F; }
            return out;
        });
    }
    /** Joins recordings end to end with a gap of silence between. A one-channel part is copied to both sides of a two-channel result. */
    function joinParts(parts, fs, gapSec) {
        const wide = parts.some(function (p) { return p.length > 1; }) ? 2 : 1;
        const gap = Math.max(0, Math.round((gapSec || 0) * fs));
        let total = 0;
        parts.forEach(function (p, i) { total += p[0].length + (i ? gap : 0); });
        const out = [];
        for (let c = 0; c < wide; c++) out.push(new Float32Array(total));
        let at = 0;
        parts.forEach(function (p, i) {
            if (i) at += gap;
            for (let c = 0; c < wide; c++) out[c].set(p[Math.min(c, p.length - 1)], at);
            at += p[0].length;
        });
        return out;
    }

    /**
     * Changes how many samples a second a recording has (for example 48,000 down to the
     * 8,000 that telephone systems use). Each new sample is a weighted average of its
     * neighbours (a windowed-sinc filter), which also removes the pitches too high for the
     * new rate so they cannot fold back as false tones.
     */
    function resample(channels, fs, toFs) {
        if (toFs === fs) return channels.map(function (ch) { return ch.slice(); });
        const ratio = toFs / fs, cutoff = 0.5 * Math.min(1, ratio) * 0.92, half = Math.ceil(12 / Math.min(1, ratio));
        return channels.map(function (ch) {
            const n = Math.floor(ch.length * ratio), out = new Float32Array(n);
            for (let i = 0; i < n; i++) {
                const t = i / ratio, c = Math.floor(t);
                let acc = 0, wsum = 0;
                for (let k = c - half + 1; k <= c + half; k++) {
                    if (k < 0 || k >= ch.length) continue;
                    const u = t - k, x = 2 * Math.PI * cutoff * u;
                    const sinc = Math.abs(u) < 1e-9 ? 1 : Math.sin(x) / x;
                    const w = 0.5 + 0.5 * Math.cos(Math.PI * u / half);            // Hann window over the neighbours
                    acc += ch[k] * sinc * w; wsum += sinc * w;
                }
                out[i] = wsum ? acc / wsum : 0;
            }
            return out;
        });
    }
    /** One channel, 8,000 samples a second, loudest moment at -3 dB: what telephone systems ask for. */
    function toPhone(channels, fs) {
        const mono = resample([monoMix(channels)], fs, 8000);
        const peak = samplePeak(mono);
        if (peak > 0) scaleInPlace(mono, dbToLin(-3) / peak);
        return { channels: mono, sampleRate: 8000 };
    }

    // ------------------------------------------------------------
    // AUDIOBOOKS
    // The three numbers audiobook stores publish for a narration file (ACX is the best known):
    //   overall level between -23 and -18 dB RMS, no peak above -3 dB, and a noise floor
    //   (the quietest half second) at -60 dB RMS or lower.
    // ------------------------------------------------------------
    const AUDIOBOOK = { RMS_LOW: -23, RMS_HIGH: -18, PEAK: -3, FLOOR: -60, TARGET: -20, CEILING: -3.5 };
    function overallRmsDb(channels) {
        let acc = 0, n = 0;
        for (let c = 0; c < channels.length; c++) { const ch = channels[c]; for (let i = 0; i < ch.length; i++) acc += ch[i] * ch[i]; n += ch.length; }
        return n ? linToDb(Math.sqrt(acc / n)) : -Infinity;
    }
    function audiobookCheck(channels, fs) {
        const frames = frameLevelsDb(channels, fs, 10);
        let floor = Infinity;
        for (let a = 0; a + 50 <= frames.length; a += 25) {             // every half second, a quarter second apart
            let acc = 0;
            for (let i = a; i < a + 50; i++) acc += Math.pow(10, frames[i] / 10);
            floor = Math.min(floor, 10 * Math.log10(acc / 50 + 1e-12));
        }
        const rmsDb = overallRmsDb(channels), peakDb = linToDb(truePeak(channels));
        const pauses = findPauses(frames, 0.01, { thresholdDb: autoPauseThresholdDb(frames), minPauseSec: 0.2, edgeMinSec: 0.05 });
        const head = pauses.filter(function (p) { return p.edge === 'start'; })[0], tail = pauses.filter(function (p) { return p.edge === 'end'; })[0];
        const r = {
            rmsDb: rmsDb, peakDb: peakDb, floorDb: isFinite(floor) ? Math.max(-100, floor) : -100,
            headSec: head ? head.end - head.start : 0, tailSec: tail ? tail.end - tail.start : 0,
            durationSec: channels.length ? channels[0].length / fs : 0,
        };
        r.rmsOk = rmsDb >= AUDIOBOOK.RMS_LOW && rmsDb <= AUDIOBOOK.RMS_HIGH;
        r.peakOk = peakDb <= AUDIOBOOK.PEAK;
        r.floorOk = r.floorDb <= AUDIOBOOK.FLOOR;
        r.pass = r.rmsOk && r.peakOk && r.floorOk;
        return r;
    }
    /** Sets the level to -20 dB RMS and holds peaks under -3.5 dB, in place. Returns { before, after, gainDb }. */
    function audiobookFix(channels, fs, onProgress) {
        const before = audiobookCheck(channels, fs);
        if (!isFinite(before.rmsDb)) return { ok: false, reason: 'silent', before: before };
        let gainDb = 0;
        for (let pass = 0; pass < 4; pass++) {
            const need = AUDIOBOOK.TARGET - overallRmsDb(channels);
            if (pass > 0 && Math.abs(need) < 0.25) break;
            limitInPlace(channels, fs, dbToLin(need), dbToLin(AUDIOBOOK.CEILING), pass === 0 ? onProgress : null);
            gainDb += need;
        }
        const tp = linToDb(truePeak(channels));
        if (tp > AUDIOBOOK.PEAK - 0.1) { const trim = AUDIOBOOK.PEAK - 0.2 - tp; scaleInPlace(channels, dbToLin(trim)); gainDb += trim; }
        return { ok: true, before: before, after: audiobookCheck(channels, fs), gainDb: gainDb };
    }

    // ------------------------------------------------------------
    // SOUND IN THE AIR OF MARS (a teaching model)
    // Measured by the Perseverance rover's microphone (Maurice and others, Nature, 2022):
    //   - the air is thin carbon dioxide at about 0.6 kPa, and the same source sounds about 20 dB weaker than on Earth;
    //   - sound travels at about 240 m/s below 240 Hz and about 250 m/s above it;
    //   - high pitches fade quickly with distance.
    // The fading here comes from the textbook formula for a gas whose molecules take time to
    // absorb a vibration (a "relaxation"), fed with those two measured speeds, plus the ordinary
    // loss from the stickiness of a gas scaled to Mars's thin air. It is an estimate.
    //   loss per metre (in nepers) = 0.251 * r*r / (1 + r*r) + 2.1e-9 * f*f      with r = f / 240
    // ------------------------------------------------------------
    const MARS = { WEAKER_DB: 20, TURN_HZ: 240, SLOW: 240, QUICK: 250 };
    function marsLossDb(freq, meters) {
        const r = freq / MARS.TURN_HZ;
        return 8.686 * (0.251 * r * r / (1 + r * r) + 2.1e-9 * freq * freq) * meters;
    }
    /**
     * Makes a copy of a recording as it would arrive `meters` away through Mars's air.
     * With `audible` true the result is turned back up so it can be heard, and the report says by how much.
     * Returns { channels, quieterDb, turnedUpDb }.
     */
    function marsVoice(channels, fs, meters, audible) {
        const N = 2048, bins = (N >> 1) + 1, keep = new Float32Array(bins);
        for (let b = 0; b < bins; b++) keep[b] = Math.pow(10, -(MARS.WEAKER_DB + marsLossDb(b * fs / N, meters)) / 20);
        const before = overallRmsDb(channels);
        const out = channels.map(function (ch) { const copy = ch.slice(); eachSlice(copy, N, function () { return keep; }, true); return copy; });
        const after = overallRmsDb(out);
        let up = 0;
        if (audible) {
            const peak = samplePeak(out);
            if (peak > 0) { up = -3 - linToDb(peak); scaleInPlace(out, dbToLin(up)); }
        }
        return { channels: out, quieterDb: before - after, turnedUpDb: up };
    }

    const api = {
        linToDb, dbToLin, TARGETS, MONO_OFFSET_LU, DEFAULT_CEILING_DB, MIC,
        kWeightingCoeffs, measureLoudness, samplePeak, truePeak, rms,
        limitInPlace, scaleInPlace, levelAudio,
        frameLevelsDb, autoPauseThresholdDb, findPauses, planTrim, trimPauses,
        assessMic, wavChunks, encodeWav, wavHeader, decodeWav, firstTwoChannels,
        fft, spectrumDb, pitchHz, monoMix, findHum, removeHumInPlace, reduceNoiseInPlace,
        cut, liveliest, fitLength, joinParts, resample, toPhone, percentileDb,
        AUDIOBOOK, overallRmsDb, audiobookCheck, audiobookFix, MARS, marsLossDb, marsVoice,
    };
    global.DarbyAudio = api;
    if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : globalThis));
