import { EmptyState, PageHeader, Panel } from '../components';

export function PlaceholderPage({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <Panel>
        <EmptyState title={title} description="This module is not built yet." />
      </Panel>
    </>
  );
}
