let audioCtx: AudioContext | null = null;
let alarmTimer: number | null = null;

// Unlocks browser audio permission on user gesture
export function unlockAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
}

function beep() {
  if (!audioCtx) return;
  try {
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, audioCtx.currentTime);
    osc.frequency.setValueAtTime(660, audioCtx.currentTime + 0.15);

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

/** One-shot ding (kept for compatibility) */
export function playAlertSound() {
  try {
    if (!audioCtx) unlockAudio();
    beep();
  } catch (err) {
    console.error('Failed to play sound', err);
  }
}

/** Start a repeating alarm — rings every 2 seconds until stopAlarm() */
export function startAlarm() {
  try {
    if (!audioCtx) unlockAudio();
    if (alarmTimer !== null) return; // already running
    beep(); // immediate first ring
    alarmTimer = window.setInterval(beep, 2000);
  } catch (err) {
    console.error('Failed to start alarm', err);
  }
}

/** Stop the repeating alarm */
export function stopAlarm() {
  if (alarmTimer !== null) {
    clearInterval(alarmTimer);
    alarmTimer = null;
  }
}
