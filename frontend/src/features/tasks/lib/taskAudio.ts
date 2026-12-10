let audioCtx: AudioContext | null = null;

// Unlocks the browser's audio permission when the user clicks a button
export function unlockAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

// Plays a loud, clear "ding-ding" alert sound
export function playAlertSound() {
  try {
    if (!audioCtx) unlockAudio();
    if (!audioCtx) return;

    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, audioCtx.currentTime); // High pitch (A5)
    osc.frequency.setValueAtTime(660, audioCtx.currentTime + 0.15); // Lower pitch (E5)

    gainNode.gain.setValueAtTime(1, audioCtx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.5);

    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    osc.start();
    osc.stop(audioCtx.currentTime + 0.5);
  } catch (err) {
    console.error('Failed to play sound', err);
  }
}
