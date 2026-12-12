import { PageHeader, Panel, EmptyState } from '../components';
import { useAuth } from '../features/auth/AuthContext';

export function DriverPage() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader title="My deliveries" description={user ? `Signed in as ${user.fullName}` : undefined} />
      <Panel>
        <EmptyState title="Driver home" description="This module is not built yet." />
      </Panel>
    </>
  );
}
