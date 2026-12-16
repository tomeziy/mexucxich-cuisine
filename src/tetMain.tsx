import React from 'react';
import ReactDOM from 'react-dom/client';
import { TetOrderPage } from './pages/TetOrderPage';
import './index.css';

const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <TetOrderPage />
    </React.StrictMode>
  );
}
