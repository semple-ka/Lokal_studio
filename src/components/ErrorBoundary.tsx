import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  panelName?: string;
  onResetView?: () => void;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error occurred.',
    };
  }

  public componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (prevProps.panelName !== this.props.panelName && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onResetView?.();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="bg-[#11161F] border border-[#232C3B] rounded-2xl p-6 max-w-lg mx-auto my-8 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                {this.props.panelName ? `${this.props.panelName} encountered an error` : 'Workspace error'}
              </h2>
              <p className="text-xs font-mono text-[#94A3B8] break-words">
                {this.state.message}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={this.handleReset}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#3B82F6] text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Recover Panel
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[40px] px-4 py-2 rounded-lg border border-[#232C3B] text-xs font-medium text-[#CBD5E1] hover:text-white"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
