import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from '../layouts/AppLayout';
import { DeliveriesPage } from '../pages/DeliveriesPage';
import { DeliveryZonesPage } from '../pages/DeliveryZonesPage';
import { DriverPage } from '../pages/DriverPage';
import { EggsPage } from '../pages/EggsPage';
import { FeedPage } from '../pages/FeedPage';
import { FinancePage } from '../pages/FinancePage';
import { FlockDetailPage } from '../pages/FlockDetailPage';
import { FlocksPage } from '../pages/FlocksPage';
import { HealthPage } from '../pages/HealthPage';
import { CustomerCataloguePage } from '../pages/CustomerCataloguePage';
import { CustomerProductDetailPage } from '../pages/CustomerProductDetailPage';
import { CartPage } from '../pages/CartPage';
import {
  CustomerAccountPage,
  CustomerNotificationsPage,
  CustomerSupportPage,
  HomePage,
} from '../pages/HomePage';
import { CheckoutPage } from '../pages/CheckoutPage';
import { CustomerOrderDetailPage } from '../pages/CustomerOrderDetailPage';
import { CustomerOrdersPage } from '../pages/CustomerOrdersPage';
import { HouseDetailPage } from '../pages/HouseDetailPage';
import { HousesPage } from '../pages/HousesPage';
import { OrderDetailPage } from '../pages/OrderDetailPage';
import { OrdersPage } from '../pages/OrdersPage';
import { LandingPage } from '../pages/LandingPage';
import { LoginPage } from '../pages/LoginPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { PlaceholderPage } from '../pages/PlaceholderPage';
import { ProductDetailPage } from '../pages/ProductDetailPage';
import { ProductsPage } from '../pages/ProductsPage';
import { RegisterPage } from '../pages/RegisterPage';
import { ReportsPage } from '../pages/ReportsPage';
import { SupplierDetailPage } from '../pages/SupplierDetailPage';
import { SuppliersPage } from '../pages/SuppliersPage';
import { TodayPage } from '../pages/TodayPage';
import { UsersPage } from '../pages/UsersPage';
import { PublicOnly, RequireAuth, RequireRole } from './RouteGuards';

export function App() {
  return (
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
            <Route path="/customers" element={<PlaceholderPage title="Customers" />} />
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
  );
}
