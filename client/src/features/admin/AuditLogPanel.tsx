import { useQuery } from '@tanstack/react-query';
import type { AuditLogEntry } from '@ziwani/shared';
import { useState } from 'react';
import { Button, DataTable, EmptyState, Panel, TextField, type Column } from '../../components';
import { formatDate } from '../../lib/format';
import { auditService } from '../../services/audit';

export function AuditLogPanel() {
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['audit-logs', action, from, to, page],
    queryFn: () =>
      auditService.list({
        ...(action.trim() ? { action: action.trim() } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        page,
        pageSize: 10,
      }),
  });

  const columns: Column<AuditLogEntry>[] = [
    {
      key: 'when',
      header: 'Date',
      render: (e) => formatDate(e.createdAt.slice(0, 10)),
    },
    {
      key: 'action',
      header: 'Action',
      primary: true,
      render: (e) => e.action,
    },
    {
      key: 'actor',
      header: 'User',
      render: (e) => e.userFullName ?? e.userEmail ?? 'System',
    },
    {
      key: 'target',
      header: 'Target',
      render: (e) => (e.entity ? `${e.entity}${e.entityId ? ` #${e.entityId}` : ''}` : '-'),
    },
    {
      key: 'detail',
      header: 'Detail',
      render: (e) => e.detail ?? '-',
    },
  ];

  const totalPages = query.data ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize)) : 1;

  return (
    <Panel title="Audit logs" flush>
      <div className="grid grid-cols-1 gap-md border-b border-border bg-surface-subtle p-lg md:grid-cols-3">
        <TextField
          label="Action"
          placeholder="e.g. LOGIN_SUCCESS, STAFF_CREATED"
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setPage(1);
          }}
        />
        <TextField
          label="From date"
          type="date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            setPage(1);
          }}
        />
        <TextField
          label="To date"
          type="date"
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            setPage(1);
          }}
        />
      </div>

      {query.isLoading ? (
        <p className="px-lg py-xl text-body-md text-ink-muted">Loading</p>
      ) : query.isError ? (
        <p role="alert" className="px-lg py-xl text-body-md text-brick-text">
          Could not load audit logs.
        </p>
      ) : (
        <>
          <DataTable
            caption="Audit logs"
            columns={columns}
            rows={query.data?.items ?? []}
            rowKey={(e) => e.id}
            empty={<EmptyState title="No audit events match" description="Try clearing the date or action filters." />}
          />
          {query.data && query.data.total > query.data.pageSize ? (
            <div className="flex items-center justify-between border-t border-border px-lg py-md text-body-md text-ink-muted">
              <span className="tabular-nums">{`Page ${page} of ${totalPages} (${query.data.total} events)`}</span>
              <div className="flex gap-sm">
                <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <Button variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
}
