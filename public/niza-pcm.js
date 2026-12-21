class NizaPCM extends AudioWorkletProcessor {
  buffer = new Float32Array(640);
  offset = 0;
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel)
      for (const value of channel) {
        this.buffer[this.offset++] = value;
        if (this.offset === this.buffer.length) {
          this.port.postMessage({
            samples: this.buffer,
            end: currentTime + channel.length / sampleRate,
          });
          this.offset = 0;
        }
      }
    return true;
  }
}
registerProcessor("niza-pcm", NizaPCM);
