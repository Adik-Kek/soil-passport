let audioContext = null;

function beep(frequency, seconds) {
  try {
    audioContext ??= new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.type = 'square';
    oscillator.frequency.value = frequency;
    gain.gain.value = 0.1;
    gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + seconds);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + seconds);
  } catch {
    // Sound is decoration: a phone that refuses it should not stop a scan.
  }
}

export const playClick = () => beep(800, 0.05);
export const playScan = () => beep(1200, 0.1);
export const playError = () => beep(200, 0.15);
