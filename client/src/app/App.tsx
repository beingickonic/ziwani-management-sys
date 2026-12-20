import { lazy, Suspense, type ComponentType } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout, RouteFallback } from '../layouts/AppLayout';
import { LandingPage } from '../pages/LandingPage';
import { LoginPage } from '../pages/LoginPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { RegisterPage } from '../pages/RegisterPage';
import { PublicOnly, RequireAuth, RequireRole } from './RouteGuards';

function lazyPage<TModule extends Record<string, unknown>, TKey extends keyof TModule>(
  loader: () => Promise<TModule>,
  exportName: TKey,
) {
  return lazy(() =>
    loader().then((module) => ({
      default: module[exportName] as ComponentType,
    })),
  );
}

const TodayPage = lazyPage(() => import('../pages/TodayPage'), 'TodayPage');
const HousesPage = lazyPage(() => import('../pages/HousesPage'), 'HousesPage');
const HouseDetailPage = lazyPage(() => import('../pages/HouseDetailPage'), 'HouseDetailPage');
const FlocksPage = lazyPage(() => import('../pages/FlocksPage'), 'FlocksPage');
const FlockDetailPage = lazyPage(() => import('../pages/FlockDetailPage'), 'FlockDetailPage');
const EggsPage = lazyPage(() => import('../pages/EggsPage'), 'EggsPage');
const FeedPage = lazyPage(() => import('../pages/FeedPage'), 'FeedPage');
const HealthPage = lazyPage(() => import('../pages/HealthPage'), 'HealthPage');
const ProductsPage = lazyPage(() => import('../pages/ProductsPage'), 'ProductsPage');
const ProductDetailPage = lazyPage(() => import('../pages/ProductDetailPage'), 'ProductDetailPage');
const FinancePage = lazyPage(() => import('../pages/FinancePage'), 'FinancePage');
const SuppliersPage = lazyPage(() => import('../pages/SuppliersPage'), 'SuppliersPage');
const SupplierDetailPage = lazyPage(() => import('../pages/SupplierDetailPage'), 'SupplierDetailPage');
const ReportsPage = lazyPage(() => import('../pages/ReportsPage'), 'ReportsPage');
const OrdersPage = lazyPage(() => import('../pages/OrdersPage'), 'OrdersPage');
const OrderDetailPage = lazyPage(() => import('../pages/OrderDetailPage'), 'OrderDetailPage');
const DeliveriesPage = lazyPage(() => import('../pages/DeliveriesPage'), 'DeliveriesPage');
const DeliveryZonesPage = lazyPage(() => import('../pages/DeliveryZonesPage'), 'DeliveryZonesPage');
const UsersPage = lazyPage(() => import('../pages/UsersPage'), 'UsersPage');
const HomePage = lazyPage(() => import('../pages/HomePage'), 'HomePage');
const CustomerNotificationsPage = lazyPage(() => import('../pages/HomePage'), 'CustomerNotificationsPage');
const CustomerAccountPage = lazyPage(() => import('../pages/HomePage'), 'CustomerAccountPage');
const CustomerSupportPage = lazyPage(() => import('../pages/HomePage'), 'CustomerSupportPage');
const CustomerCataloguePage = lazyPage(() => import('../pages/CustomerCataloguePage'), 'CustomerCataloguePage');
const CustomerProductDetailPage = lazyPage(
  () => import('../pages/CustomerProductDetailPage'),
  'CustomerProductDetailPage',
);
const CartPage = lazyPage(() => import('../pages/CartPage'), 'CartPage');
const CheckoutPage = lazyPage(() => import('../pages/CheckoutPage'), 'CheckoutPage');
const CustomerOrdersPage = lazyPage(() => import('../pages/CustomerOrdersPage'), 'CustomerOrdersPage');
const CustomerOrderDetailPage = lazyPage(
  () => import('../pages/CustomerOrderDetailPage'),
  'CustomerOrderDetailPage',
);
const DriverPage = lazyPage(() => import('../pages/DriverPage'), 'DriverPage');

export function App() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1280px] p-lg lg:p-xl">
          <RouteFallback />
        </div>
      }
    >
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route element={<PublicOnly />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route element={<RequireRole roles={['ADMIN', 'MANAGER', 'WORKER']} />}>
              <Route path="/today" element={<TodayPage />} />
              <Route path="/houses" element={<HousesPage />} />
              <Route path="/houses/:id" element={<HouseDetailPage />} />
              <Route path="/flocks" element={<FlocksPage />} />
              <Route path="/flocks/:id" element={<FlockDetailPage />} />
              <Route path="/eggs" element={<EggsPage />} />
              <Route path="/feed" element={<FeedPage />} />
              <Route path="/health" element={<HealthPage />} />
              <Route path="/products" element={<ProductsPage />} />
              <Route path="/products/:id" element={<ProductDetailPage />} />
            </Route>
            <Route element={<RequireRole roles={['ADMIN', 'MANAGER']} />}>
              <Route path="/finance" element={<FinancePage />} />
              <Route path="/suppliers" element={<SuppliersPage />} />
              <Route path="/suppliers/:id" element={<SupplierDetailPage />} />
              <Route path="/reports" element={<ReportsPage />} />
            </Route>
            <Route element={<RequireRole roles={['ADMIN', 'MANAGER', 'DISPATCHER']} />}>
              <Route path="/orders" element={<OrdersPage />} />
              <Route path="/orders/:id" element={<OrderDetailPage />} />
              <Route path="/deliveries" element={<DeliveriesPage />} />
              <Route path="/delivery-zones" element={<DeliveryZonesPage />} />
            </Route>
            <Route element={<RequireRole roles={['ADMIN']} />}>
              <Route path="/users" element={<UsersPage />} />
            </Route>
            <Route element={<RequireRole roles={['CUSTOMER']} />}>
              <Route path="/home" element={<HomePage />} />
              <Route path="/home/products" element={<CustomerCataloguePage />} />
              <Route path="/home/products/:id" element={<CustomerProductDetailPage />} />
              <Route path="/home/cart" element={<CartPage />} />
              <Route path="/home/checkout" element={<CheckoutPage />} />
              <Route path="/home/orders" element={<CustomerOrdersPage />} />
              <Route path="/home/orders/:id" element={<CustomerOrderDetailPage />} />
              <Route path="/home/deliveries" element={<Navigate to="/home/orders" replace />} />
              <Route path="/home/notifications" element={<CustomerNotificationsPage />} />
              <Route path="/home/account" element={<CustomerAccountPage />} />
              <Route path="/home/support" element={<CustomerSupportPage />} />
            </Route>
            <Route element={<RequireRole roles={['DRIVER']} />}>
              <Route path="/driver" element={<DriverPage />} />
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
