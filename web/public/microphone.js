/** Runs beside the page: gathers the microphone's sound into 64 ms pieces of 16-bit samples. */
const SAMPLES = 1024;

registerProcessor("microphone", class extends AudioWorkletProcessor {
  piece = new Int16Array(SAMPLES);
  filled = 0;

  process([input]) {
    for (const sample of input[0] ?? []) {
      this.piece[this.filled++] = Math.max(-1, Math.min(1, sample)) * 32767;
      if (this.filled === SAMPLES) {
        this.port.postMessage(this.piece.buffer, [this.piece.buffer]);
        this.piece = new Int16Array(SAMPLES);
        this.filled = 0;
      }
    }
    return true;
  }
});
