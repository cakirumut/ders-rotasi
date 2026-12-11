import { memo, useEffect, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton = memo(function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!showIOSGuide) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowIOSGuide(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showIOSGuide]);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-on-primary hover:bg-primary-hover shadow-sm transition-colors whitespace-nowrap"
        title="Uygulamayı Ana Ekrana Yükle"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Uygulamayı Yükle</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line transition-colors whitespace-nowrap"
          title="iPhone / iPad Ana Ekrana Ekle"
        >
          <Smartphone className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>Ana Ekrana Ekle</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-guide-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 dark:bg-page/60 p-4 backdrop-blur-xs"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowIOSGuide(false);
            }}
          >
            <div className="w-full max-w-sm rounded-2xl bg-surface p-6 shadow-2xl border border-line-strong dark:border-line space-y-4">
              <div className="flex items-center justify-between">
                <h3
                  id="ios-install-guide-title"
                  className="text-base font-bold text-ink flex items-center gap-2"
                >
                  <Smartphone className="h-5 w-5 text-primary" aria-hidden="true" />
                  <span>iPhone / iPad&apos;e Yükle</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Kapat"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-hover"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="text-xs sm:text-sm text-ink-body space-y-2.5 list-decimal list-inside">
                <li>Safari tarayıcısının alt kısmındaki <strong>Paylaş</strong> (Share) simgesine dokun.</li>
                <li>Açılan menüde aşağı kaydırıp <strong>Ana Ekrana Ekle</strong> (Add to Home Screen) seçeneğini seç.</li>
                <li>Sağ üst köşeden <strong>Ekle</strong> butonuna basarak tamamla.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[40px] rounded-xl bg-primary py-2 text-xs sm:text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors"
              >
                Anladım
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
});
