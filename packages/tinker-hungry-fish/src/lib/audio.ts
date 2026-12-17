let context: AudioContext | undefined
export function enableAudio() {
  if (!window.AudioContext) return
  context ??= new AudioContext()
  void context.resume()
}
export function chime(notes: number[]) {
  if (!context) return
  const audio = context
  notes.forEach((hz, i) => {
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    const start = audio.currentTime + i * 0.1
    osc.frequency.setValueAtTime(hz, start)
    osc.frequency.exponentialRampToValueAtTime(hz * 1.25, start + 0.08)
    gain.gain.setValueAtTime(0.001, start)
    gain.gain.exponentialRampToValueAtTime(0.09, start + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.19)
    osc.connect(gain).connect(audio.destination)
    osc.start(start)
    osc.stop(start + 0.2)
  })
}
