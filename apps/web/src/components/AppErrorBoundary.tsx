import { Component, type ReactNode } from 'react';
import { UnexpectedErrorPage } from '@/pages/system/SystemPages';

interface State {
  hasError: boolean;
}

/** Last-resort boundary: users always get the branded error page, never a blank screen. */
export class AppErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown): void {
    // Log to console only — error details (which may include user data in
    // messages) are never sent anywhere from the browser in Phase 1.
    console.error('Unexpected application error', error);
  }

  render(): ReactNode {
    if (this.state.hasError) return <UnexpectedErrorPage />;
    return this.props.children;
  }
}
