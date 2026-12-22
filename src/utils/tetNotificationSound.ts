export type TetRealtimeAlertKind = 'new' | 'updated' | 'cancelled';

export type TetSoundPresetId =
  | 'ting_ting'
  | 'shopee_3note'
  | 'cash_register'
  | 'iphone_tritone'
  | 'doorbell_dingdong'
  | 'double_alert'
  | 'warm_edit'
  | 'soft_cancel'
  | 'silent';

export type TetSoundVolume = 'low' | 'medium' | 'high';

export interface TetSoundPresetOption {
  id: TetSoundPresetId;
  label: string;
  description: string;
}

export interface TetSoundSettings {
  muted: boolean;
  volume: TetSoundVolume;
  sounds: Record<TetRealtimeAlertKind, TetSoundPresetId>;
}

export const TET_VOLUME_MULTIPLIERS: Record<TetSoundVolume, number> = {
  low: 0.45,
  medium: 1.0,
  high: 1.65,
};

export const TET_SOUND_PRESETS: TetSoundPresetOption[] = [
  {
    id: 'ting_ting',
    label: 'Ting Ting cửa hàng',
    description: '2 nốt sáng, quen thuộc kiểu chuông shop',
  },
  {
    id: 'shopee_3note',
    label: 'Ting-Ting-Ting 3 nốt',
    description: '3 nốt tăng dần vui tai, rõ như app giao đồ',
  },
  {
    id: 'cash_register',
    label: 'Keng-Ching (Tiền về)',
    description: 'Tiếng ngân kim loại kiểu máy tính tiền',
  },
  {
    id: 'iphone_tritone',
    label: 'Tri-tone (kiểu iPhone)',
    description: '3 nốt thanh đặc trưng, dễ phân biệt',
  },
  {
    id: 'doorbell_dingdong',
    label: 'Chuông cửa Ding-Dong',
    description: '2 nốt êm ấm kiểu chuông cửa nhà',
  },
  {
    id: 'double_alert',
    label: '2 hồi Ting-Ting (Bếp ồn)',
    description: 'Đổ 2 nhịp liên tiếp, to rõ khi bếp đang ồn',
  },
  {
    id: 'warm_edit',
    label: 'Nhắc sửa đơn (2 nốt ngắn)',
    description: '2 nốt gọn nhẹ báo khách vừa sửa bill',
  },
  {
    id: 'soft_cancel',
    label: 'Trầm báo hủy (2 nốt xuống)',
    description: '2 nốt trầm xuống, nhận biết ngay đơn hủy',
  },
  {
    id: 'silent',
    label: 'Không kêu (chỉ hiện pop-up)',
    description: 'Tắt riêng âm cho tình huống này',
  },
];

export const DEFAULT_TET_SOUND_SETTINGS: TetSoundSettings = {
  muted: false,
  volume: 'medium',
  sounds: {
    new: 'ting_ting',
    updated: 'iphone_tritone',
    cancelled: 'soft_cancel',
  },
};

const SOUND_SETTINGS_KEY = 'mxc_tet_sound_settings_v1';
const SOUND_MUTED_KEY = 'mxc_tet_sound_muted_v1';
const VALID_PRESET_IDS = new Set<string>(TET_SOUND_PRESETS.map(p => p.id));
const VALID_VOLUMES = new Set<string>(['low', 'medium', 'high']);

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockInstalled = false;

function isValidPresetId(value: unknown): value is TetSoundPresetId {
  return typeof value === 'string' && VALID_PRESET_IDS.has(value);
}

function isValidVolume(value: unknown): value is TetSoundVolume {
  return typeof value === 'string' && VALID_VOLUMES.has(value);
}

function cloneDefaultSettings(muted = false): TetSoundSettings {
  return {
    muted,
    volume: DEFAULT_TET_SOUND_SETTINGS.volume,
    sounds: { ...DEFAULT_TET_SOUND_SETTINGS.sounds },
  };
}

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

