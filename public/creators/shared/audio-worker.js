/*
 * Darby Tools audio-worker.js
 * Runs the audio jobs off the page so a long file never freezes the screen.
 * Nothing here talks to the network. The recording stays in this tab.
 */
importScripts('audio-core.js', 'audio-jobs.js');

self.onmessage = function (e) {
    const { id, kind, data } = e.data;
    try {
        const job = self.DarbyJobs[kind];
        if (!job) throw new Error('unknown-job');
        const out = job(data || {}, function (p) { self.postMessage({ id, progress: p }); });
        self.postMessage({ id, result: out.result }, out.transfer || []);
    } catch (err) {
        self.postMessage({ id, error: String((err && err.message) || err) });
    }
};
