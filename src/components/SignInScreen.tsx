import { memo } from 'react';
import { BarChart3, CalendarDays, MonitorPlay, Moon, Sun, UserRound } from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';
import { PWAInstallButton } from './PWAInstallButton';

interface SignInScreenProps {
  theme: 'light' | 'dark';
  googleAuthLoading: boolean;
  feedback: string | null;
  onToggleTheme: () => void;
  onGoogleSignIn: () => void;
  onEnterGuestMode: () => void;
}

export const SignInScreen = memo(function SignInScreen({
  theme,
  googleAuthLoading,
  feedback,
  onToggleTheme,
  onGoogleSignIn,
  onEnterGuestMode,
}: SignInScreenProps) {
  return (
    <div className="min-h-screen flex flex-col bg-page text-ink">
      {/* Top Utility Header matching workspace header */}
      <header className="h-16 flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 bg-surface/95 border-b border-line shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/favicon.svg"
            alt="DersRotası"
            className="h-7 w-7 rounded-lg shrink-0 object-cover shadow-xs"
          />
          <span className="font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap">
            DersRotası
          </span>
        </div>

        <div className="flex items-center gap-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line transition-colors"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span className="hidden sm:inline">Açık Tema</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span className="hidden sm:inline">Koyu Tema</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main 2-Column Editorial Auth Workspace */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left: Value Proposition & 3 Key Features */}
          <section className="lg:col-span-7 space-y-7">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-primary dark:text-accent">
                Video Ders Planlayıcı · Bulut Eşitlemeli
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink leading-tight [text-wrap:balance]">
                YouTube oynatma listelerini kişisel ders programına dönüştür.
              </h1>
              <p className="text-sm sm:text-base text-ink-body leading-relaxed max-w-xl">
                Günlük çalışma süreni ve izleme hızını belirle; DersRotası tüm derslerini günlere dağıtsın, ilerlemeni Google hesabınla bulutta güvenle saklasın.
              </p>
            </div>

            <ul className="divide-y divide-line-strong dark:divide-line border-y border-line-strong dark:border-line">
              <li className="py-4 flex items-start gap-3.5">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/35 dark:bg-primary/15 text-primary dark:text-accent mt-0.5">
                  <CalendarDays className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="space-y-0.5">
                  <h2 className="text-sm font-semibold text-ink">Otomatik Çalışma Çizelgesi</h2>
                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                    Seçtiğin çalışma günleri ve günlük dakika bütçene göre videoları dengeli biçimde günlere böler.
                  </p>
                </div>
              </li>
              <li className="py-4 flex items-start gap-3.5">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-sky/20 dark:bg-primary/15 text-primary mt-0.5">
                  <BarChart3 className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="space-y-0.5">
                  <h2 className="text-sm font-semibold text-ink">Her Liste İçin Ayrı İstatistikler</h2>
                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                    Her oynatma listesi için tamamlanma yüzdesini, kalan süreyi, tahmini bitiş tarihini ve serini takip et.
                  </p>
                </div>
              </li>
              <li className="py-4 flex items-start gap-3.5">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/35 dark:bg-primary/15 text-primary dark:text-accent mt-0.5">
                  <MonitorPlay className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="space-y-0.5">
                  <h2 className="text-sm font-semibold text-ink">Odaklanmış Çalışma Ortamı</h2>
                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                    Dikkatin dağılmadan video izle, oynatma hızını ve ilerlemeni anlık takip et; tüm verilerin her cihazdan erişilebilir kalsın.
                  </p>
                </div>
              </li>
            </ul>
          </section>

          {/* Right: Sign-In Card */}
          <section className="lg:col-span-5">
            <div className="rounded-xl border border-line-strong dark:border-line bg-surface p-6 sm:p-8 shadow-sm space-y-6">
              <div className="flex items-center gap-3">
                <img
                  src="/favicon.svg"
                  alt=""
                  aria-hidden="true"
                  className="h-10 w-10 rounded-xl shrink-0 shadow-xs"
                />
                <div>
                  <h2 className="font-display text-xl font-bold tracking-tight text-ink">
                    Oturum Aç
                  </h2>
                  <p className="text-xs sm:text-sm text-ink-muted">
                    Verilerin Google hesabınla bulutta saklanır
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <GoogleSignInButton
                  loading={googleAuthLoading}
                  label="Google ile Giriş Yap"
                  onClick={onGoogleSignIn}
                  className="w-full"
                />

                <div className="relative flex items-center py-0.5">
                  <span className="flex-1 border-t border-line" />
                  <span className="px-3 text-[11px] font-medium text-ink-muted">veya</span>
                  <span className="flex-1 border-t border-line" />
                </div>

                <button
                  type="button"
                  data-testid="guest-mode-btn"
                  onClick={onEnterGuestMode}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface hover:bg-surface-hover dark:bg-surface-hover dark:hover:bg-line px-4 py-2 text-xs sm:text-sm font-semibold text-ink transition-colors whitespace-nowrap"
                >
                  <UserRound
                    className="h-4 w-4 text-primary dark:text-accent shrink-0"
                    aria-hidden="true"
                  />
                  <span>Misafir Olarak Devam Et</span>
                </button>
              </div>

              <p className="text-xs sm:text-sm text-ink-muted leading-relaxed text-center">
                Bulut eşitleme için Google hesabınla giriş yapabilir ya da hesap açmadan örnek derslerle misafir modunda test edebilirsin.
              </p>

              {feedback && (
                <p role="status" className="text-xs font-medium text-center text-warning-ink">
                  {feedback}
                </p>
              )}
            </div>
          </section>
        </div>
      </main>

      <footer className="py-4 px-6 border-t border-line text-center text-xs text-ink-muted">
        DersRotası · Kişisel Video Ders ve Çalışma Takip Uygulaması
      </footer>
    </div>
  );
});