export function getTetSoundSettings(): TetSoundSettings {
  if (typeof localStorage === 'undefined') {
    return cloneDefaultSettings(false);
  }
  try {
    const raw = localStorage.getItem(SOUND_SETTINGS_KEY);
    if (!raw) {
      return cloneDefaultSettings(localStorage.getItem(SOUND_MUTED_KEY) === '1');
    }
    const parsed = JSON.parse(raw) as Partial<TetSoundSettings> | null;
    const muted = typeof parsed?.muted === 'boolean' ? parsed.muted : false;
    const volume = isValidVolume(parsed?.volume)
      ? parsed.volume
      : DEFAULT_TET_SOUND_SETTINGS.volume;
    const rawSounds = parsed?.sounds;
    const sounds: Record<TetRealtimeAlertKind, TetSoundPresetId> = {
      new: isValidPresetId(rawSounds?.new) ? rawSounds.new : DEFAULT_TET_SOUND_SETTINGS.sounds.new,
      updated: isValidPresetId(rawSounds?.updated)
        ? rawSounds.updated
        : DEFAULT_TET_SOUND_SETTINGS.sounds.updated,
      cancelled: isValidPresetId(rawSounds?.cancelled)
        ? rawSounds.cancelled
        : DEFAULT_TET_SOUND_SETTINGS.sounds.cancelled,
    };
    return { muted, volume, sounds };
  } catch {
    return cloneDefaultSettings(false);
  }
}

export function saveTetSoundSettings(
  patch: Partial<Omit<TetSoundSettings, 'sounds'>> & {
    sounds?: Partial<Record<TetRealtimeAlertKind, TetSoundPresetId>>;
  }
): TetSoundSettings {
  const current = getTetSoundSettings();
  const next: TetSoundSettings = {
    muted: typeof patch.muted === 'boolean' ? patch.muted : current.muted,
    volume: isValidVolume(patch.volume) ? patch.volume : current.volume,
    sounds: {
      new: isValidPresetId(patch.sounds?.new) ? patch.sounds.new : current.sounds.new,
      updated: isValidPresetId(patch.sounds?.updated)
        ? patch.sounds.updated
        : current.sounds.updated,
      cancelled: isValidPresetId(patch.sounds?.cancelled)
        ? patch.sounds.cancelled
        : current.sounds.cancelled,
    },
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SOUND_SETTINGS_KEY, JSON.stringify(next));
      if (next.muted) localStorage.setItem(SOUND_MUTED_KEY, '1');
      else localStorage.removeItem(SOUND_MUTED_KEY);
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

export function resetTetSoundSettings(): TetSoundSettings {
  const fresh = cloneDefaultSettings(false);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SOUND_SETTINGS_KEY, JSON.stringify(fresh));
      localStorage.removeItem(SOUND_MUTED_KEY);
    } catch {
      // ignore storage errors
    }
  }
  return fresh;
}

export function isTetSoundMuted(): boolean {
  return getTetSoundSettings().muted;
}

export function setTetSoundMuted(muted: boolean): void {
  saveTetSoundSettings({ muted });
}

function scheduleBellTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain = 0.22,
  overtoneRatio = 2,
  overtoneWeight = 0.25,
  oscType: OscillatorType = 'sine'
): void {
  const safePeak = Math.min(0.48, Math.max(0.01, peakGain));
  const startAt = ctx.currentTime + startOffsetSec;

  const osc = ctx.createOscillator();
  const overtone = ctx.createOscillator();
  const gain = ctx.createGain();
  const overtoneGain = ctx.createGain();

  osc.type = oscType;
  osc.frequency.setValueAtTime(freq, startAt);

  overtone.type = 'triangle';
  overtone.frequency.setValueAtTime(freq * overtoneRatio, startAt);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(safePeak, startAt + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);

  overtoneGain.gain.setValueAtTime(0.0001, startAt);
  overtoneGain.gain.linearRampToValueAtTime(safePeak * overtoneWeight, startAt + 0.008);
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
 * Play a specific Web Audio notification preset at the chosen volume level.
 */
export function playSoundPreset(
  presetId: TetSoundPresetId,
  volume: TetSoundVolume = 'medium'
): boolean {
  if (presetId === 'silent') return false;
  const ctx = getAudioContext();
  if (!ctx) return false;
  const mult = TET_VOLUME_MULTIPLIERS[volume] ?? 1.0;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // ignore if blocked before gesture
      });
    }
    switch (presetId) {
      case 'ting_ting':
        // Bright classic shop bell: "Ting - Ting!" (E6 -> A6)
        scheduleBellTone(ctx, 1318.5, 0, 0.34, 0.24 * mult);
        scheduleBellTone(ctx, 1760.0, 0.14, 0.52, 0.26 * mult);
        break;
      case 'shopee_3note':
        // Crisp 3-note ascending chime (C6 -> E6 -> G6)
        scheduleBellTone(ctx, 1046.5, 0, 0.22, 0.22 * mult);
        scheduleBellTone(ctx, 1318.5, 0.11, 0.24, 0.24 * mult);
        scheduleBellTone(ctx, 1568.0, 0.22, 0.45, 0.27 * mult);
        break;
      case 'cash_register':
        // Metallic cash register sparkle (B5 -> E6 -> B6 + E7 shimmer)
        scheduleBellTone(ctx, 987.77, 0, 0.14, 0.20 * mult, 3, 0.38);
        scheduleBellTone(ctx, 1318.5, 0.07, 0.18, 0.22 * mult, 3, 0.38);
        scheduleBellTone(ctx, 1975.5, 0.15, 0.55, 0.26 * mult, 2.5, 0.4);
        scheduleBellTone(ctx, 2637.0, 0.17, 0.42, 0.14 * mult);
        break;
      case 'iphone_tritone':
        // Recognizable 3-note tri-tone chime (A5 -> D6 -> E6)
        scheduleBellTone(ctx, 880.0, 0, 0.24, 0.22 * mult);
        scheduleBellTone(ctx, 1174.7, 0.15, 0.24, 0.24 * mult);
        scheduleBellTone(ctx, 1318.5, 0.30, 0.45, 0.25 * mult);
        break;
      case 'doorbell_dingdong':
        // Warm descending doorbell (E5 -> C5)
        scheduleBellTone(ctx, 659.25, 0, 0.45, 0.24 * mult, 2, 0.18);
        scheduleBellTone(ctx, 523.25, 0.28, 0.68, 0.24 * mult, 2, 0.15);
        break;
      case 'double_alert':
        // Double-repeat shop bell for noisy kitchen (E6 -> A6, E6 -> A6)
        scheduleBellTone(ctx, 1318.5, 0, 0.26, 0.26 * mult);
        scheduleBellTone(ctx, 1760.0, 0.12, 0.32, 0.28 * mult);
        scheduleBellTone(ctx, 1318.5, 0.44, 0.26, 0.26 * mult);
        scheduleBellTone(ctx, 1760.0, 0.56, 0.48, 0.28 * mult);
        break;
      case 'warm_edit':
        // Short warm 2-note reminder for order edits (D6 -> F#6)
        scheduleBellTone(ctx, 1174.7, 0, 0.24, 0.21 * mult);
        scheduleBellTone(ctx, 1480.0, 0.13, 0.38, 0.23 * mult);
        break;
      case 'soft_cancel':
        // Soft descending 2-note chime for cancellations (G5 -> E5)
        scheduleBellTone(ctx, 784.0, 0, 0.25, 0.20 * mult);
        scheduleBellTone(ctx, 659.25, 0.16, 0.40, 0.18 * mult);
        break;
      default:
        scheduleBellTone(ctx, 1318.5, 0, 0.34, 0.24 * mult);
        scheduleBellTone(ctx, 1760.0, 0.14, 0.52, 0.26 * mult);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Play the user-selected Web Audio preset for a given realtime alert event.
 */
export function playTingTingSound(kind: TetRealtimeAlertKind = 'new', force = false): boolean {
  const settings = getTetSoundSettings();
  if (!force && settings.muted) return false;
  const presetId = settings.sounds[kind] || DEFAULT_TET_SOUND_SETTINGS.sounds[kind];
  return playSoundPreset(presetId, settings.volume);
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
