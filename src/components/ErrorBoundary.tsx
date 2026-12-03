import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Beklenmeyen bir uygulama hatası oluştu.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('DersRotası ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBFDD8] dark:bg-[#0D1529] p-6">
        <div className="w-full max-w-md rounded-xl border border-[#DCE0AC] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-6 space-y-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 shrink-0">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="space-y-1 min-w-0">
              <h1 className="font-display text-base font-semibold text-[#162342] dark:text-[#FBFDD8]">
                Uygulamada bir sorun oluştu
              </h1>
              <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA] leading-relaxed">
                Verileriniz Google hesabınızla bulutta güvenle korunmaktadır. Sayfayı yenileyerek devam edebilirsiniz.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#324E90] dark:bg-[#53A2C7] px-4 py-2.5 text-xs font-semibold text-[#FBFDD8] dark:text-[#0D1529] hover:bg-[#273E75] dark:hover:bg-[#66B2D5] transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sayfayı Yenile</span>
          </button>
        </div>
      </div>
    );
  }
}
