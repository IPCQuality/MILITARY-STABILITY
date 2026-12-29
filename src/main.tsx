import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './frontend/App.tsx';
import { ErrorBoundary } from './frontend/ui/ErrorBoundary.tsx';
import './frontend/styles/index.css';

if (import.meta.env.PROD && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisterError(err) {
      console.warn('PWA service worker registration skipped:', err);
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

(window as unknown as { __msBooted?: boolean }).__msBooted = true;
try {
  window.sessionStorage.removeItem('ms_chunk_retry_v1');
} catch {
  // Abaikan jika akses sessionStorage dibatasi
}
