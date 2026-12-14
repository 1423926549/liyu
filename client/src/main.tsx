import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { IncomingCallPopup } from './components/IncomingCallPopup.tsx';
import './index.css';

// Disable default WebView2 browser context menu (Back/Reload/Save as/Print/DevTools)
document.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

const popupMode = new URLSearchParams(window.location.search).get('popup');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {popupMode === 'call' ? <IncomingCallPopup /> : <App />}
  </React.StrictMode>,
);
