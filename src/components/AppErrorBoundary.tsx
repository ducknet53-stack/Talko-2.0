import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { TalkoLogo } from './TalkoLogo';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: null,
    };
  }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    const message =
      error instanceof Error && error.message.trim()
        ? error.message.trim()
        : 'Beklenmeyen bir arayüz hatası oluştu.';
    return {
      hasError: true,
      errorMessage: message,
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('[Talko Render Error]', error, info.componentStack);
  }

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-dvh w-full flex flex-col items-center justify-center p-4 sm:p-6 bg-slate-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-lg overflow-hidden">
          <div className="h-1.5 bg-[#0066FF]" />
          <div className="p-6 space-y-4 text-center">
            <div className="inline-flex justify-center">
              <TalkoLogo size={40} showWordmark={false} />
            </div>

            <div className="mx-auto w-11 h-11 rounded-full bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>

            <div className="space-y-1.5">
              <h1 className="font-display text-lg font-bold text-gray-900 dark:text-white">
                Uygulama yüklenirken bir sorun oluştu
              </h1>
              <p className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                Talko arayüzü beklenmeyen bir hata nedeniyle durduruldu. Sayfayı
                yenileyerek tekrar deneyebilirsiniz.
              </p>
            </div>

            {this.state.errorMessage && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/80 dark:bg-red-950/30 px-3.5 py-2.5 text-left text-xs text-red-700 dark:text-red-300 break-words [overflow-wrap:anywhere]"
              >
                {this.state.errorMessage}
              </div>
            )}

            <button
              type="button"
              onClick={this.handleReload}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF]"
            >
              <RotateCw className="w-4 h-4" />
              <span>Sayfayı Yenile</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
