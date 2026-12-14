import { zodResolver } from '@hookform/resolvers/zod';
import { ROLES, resetPasswordSchema, type Role, type UserListItem } from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button, Modal, SelectField, StatusDot, TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { usersService } from '../../services/users';
import { useAuth } from '../auth/AuthContext';

const ROLE_OPTIONS = ROLES.map((r) => ({ value: r, label: r.charAt(0) + r.slice(1).toLowerCase() }));

export function UserDetailsModal({
  user,
  onClose,
}: {
  user: UserListItem | null;
  onClose: () => void;
}) {
  const { user: currentAdmin } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [role, setRole] = useState<Role>(user?.role ?? 'WORKER');
  const [status, setStatus] = useState<'ACTIVE' | 'DISABLED'>(user?.status === 'DISABLED' ? 'DISABLED' : 'ACTIVE');
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setFullName(user.fullName);
    setPhone(user.phone ?? '');
    setRole(user.role);
    setStatus(user.status === 'DISABLED' ? 'DISABLED' : 'ACTIVE');
    setActionError(null);
  }, [user]);

  const {
    register,
    handleSubmit,
    reset: resetPwForm,
    formState: { errors },
  } = useForm<z.infer<typeof resetPasswordSchema>>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { newPassword: '' },
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
  };

  const update = useMutation({
    mutationFn: (payload: {
      id: number;
      fullName?: string;
      phone?: string | null;
      role?: Role;
      status?: 'ACTIVE' | 'DISABLED';
      unlock?: boolean;
    }) =>
      usersService.update(payload.id, {
        ...(payload.fullName !== undefined ? { fullName: payload.fullName } : {}),
        ...(payload.phone !== undefined ? { phone: payload.phone } : {}),
        ...(payload.role !== undefined ? { role: payload.role } : {}),
        ...(payload.status !== undefined ? { status: payload.status } : {}),
        ...(payload.unlock ? { unlock: true } : {}),
      }),
    onSuccess: (_data, vars) => {
      toast.show(vars.unlock ? 'Account unlocked' : 'User updated');
      invalidate();
      onClose();
    },
    onError: (err) => setActionError(err instanceof ApiError ? err.message : 'Could not update user.'),
  });

  const resetPw = useMutation({
    mutationFn: ({ id, newPassword }: { id: number; newPassword: string }) =>
      usersService.resetPassword(id, newPassword),
    onSuccess: () => {
      toast.show('Password reset and existing sessions revoked');
      resetPwForm();
      invalidate();
    },
    onError: (err) => setActionError(err instanceof ApiError ? err.message : 'Could not reset password.'),
  });

  if (!user) return null;
  const isSelf = currentAdmin?.id === user.id;
  const isPendingOrRejected = user.status === 'PENDING' || user.status === 'REJECTED';

  return (
    <Modal open={!!user} onClose={onClose} title={user.fullName} description={user.email}>
      <div className="flex flex-col gap-xl">
        <dl className="grid grid-cols-2 gap-md rounded-control border border-border bg-surface-subtle p-md text-body-md">
          <div>
            <dt className="text-label-sm text-ink-muted">Status</dt>
            <dd className="mt-xs">
              <StatusDot
                tone={user.status === 'ACTIVE' ? 'green' : user.status === 'PENDING' ? 'amber' : user.status === 'REJECTED' ? 'brick' : 'grey'}
                label={user.status}
              />
            </dd>
          </div>
          <div>
            <dt className="text-label-sm text-ink-muted">Phone</dt>
            <dd className="mt-xs text-ink">{user.phone ?? '-'}</dd>
          </div>
          <div>
            <dt className="text-label-sm text-ink-muted">Joined</dt>
            <dd className="mt-xs text-ink tabular-nums">{formatDate(user.createdAt.slice(0, 10))}</dd>
          </div>
          <div>
            <dt className="text-label-sm text-ink-muted">Last sign-in</dt>
            <dd className="mt-xs text-ink tabular-nums">{user.lastLoginAt ? formatDate(user.lastLoginAt.slice(0, 10)) : 'Never'}</dd>
          </div>
        </dl>

        {!isPendingOrRejected ? (
          <div className="flex flex-col gap-md border-t border-border pt-lg">
            <h3 className="text-section-title text-ink">Profile, role and access</h3>
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <TextField
                label="Full name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
              <TextField
                label="Phone"
                type="tel"
                value={phone}
                placeholder="Optional"
                onChange={(e) => setPhone(e.target.value)}
              />
              <SelectField
                label="Role"
                value={role}
                disabled={isSelf}
                options={ROLE_OPTIONS}
                onChange={(e) => setRole(e.target.value as Role)}
              />
              <SelectField
                label="Account status"
                value={status}
                disabled={isSelf}
                options={[
                  { value: 'ACTIVE', label: 'Active' },
                  { value: 'DISABLED', label: 'Disabled' },
                ]}
                onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'DISABLED')}
              />
            </div>
            {isSelf ? (
              <p className="text-label-sm text-ink-muted">You cannot disable or demote your own administrator account.</p>
            ) : null}
            {user.lockedUntil && new Date(user.lockedUntil) > new Date() ? (
              <div className="flex flex-wrap items-center justify-between gap-sm rounded-control border border-amber bg-amber-tint px-md py-sm">
                <p className="text-body-sm text-ink">
                  This account is temporarily locked after repeated failed sign-in attempts.
                </p>
                <Button
                  variant="secondary"
                  disabled={update.isPending}
                  onClick={() => {
                    setActionError(null);
                    update.mutate({ id: user.id, unlock: true });
                  }}
                >
                  Unlock account
                </Button>
              </div>
            ) : null}
            <div>
              <Button
                disabled={update.isPending}
                onClick={() => {
                  setActionError(null);
                  update.mutate({
                    id: user.id,
                    fullName: fullName.trim(),
                    phone: phone.trim() || null,
                    ...(isSelf ? {} : { role, status }),
                  });
                }}
              >
                {update.isPending ? 'Saving' : 'Save changes'}
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-body-md text-ink-muted">
            Use the pending customer approval queue to approve or reject this registration.
          </p>
        )}

        <form
          noValidate
          onSubmit={handleSubmit((v) => {
            setActionError(null);
            resetPw.mutate({ id: user.id, newPassword: v.newPassword });
          })}
          className="flex flex-col gap-md border-t border-border pt-lg"
        >
          <h3 className="text-section-title text-ink">Reset password</h3>
          <TextField
            label="New password"
            type="password"
            autoComplete="new-password"
            hint="At least 8 characters. Revokes all active sessions for this user."
            error={errors.newPassword?.message}
            {...register('newPassword')}
          />
          <div>
            <Button type="submit" variant="secondary" disabled={resetPw.isPending}>
              {resetPw.isPending ? 'Resetting' : 'Reset password'}
            </Button>
          </div>
        </form>

        {actionError ? (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {actionError}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
