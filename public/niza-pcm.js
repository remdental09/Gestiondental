class NizaPCM extends AudioWorkletProcessor {
  buffer = new Float32Array(1600);
  offset = 0;
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel)
      for (const value of channel) {
        this.buffer[this.offset++] = value;
        if (this.offset === this.buffer.length) {
          this.port.postMessage(this.buffer);
          this.offset = 0;
        }
      }
    return true;
  }
}
registerProcessor("niza-pcm", NizaPCM);
