import { EmptyState, Panel } from '../components';

export function PlaceholderPage({ title }: { title: string }) {
  return (
    <Panel>
      <EmptyState title={title} description="This module is not built yet." />
    </Panel>
  );
}
