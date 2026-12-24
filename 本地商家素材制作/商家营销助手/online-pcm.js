class MerchantPCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new ArrayBuffer(9600 * 2);
    this.view = new DataView(this.samples);
    this.position = 0;
    this.port.onmessage = () => {
      this.flush();
      this.port.postMessage(null);
    };
  }

  flush() {
    if (!this.position) return;
    const chunk = this.samples.slice(0, this.position);
    this.port.postMessage(chunk, [chunk]);
    this.position = 0;
  }

  process(inputs) {
    for (const sample of inputs[0]?.[0] || []) {
      const value = Math.max(-1, Math.min(1, sample));
      this.view.setInt16(this.position, value * (value < 0 ? 32768 : 32767), true);
      this.position += 2;
      if (this.position === this.samples.byteLength) this.flush();
    }
    return true;
  }
}
registerProcessor('merchant-pcm', MerchantPCM);
