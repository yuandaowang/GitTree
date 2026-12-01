import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, RotateCcw, ArrowLeft } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string | number;
  fullScreen?: boolean;
  onRecover?: () => void;
  recoverLabel?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

function ErrorFallback({
  error,
  fullScreen,
  onRetry,
  onRecover,
  recoverLabel,
}: {
  error: Error;
  fullScreen?: boolean;
  onRetry: () => void;
  onRecover?: () => void;
  recoverLabel?: string;
}) {
  const { t } = useTranslation('common');

  return (
    <div
      className={
        fullScreen
          ? 'min-h-screen w-screen flex items-center justify-center p-6 bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100'
          : 'flex-1 flex items-center justify-center p-6'
      }
    >
      <div className="max-w-md w-full bg-white dark:bg-gray-900 border border-rose-200 dark:border-rose-900/60 rounded-xl p-5 shadow-xs space-y-3 text-center">
        <div className="w-10 h-10 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
            {t('errorBoundary.title')}
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {t('errorBoundary.description')}
          </p>
        </div>
        {error.message && (
          <pre className="text-left text-[11px] font-mono bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-lg p-2.5 text-rose-600 dark:text-rose-400 overflow-x-auto max-h-28 whitespace-pre-wrap break-words">
            {error.message}
          </pre>
        )}
        <div className="flex items-center justify-center gap-2 pt-1">
          {onRecover && (
            <button
              type="button"
              onClick={onRecover}
              className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{recoverLabel || t('errorBoundary.backToProjects')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t('errorBoundary.retry')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** Catch unexpected render errors in child subviews so persisted view state cannot lock the app in a blank screen. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private handleRetry = () => {
    this.setState({ error: null });
  };

  private handleRecover = () => {
    this.props.onRecover?.();
    this.setState({ error: null });
  };

  render() {
    if (this.state.error) {
      return (
        <ErrorFallback
          error={this.state.error}
          fullScreen={this.props.fullScreen}
          onRetry={this.handleRetry}
          onRecover={this.props.onRecover ? this.handleRecover : undefined}
          recoverLabel={this.props.recoverLabel}
        />
      );
    }
    return this.props.children;
  }
}
