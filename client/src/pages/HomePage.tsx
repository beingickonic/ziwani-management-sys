import { PageHeader, Panel, EmptyState } from '../components';
import { useAuth } from '../features/auth/AuthContext';

export function HomePage() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader title="Home" description={user ? `Signed in as ${user.fullName}` : undefined} />
      <Panel>
        <EmptyState title="Customer home" description="This module is not built yet." />
      </Panel>
    </>
  );
}
