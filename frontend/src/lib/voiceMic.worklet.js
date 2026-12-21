// The input context resamples the hardware microphone to 16 kHz.
// Leave the output silent to prevent feeding the microphone into the speakers.
class VoiceMicrophone extends AudioWorkletProcessor {
  frame = new Int16Array(640)
  offset = 0
  process(inputs) {
    const samples = inputs[0]?.[0]
    if (samples) {
      for (const value of samples) {
        this.frame[this.offset++] = Math.round(Math.max(-1,Math.min(value,1))*32767)
        if (this.offset===this.frame.length) {
          this.port.postMessage(this.frame.buffer,[this.frame.buffer])
          this.frame=new Int16Array(640)
          this.offset=0
        }
      }
    }
    return true
  }
}
registerProcessor('codeva-microphone',VoiceMicrophone)
