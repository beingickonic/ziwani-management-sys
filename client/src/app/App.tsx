import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '../layouts/AppLayout';
import { DriverPage } from '../pages/DriverPage';
import { HomePage } from '../pages/HomePage';
import { LandingPage } from '../pages/LandingPage';
import { LoginPage } from '../pages/LoginPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { PlaceholderPage } from '../pages/PlaceholderPage';
import { RegisterPage } from '../pages/RegisterPage';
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
            <Route path="/flocks" element={<PlaceholderPage title="Flocks and houses" />} />
            <Route path="/eggs" element={<PlaceholderPage title="Eggs" />} />
            <Route path="/feed" element={<PlaceholderPage title="Feed" />} />
            <Route path="/health" element={<PlaceholderPage title="Health" />} />
          </Route>
          <Route element={<RequireRole roles={['ADMIN', 'MANAGER']} />}>
            <Route path="/finance" element={<PlaceholderPage title="Finance" />} />
            <Route path="/suppliers" element={<PlaceholderPage title="Suppliers" />} />
            <Route path="/customers" element={<PlaceholderPage title="Customers" />} />
            <Route path="/reports" element={<PlaceholderPage title="Reports" />} />
          </Route>
          <Route element={<RequireRole roles={['ADMIN', 'MANAGER', 'DISPATCHER']} />}>
            <Route path="/orders" element={<PlaceholderPage title="Orders" />} />
            <Route path="/deliveries" element={<PlaceholderPage title="Deliveries" />} />
          </Route>
          <Route element={<RequireRole roles={['ADMIN']} />}>
            <Route path="/users" element={<UsersPage />} />
          </Route>
          <Route element={<RequireRole roles={['CUSTOMER']} />}>
            <Route path="/home" element={<HomePage />} />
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
