import React, { Suspense, lazy } from 'react';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';

const TetOrderPage = lazy(() =>
  import('./pages/TetOrderPage').then(m => ({ default: m.TetOrderPage }))
);
const StoreProvider = lazy(() =>
  import('./context/StoreContext').then(m => ({ default: m.StoreProvider }))
);
const Layout = lazy(() =>
  import('./components/layout/Layout').then(m => ({ default: m.Layout }))
);
const PosPage = lazy(() =>
  import('./pages/PosPage').then(m => ({ default: m.PosPage }))
);
const ProductsPage = lazy(() =>
  import('./pages/ProductsPage').then(m => ({ default: m.ProductsPage }))
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then(m => ({ default: m.ReportsPage }))
);
const CustomersPage = lazy(() =>
  import('./pages/CustomersPage').then(m => ({ default: m.CustomersPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then(m => ({ default: m.SettingsPage }))
);
const TetAdminPage = lazy(() =>
  import('./pages/TetAdminPage').then(m => ({ default: m.TetAdminPage }))
);

const RouteLoadingFallback: React.FC = () => (
  <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm font-bold">
    Đang tải Mexucxich Cuisine...
  </div>
);

export const App: React.FC = () => {
  return (
    <Router>
      <Suspense fallback={<RouteLoadingFallback />}>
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
      </Suspense>
    </Router>
  );
};

export default App;
