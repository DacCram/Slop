import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ModeErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string | number | null;
  onExit?: () => void;
  fallbackTitle?: string;
}

interface ModeErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Isolates rendering or gesture errors inside active study modes so a card swipe or transition
 * glitch cannot crash the entire application shell.
 */
export class ModeErrorBoundary extends Component<ModeErrorBoundaryProps, ModeErrorBoundaryState> {
  state: ModeErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): ModeErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected display error',
    };
  }

  componentDidUpdate(prevProps: ModeErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error captured by boundary; UI falls back gracefully to recovery actions.
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        data-testid="mode-error-fallback"
        className="mx-auto my-8 max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-center shadow-sm space-y-4"
      >
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            {this.props.fallbackTitle || 'Something interrupted this card'}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Your progress is safe. Reload the view or return to your deck list.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={this.handleRecover}
            className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs min-h-[40px]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reload card</span>
          </button>
          {this.props.onExit && (
            <button
              type="button"
              onClick={this.props.onExit}
              className="btn-secondary px-4 py-2 text-xs min-h-[40px]"
            >
              Back
            </button>
          )}
        </div>
      </div>
    );
  }
}
