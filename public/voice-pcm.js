// The audio context supplies mono 16 kHz frames. Keep the recording in memory.
class MicrophoneFrames extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Int16Array(1024);
    this.index = 0;
  }
  process(inputs) {
    const data = inputs[0]?.[0];
    if (data)
      for (const sample of data) {
        this.frame[this.index++] = Math.max(-1, Math.min(1, sample)) * 32767;
        if (this.index === this.frame.length) {
          this.port.postMessage(this.frame);
          this.index = 0;
        }
      }
    return true;
  }
}
registerProcessor("microphone-frames", MicrophoneFrames);
