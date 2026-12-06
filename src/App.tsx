import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { RequireAdmin } from './components/auth/RequireAdmin';
import { RequireMediator } from './components/auth/RequireMediator';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { DashboardPage as UserDashboardPage } from './pages/user/DashboardPage';
import { DiscoverPage } from './pages/user/DiscoverPage';
import { DealDetailPage } from './pages/user/DealDetailPage';
import { UserDealsPage } from './pages/user/DealsPage';
import { OrdersPage } from './pages/user/OrdersPage';
import { ProfilePage } from './pages/user/ProfilePage';
import { SavedPage } from './pages/user/SavedPage';
import { SellersPage } from './pages/user/SellersPage';
import { ThreadPage } from './pages/user/ThreadPage';
import { QueuePage } from './pages/mediator/QueuePage';
import { CasePage } from './pages/mediator/CasePage';
import { LogPage } from './pages/mediator/LogPage';
import { DashboardPage } from './pages/admin/DashboardPage';
import { ProductsPage } from './pages/admin/ProductsPage';
import { ProductFormPage } from './pages/admin/ProductFormPage';
import { BrandsPage } from './pages/admin/BrandsPage';
import { UsersPage } from './pages/admin/UsersPage';
import { AdminDealsPage } from './pages/admin/DealsPage';
import { SettingsPage } from './pages/admin/SettingsPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />

        {/* User Portal */}
        <Route path="/user" element={<UserDashboardPage />} />
        <Route path="/user/discover" element={<DiscoverPage />} />
        <Route path="/user/deal/:id" element={<DealDetailPage />} />
        <Route path="/user/deals" element={<UserDealsPage />} />
        <Route path="/user/orders" element={<OrdersPage />} />
        <Route path="/user/saved" element={<SavedPage />} />
        <Route path="/user/sellers" element={<SellersPage />} />
        <Route path="/user/profile" element={<ProfilePage />} />
        <Route path="/user/thread" element={<ThreadPage />} />
        <Route path="/user/thread/:id" element={<ThreadPage />} />

        {/* Mediator Portal (gated by RequireMediator) */}
        <Route
          path="/mediator/queue"
          element={
            <RequireMediator>
              <QueuePage />
            </RequireMediator>
          }
        />
        <Route
          path="/mediator/case"
          element={
            <RequireMediator>
              <CasePage />
            </RequireMediator>
          }
        />
        <Route
          path="/mediator/case/:id"
          element={
            <RequireMediator>
              <CasePage />
            </RequireMediator>
          }
        />
        <Route
          path="/mediator/log"
          element={
            <RequireMediator>
              <LogPage />
            </RequireMediator>
          }
        />
        <Route
          path="/mediator/log/:id"
          element={
            <RequireMediator>
              <LogPage />
            </RequireMediator>
          }
        />
        <Route
          path="/mediator/profile"
          element={
            <RequireMediator>
              <ProfilePage variant="mediator" />
            </RequireMediator>
          }
        />

        {/* Admin Portal (gated by RequireAdmin) */}
        <Route
          path="/admin"
          element={
            <RequireAdmin>
              <Navigate to="/admin/dashboard" replace />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/dashboard"
          element={
            <RequireAdmin>
              <DashboardPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/products"
          element={
            <RequireAdmin>
              <ProductsPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/products/new"
          element={
            <RequireAdmin>
              <ProductFormPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/products/:id/edit"
          element={
            <RequireAdmin>
              <ProductFormPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/brands"
          element={
            <RequireAdmin>
              <BrandsPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/users"
          element={
            <RequireAdmin>
              <UsersPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/deals"
          element={
            <RequireAdmin>
              <AdminDealsPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/settings"
          element={
            <RequireAdmin>
              <SettingsPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/*"
          element={
            <RequireAdmin>
              <Navigate to="/admin/dashboard" replace />
            </RequireAdmin>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
