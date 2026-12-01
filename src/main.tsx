import React from 'react';
import ReactDOM from 'react-dom/client';
import './i18n';
import App from './App';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { useWorkspaceStore } from './stores/useWorkspaceStore';
import './styles.css';

function recoverRootWorkspace() {
  useWorkspaceStore.setState({
    dashboardView: 'projects',
    groupBy: 'none',
    activeTabId: 'home',
  });
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary fullScreen onRecover={recoverRootWorkspace}>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
