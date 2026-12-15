import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './styles/variables.css';
import './styles/tailwind-base.css';
import './styles/typography.css';
import './styles/components.css';
import './styles/global.css';
import './index.css';
import './styles/theme.css';
import App from './App.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { reloadOnceForStaleChunk } from './utils/chunkRecovery.js';
import { installMaintenanceFetchInterceptor } from './utils/maintenanceClient.js';

installMaintenanceFetchInterceptor();

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadOnceForStaleChunk()) {
      event.preventDefault();
    }
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>
);
