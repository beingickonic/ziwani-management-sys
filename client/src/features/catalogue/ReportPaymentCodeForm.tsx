import { useMutation } from '@tanstack/react-query';
import {
  kshInputToMinor,
  normalizeKenyanMobilePhone,
  type OrderDetail,
} from '@ziwani/shared';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { TextField, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { ordersService } from '../../services/orders';

function makeKey(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ReportPaymentCodeForm({
  order,
  onOrderUpdated,
}: {
  order: OrderDetail;
  onOrderUpdated: (updated: OrderDetail) => void;
}) {
  const toast = useToast();
  const [code, setCode] = useState('');
  const [amountKsh, setAmountKsh] = useState(() => String(order.totalMinor / 100));
  const [payerPhone, setPayerPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);
  const idemKeyRef = useRef<string>(makeKey());

  useEffect(() => {
    setAmountKsh(String(order.totalMinor / 100));
  }, [order.id, order.totalMinor]);

  const reportMutation = useMutation({
    mutationFn: (payload: {
      transactionCode: string;
      amountMinor: number;
      payerPhone?: string;
      idempotencyKey: string;
    }) => ordersService.reportPayment(order.id, payload),
    onSuccess: (res) => {
      setError(null);
      setCode('');
      setPayerPhone('');
      idemKeyRef.current = makeKey();
      onOrderUpdated(res.order);
      const msg = 'Thanks. The farm will check your payment and confirm your order.';
      setSubmittedMsg(msg);
      toast.show(msg);
    },
    onError: (err) => {
      setSubmittedMsg(null);
      setError(err instanceof ApiError ? err.message : 'Could not submit payment report.');
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(cleanCode)) {
      setError('Enter a valid 10-character M-Pesa code (letters and digits only).');
      return;
    }

    let amountMinor = 0;
    try {
      amountMinor = kshInputToMinor(amountKsh);
    } catch {
      setError('Enter a valid amount in KSh.');
      return;
    }
    if (amountMinor <= 0) {
      setError('Enter a valid amount in KSh.');
      return;
    }

    let normalizedPhone: string | undefined;
    if (payerPhone.trim()) {
      const n = normalizeKenyanMobilePhone(payerPhone);
      if (!n) {
        setError('Enter a valid Kenyan mobile number (e.g. 07XX XXX XXX or 01XX XXX XXX).');
        return;
      }
      normalizedPhone = n;
    }

    setError(null);
    reportMutation.mutate({
      transactionCode: cleanCode,
      amountMinor,
      ...(normalizedPhone ? { payerPhone: normalizedPhone } : {}),
      idempotencyKey: idemKeyRef.current,
    });
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-md">
      <TextField
        label="M-Pesa code"
        value={code}
        placeholder="e.g. QWE1234567"
        maxLength={10}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
      />
      <TextField
        label="Amount paid (KSh)"
        type="number"
        min={1}
        step="0.01"
        value={amountKsh}
        onChange={(e) => setAmountKsh(e.target.value)}
      />
      <TextField
        label="Phone you paid from (optional)"
        type="tel"
        value={payerPhone}
        placeholder="07XX XXX XXX"
        onChange={(e) => setPayerPhone(e.target.value)}
      />

      {error ? (
        <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-sm text-brick-text">
          {error}
        </p>
      ) : null}

      {submittedMsg ? (
        <p role="status" className="rounded-control border border-field bg-surface-subtle px-md py-sm text-body-sm font-medium text-pine">
          {submittedMsg}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={reportMutation.isPending}
        className="inline-flex min-h-[44px] items-center justify-center rounded-control bg-pine px-4 py-2 text-label-md font-semibold text-white hover:bg-pine-hover disabled:opacity-50"
      >
        {reportMutation.isPending ? 'Submitting...' : 'Submit payment code'}
      </button>
    </form>
  );
}
