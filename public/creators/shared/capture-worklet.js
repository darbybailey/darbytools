/*
 * Darby Tools capture-worklet.js
 * Hands the microphone's raw samples to the Mic Check page, a small block at a time.
 * It keeps nothing and sends nothing anywhere else.
 */
class DarbyTap extends AudioWorkletProcessor {
    process(inputs) {
        const ch = inputs[0] && inputs[0][0];
        if (ch && ch.length) this.port.postMessage(ch.slice(0));
        return true;
    }
}
registerProcessor('darby-tap', DarbyTap);
