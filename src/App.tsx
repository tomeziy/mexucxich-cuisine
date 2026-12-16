import React from 'react';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import { StoreProvider } from './context/StoreContext';
import { Layout } from './components/layout/Layout';
import { PosPage } from './pages/PosPage';
import { ProductsPage } from './pages/ProductsPage';
import { ReportsPage } from './pages/ReportsPage';
import { CustomersPage } from './pages/CustomersPage';
import { SettingsPage } from './pages/SettingsPage';
import { TetOrderPage } from './pages/TetOrderPage';
import { TetAdminPage } from './pages/TetAdminPage';

export const App: React.FC = () => {
  return (
    <Router>
      <Routes>
        <Route path="/dat-tet" element={<TetOrderPage />} />
        <Route
          path="/"
          element={
            <StoreProvider>
              <Layout />
            </StoreProvider>
          }
        >
          <Route index element={<PosPage />} />
          <Route path="tet" element={<TetAdminPage />} />
          <Route path="products" element={<ProductsPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
      </Routes>
    </Router>
  );
};

export default App;
