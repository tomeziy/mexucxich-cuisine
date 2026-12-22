export type TetRealtimeAlertKind = 'new' | 'updated' | 'cancelled';

const SOUND_MUTED_KEY = 'mxc_tet_sound_muted_v1';

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockInstalled = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

/**
 * Unlock/resume the Web Audio API context on the user's first interaction
 * so subsequent realtime "Ting Ting" alerts play reliably on Chrome/Safari/iOS.
 */
export function unlockNotificationAudio(): () => void {
  if (typeof window === 'undefined' || audioUnlockInstalled) {
    return () => {};
  }
  audioUnlockInstalled = true;

  const resume = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // ignore autoplay restrictions
      });
    }
  };

  window.addEventListener('pointerdown', resume, { passive: true, once: true });
  window.addEventListener('keydown', resume, { passive: true, once: true });

  return () => {
    window.removeEventListener('pointerdown', resume);
    window.removeEventListener('keydown', resume);
    audioUnlockInstalled = false;
  };
}

export function isTetSoundMuted(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(SOUND_MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setTetSoundMuted(muted: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (muted) localStorage.setItem(SOUND_MUTED_KEY, '1');
    else localStorage.removeItem(SOUND_MUTED_KEY);
  } catch {
    // ignore storage errors
  }
}

function scheduleBellTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain = 0.22
): void {
  const startAt = ctx.currentTime + startOffsetSec;

  const osc = ctx.createOscillator();
  const overtone = ctx.createOscillator();
  const gain = ctx.createGain();
  const overtoneGain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, startAt);

  overtone.type = 'triangle';
  overtone.frequency.setValueAtTime(freq * 2, startAt);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(peakGain, startAt + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

  overtoneGain.gain.setValueAtTime(0.0001, startAt);
  overtoneGain.gain.linearRampToValueAtTime(peakGain * 0.25, startAt + 0.008);
  overtoneGain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec * 0.65);

  osc.connect(gain);
  overtone.connect(overtoneGain);
  overtoneGain.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startAt);
  overtone.start(startAt);
  osc.stop(startAt + durationSec + 0.04);
  overtone.stop(startAt + durationSec + 0.04);
}

/**
 * Play a crisp zero-dependency Web Audio "Ting Ting" shop bell notification.
 */
export function playTingTingSound(kind: TetRealtimeAlertKind = 'new', force = false): boolean {
  if (!force && isTetSoundMuted()) return false;
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // ignore if blocked before gesture
      });
    }
    if (kind === 'new') {
      // Bright classic shop bell: "Ting - Ting!" (E6 -> A6)
      scheduleBellTone(ctx, 1318.5, 0, 0.34, 0.24);
      scheduleBellTone(ctx, 1760.0, 0.14, 0.52, 0.26);
    } else if (kind === 'updated') {
      // Warm double chime for customer edits (D6 -> G6)
      scheduleBellTone(ctx, 1174.7, 0, 0.28, 0.2);
      scheduleBellTone(ctx, 1568.0, 0.14, 0.42, 0.22);
    } else {
      // Soft descending chime for cancellations (G5 -> E5)
      scheduleBellTone(ctx, 784.0, 0, 0.25, 0.18);
      scheduleBellTone(ctx, 659.25, 0.16, 0.38, 0.16);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Pure classifier deciding whether a Supabase Realtime `tet_preorders` event
 * should trigger a sound + pop-up alert for staff.
 * Suppresses staff self-edits and push-to-POS status transitions.
 */
export function classifyTetRealtimeEvent(
  eventType: string,
  newRow: Record<string, any> | null | undefined,
  oldRow: Record<string, any> | null | undefined,
  isLocalSelfEdit = false
): TetRealtimeAlertKind | null {
  if (isLocalSelfEdit) return null;
  const type = String(eventType || '').toUpperCase();
  if (type === 'INSERT') {
    return 'new';
  }
  if (type === 'UPDATE' && newRow) {
    // Ignore staff pushing order to POS or attaching CRM customer ID
    const posJustLinked = Boolean(newRow.linked_pos_order_id) && !oldRow?.linked_pos_order_id;
    const customerJustLinked = Boolean(newRow.linked_customer_id) && !oldRow?.linked_customer_id;
    if (posJustLinked || customerJustLinked) return null;

    if (newRow.status === 'cancelled' && oldRow?.status !== 'cancelled') {
      return 'cancelled';
    }
    if (newRow.linked_pos_order_id) {
      return null;
    }
    return 'updated';
  }
  return null;
}
