import { formatCloudTimeTurkish } from './firestoreSyncHelpers';

export type CloudSyncStatus =
  | 'idle'
  | 'loading'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'offline'
  | 'error';

export type SettingsSectionId =
  | 'account'
  | 'sync'
  | 'backup'
  | 'appearance'
  | 'study'
  | 'data';

export interface SettingsSectionMeta {
  id: SettingsSectionId;
  label: string;
}

export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = [
  { id: 'account', label: 'Hesap' },
  { id: 'sync', label: 'Eşitleme' },
  { id: 'backup', label: 'Yedekleme' },
  { id: 'appearance', label: 'Görünüm' },
  { id: 'study', label: 'Çalışma' },
  { id: 'data', label: 'Veri' },
] as const;

export type CloudDotTone = 'green' | 'orange' | 'red';

export interface CloudStatusIndicator {
  tone: CloudDotTone;
  shortLabel: string;
  ariaLabel: string;
  detailText: string;
}

export interface CloudStatusInput {
  isGuest: boolean;
  isOnline: boolean;
  cloudStatus: CloudSyncStatus;
  cloudError: string | null;
  cloudLastSyncedAt: string | null;
}

export function getCloudStatusIndicator({
  isGuest,
  isOnline,
  cloudStatus,
  cloudError,
  cloudLastSyncedAt,
}: CloudStatusInput): CloudStatusIndicator {
  if (isGuest) {
    return {
      tone: 'orange',
      shortLabel: 'Yerel',
      ariaLabel: 'Bulut durumu: Misafir modu (yalnızca yerel). Eşitleme ayarlarını aç',
      detailText: 'Misafir modunda bulut eşitleme kapalı; veriler yalnızca bu tarayıcıda tutulur.',
    };
  }

  if (cloudStatus === 'error' || Boolean(cloudError)) {
    return {
      tone: 'red',
      shortLabel: 'Hata',
      ariaLabel: 'Bulut durumu: Eşitleme hatası. Eşitleme ayarlarını aç',
      detailText: cloudError || 'Bulut eşitleme sırasında bir hata oluştu.',
    };
  }

  if (!isOnline || cloudStatus === 'offline') {
    return {
      tone: 'orange',
      shortLabel: 'Çevrimdışı',
      ariaLabel: 'Bulut durumu: Çevrimdışı. Eşitleme ayarlarını aç',
      detailText: 'Çevrimdışısın; bağlantı gelince eşitlenecek.',
    };
  }

  if (cloudStatus === 'loading') {
    return {
      tone: 'orange',
      shortLabel: 'Yükleniyor',
      ariaLabel: 'Bulut durumu: Veriler yükleniyor. Eşitleme ayarlarını aç',
      detailText: 'Buluttan veriler yükleniyor...',
    };
  }

  if (cloudStatus === 'syncing') {
    return {
      tone: 'orange',
      shortLabel: 'Eşitleniyor',
      ariaLabel: 'Bulut durumu: Buluta kaydediliyor. Eşitleme ayarlarını aç',
      detailText: 'Değişikliklerin buluta kaydediliyor...',
    };
  }

  if (cloudStatus === 'pending') {
    return {
      tone: 'orange',
      shortLabel: 'Bekliyor',
      ariaLabel: 'Bulut durumu: Kaydedilmeyi bekliyor. Eşitleme ayarlarını aç',
      detailText: 'Değişikliklerin eşitlenmeyi bekliyor...',
    };
  }

  if (cloudStatus === 'synced') {
    const formatted = formatCloudTimeTurkish(cloudLastSyncedAt);
    return {
      tone: 'green',
      shortLabel: 'Eşitlendi',
      ariaLabel: `Bulut durumu: Eşitlendi (${formatted}). Eşitleme ayarlarını aç`,
      detailText: `Son eşitleme: ${formatted}`,
    };
  }

  return {
    tone: 'green',
    shortLabel: 'Hazır',
    ariaLabel: 'Bulut durumu: Hazır. Eşitleme ayarlarını aç',
    detailText: 'Bulut bağlantısı hazır.',
  };
}

export interface SectionOffsetEntry {
  id: SettingsSectionId;
  offsetTop: number;
}

/**
 * Resolves which Settings section chip should be active for a given scroll container position.
 */
export function resolveActiveSettingsSection(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  sections: readonly SectionOffsetEntry[],
  activationOffsetPx = 28
): SettingsSectionId {
  if (sections.length === 0) return 'account';

  const maxScroll = Math.max(0, scrollHeight - clientHeight);
  if (maxScroll > 0 && scrollTop >= maxScroll - 12) {
    return sections[sections.length - 1].id;
  }

  const threshold = scrollTop + activationOffsetPx;
  let active: SettingsSectionId = sections[0].id;
  for (const entry of sections) {
    if (entry.offsetTop <= threshold) {
      active = entry.id;
    } else {
      break;
    }
  }
  return active;
}

export interface SwipeGestureInput {
  deltaX: number;
  deltaY: number;
  elapsedMs: number;
}

/**
 * Determines whether a horizontal rightward touch swipe should dismiss the right-edge drawer.
 */
export function shouldCloseOnSwipe({ deltaX, deltaY, elapsedMs }: SwipeGestureInput): boolean {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY) || deltaX <= 0) {
    return false;
  }
  const absX = Math.abs(deltaX);
  const absY = Math.abs(deltaY);
  if (absX <= absY * 1.4) {
    return false;
  }
  if (deltaX >= 72) {
    return true;
  }
  if (deltaX >= 44 && elapsedMs > 0 && elapsedMs <= 260 && absX > absY * 1.5) {
    return true;
  }
  return false;
}
