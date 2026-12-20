import { lazy, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { queryClient } from './lib/queryClient';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { RequireAdmin } from './components/auth/RequireAdmin';
import { RequireMediator } from './components/auth/RequireMediator';
import { FlyToCartProvider } from './components/motion';
import { AuthProvider } from './context/AuthContext';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { SharedLedgerPage } from './pages/public/SharedLedgerPage';
import { SharedMediatorPage } from './pages/public/SharedMediatorPage';
import { SharedSpecialCatalogPage } from './pages/public/SharedSpecialCatalogPage';

const SharedFixedCatalogPage = lazy(() =>
  import('./pages/public/SharedFixedCatalogPage').then((m) => ({
    default: m.SharedFixedCatalogPage,
  })),
);
const PublicFixedProductPage = lazy(() =>
  import('./pages/public/PublicFixedProductPage').then((m) => ({
    default: m.PublicFixedProductPage,
  })),
);
const FixedCatalogPage = lazy(() =>
  import('./pages/admin/FixedCatalogPage').then((m) => ({
    default: m.FixedCatalogPage,
  })),
);
import { DashboardPage as UserDashboardPage } from './pages/user/DashboardPage';
import { DiscoverPage } from './pages/user/DiscoverPage';
import { DealDetailPage } from './pages/user/DealDetailPage';
import { UserDealsPage } from './pages/user/DealsPage';
import { OrdersPage } from './pages/user/OrdersPage';
import { ProfilePage } from './pages/user/ProfilePage';
import { SavedPage } from './pages/user/SavedPage';
import { SellersPage } from './pages/user/SellersPage';
import { SupportPage as UserSupportPage } from './pages/user/SupportPage';
import { ThreadPage } from './pages/user/ThreadPage';
import { MediatorDashboard } from './pages/mediator/MediatorDashboard';
import { MediatorShopPage } from './pages/mediator/MediatorShopPage';
import { MyOrdersPage } from './pages/mediator/MyOrdersPage';
import { PendingReviewsPage } from './pages/mediator/PendingReviewsPage';
import { QueuePage } from './pages/mediator/QueuePage';
import { CasePage } from './pages/mediator/CasePage';
import { LogPage } from './pages/mediator/LogPage';
import { DashboardPage } from './pages/admin/DashboardPage';
import { ProductsPage } from './pages/admin/ProductsPage';
import { ProductFormPage } from './pages/admin/ProductFormPage';
import { BrandsPage } from './pages/admin/BrandsPage';
import { CommissionsPage } from './pages/admin/CommissionsPage';
import { UsersPage } from './pages/admin/UsersPage';
import { AdminDealsPage } from './pages/admin/DealsPage';
import { SettingsPage } from './pages/admin/SettingsPage';
import { SupportPage as AdminSupportPage } from './pages/admin/SupportPage';

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <FlyToCartProvider>
          <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/shared/ledger/:id" element={<SharedLedgerPage />} />
          <Route
            path="/shared/mediator/:shareId"
            element={<SharedMediatorPage />}
          />
          <Route
            path="/shared/special/:shareId"
            element={<SharedSpecialCatalogPage />}
          />
          <Route
            path="/shared/fixed-catalog/:shareId"
            element={
              <Suspense
                fallback={
                  <div className="min-h-dvh bg-canvas flex items-center justify-center">
                    <span className="sv-spinner" aria-label="Loading catalog" />
                  </div>
                }
              >
                <SharedFixedCatalogPage />
              </Suspense>
            }
          />
          <Route
            path="/fixed-product/:productId"
            element={
              <Suspense
                fallback={
                  <div className="min-h-dvh bg-canvas flex items-center justify-center">
                    <span className="sv-spinner" aria-label="Loading product" />
                  </div>
                }
              >
                <PublicFixedProductPage />
              </Suspense>
            }
          />

          {/* User Portal (Protected for Member role) */}
          <Route
            path="/user"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <Navigate to="/user/discover" replace />
              </ProtectedRoute>
            }
          />
          <Route
            path="/user/dashboard"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <UserDashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/user/discover"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <DiscoverPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/user/deal/:id"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <DealDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/user/deals"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <UserDealsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/user/orders"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <OrdersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/user/saved"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <SavedPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/user/sellers"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <SellersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/user/profile"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <ProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/user/thread"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <ThreadPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/user/thread/:id"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <ThreadPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/user/support"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <UserSupportPage />
              </ProtectedRoute>
            }
          />

          {/* Mediator Portal (Protected for Mediator role + Admin approval gate) */}
          <Route
            path="/mediator"
            element={
              <ProtectedRoute allowedRoles={['mediator']}>
                <RequireMediator>
                  <Navigate to="/mediator/dashboard" replace />
                </RequireMediator>
              </ProtectedRoute>
            }
          />
          <Route
            path="/mediator/dashboard"
            element={
              <ProtectedRoute allowedRoles={['mediator']}>
                <RequireMediator>
                  <MediatorDashboard />
                </RequireMediator>
              </ProtectedRoute>
            }
          />
          <Route
            path="/mediator/orders"
            element={
              <ProtectedRoute allowedRoles={['mediator']}>
                <RequireMediator>
                  <MyOrdersPage />
                </RequireMediator>
              </ProtectedRoute>
            }
          />
          <Route
            path="/mediator/overdue-reviews"
            element={
              <ProtectedRoute allowedRoles={['mediator']}>
                <RequireMediator>
                  <PendingReviewsPage />
                </RequireMediator>
              </ProtectedRoute>
            }
          />
          <Route
            path="/mediator/shop"
            element={
              <ProtectedRoute allowedRoles={['mediator']}>
                <RequireMediator>
                  <MediatorShopPage />
                </RequireMediator>
              </ProtectedRoute>
            }
          />
          <Route
            path="/mediator/queue"
            element={
              <ProtectedRoute allowedRoles={['mediator']}>
                <RequireMediator>
                  <QueuePage />
                </RequireMediator>
              </ProtectedRoute>
            }
          />
          <Route
            path="/mediator/case"
            element={
              <ProtectedRoute allowedRoles={['mediator']}>
                <RequireMediator>
                  <CasePage />
                </RequireMediator>
              </ProtectedRoute>
            }
          />
          <Route
            path="/mediator/case/:id"
            element={
              <ProtectedRoute allowedRoles={['mediator']}>
                <RequireMediator>
                  <CasePage />
                </RequireMediator>
              </ProtectedRoute>
            }
          />
          <Route
            path="/mediator/log"
            element={
              <ProtectedRoute allowedRoles={['mediator']}>
                <RequireMediator>
                  <LogPage />
                </RequireMediator>
              </ProtectedRoute>
            }
          />
          <Route
            path="/mediator/log/:id"
            element={
              <ProtectedRoute allowedRoles={['mediator']}>
                <RequireMediator>
                  <LogPage />
                </RequireMediator>
              </ProtectedRoute>
            }
          />
          <Route
            path="/mediator/profile"
            element={
              <ProtectedRoute allowedRoles={['mediator']}>
                <RequireMediator>
                  <ProfilePage variant="mediator" />
                </RequireMediator>
              </ProtectedRoute>
            }
          />
          <Route
            path="/mediator/support"
            element={
              <ProtectedRoute allowedRoles={['mediator']}>
                <RequireMediator>
                  <UserSupportPage variant="mediator" />
                </RequireMediator>
              </ProtectedRoute>
            }
          />

          {/* Admin Portal (Protected for Admin role) */}
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <RequireAdmin>
                  <Navigate to="/admin/dashboard" replace />
                </RequireAdmin>
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/dashboard"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <RequireAdmin>
                  <DashboardPage />
                </RequireAdmin>
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/products"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <ProductsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/fixed-catalog"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <RequireAdmin>
                  <Suspense
                    fallback={
                      <div className="min-h-dvh bg-canvas flex items-center justify-center">
                        <span className="sv-spinner" aria-label="Loading fixed catalog" />
                      </div>
                    }
                  >
                    <FixedCatalogPage />
                  </Suspense>
                </RequireAdmin>
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/products/new"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <ProductFormPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/products/:id/edit"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <ProductFormPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/brands"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <BrandsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/commissions"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <CommissionsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/users"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <UsersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/deals"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminDealsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/settings"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <SettingsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/support"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminSupportPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/*"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <Navigate to="/admin/dashboard" replace />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
        </FlyToCartProvider>
    </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
