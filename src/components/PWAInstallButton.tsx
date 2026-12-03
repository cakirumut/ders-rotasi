import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-[#324E90] dark:bg-[#53A2C7] px-3 py-1.5 text-xs font-semibold text-[#FBFDD8] dark:text-[#0D1529] hover:bg-[#273E75] dark:hover:bg-[#66B2D5] shadow-sm transition-colors whitespace-nowrap"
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
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-3 py-1.5 text-xs font-medium text-[#162342] dark:text-[#FBFDD8] hover:bg-[#F4F6D2] dark:hover:bg-[#223361] transition-colors whitespace-nowrap"
          title="iPhone / iPad Ana Ekrana Ekle"
        >
          <Smartphone className="h-3.5 w-3.5 text-[#324E90] dark:text-[#53A2C7]" aria-hidden="true" />
          <span>Ana Ekrana Ekle</span>
        </button>

        {showIOSGuide && (
          <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1529]/60 p-4 backdrop-blur-xs">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#131E3A] p-6 shadow-2xl border border-[#DCE0AC] dark:border-[#243766] space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[#162342] dark:text-[#FBFDD8] flex items-center gap-2">
                  <Smartphone className="h-5 w-5 text-[#324E90] dark:text-[#53A2C7]" />
                  <span>iPhone / iPad&apos;e Yükle</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="rounded-lg p-1 text-[#5A6B91] hover:bg-[#F4F6D2] dark:text-[#96A9CA] dark:hover:bg-[#1A284C]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="text-xs text-[#3B4C75] dark:text-[#CBD5EB] space-y-2.5 list-decimal list-inside">
                <li>Safari tarayıcısının alt kısmındaki <strong>Paylaş</strong> (Share) simgesine dokunun.</li>
                <li>Açılan menüde aşağı kaydırıp <strong>Ana Ekrana Ekle</strong> (Add to Home Screen) seçeneğini seçin.</li>
                <li>Sağ üst köşeden <strong>Ekle</strong> butonuna basarak tamamlayın.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-xl bg-[#324E90] dark:bg-[#53A2C7] py-2.5 text-xs font-semibold text-[#FBFDD8] dark:text-[#0D1529] hover:bg-[#273E75] dark:hover:bg-[#66B2D5] transition-colors"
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
};
