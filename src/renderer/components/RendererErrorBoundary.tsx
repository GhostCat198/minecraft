import React from 'react';

type Props = {
  children: React.ReactNode;
};

type State = {
  hasError: boolean;
  message: string;
  stack: string;
};

export default class RendererErrorBoundary extends React.Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
    stack: ''
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message,
      stack: error.stack ?? ''
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[renderer-error-boundary]', error, info.componentStack);
  }

  render(): React.ReactNode {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="boot-fallback">
        <div className="boot-card">
          <h1>Интерфейс не смог загрузиться</h1>
          <p>Electron запустился, но renderer получил ошибку React/JavaScript. Это лучше, чем пустой чёрный экран: ошибка сохранена в консоль и renderer.log.</p>
          <p><strong>Ошибка:</strong> {this.state.message || 'Неизвестная ошибка renderer.'}</p>
          <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 320, overflow: 'auto' }}>{this.state.stack}</pre>
          <p>Проверьте локальный лог: %APPDATA%\\Minecraft Local Control\\logs\\renderer.log</p>
        </div>
      </div>
    );
  }
}
