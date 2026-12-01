/**
 * Side-effect-free delivery rules shared by the scheduled company emails.
 *
 * Deliberately free of Deno, network and SDK imports so the exact rules that
 * decide "send / skip / retry" can be regression-tested without sending a real
 * email, writing a record or assessing a fee.
 */

export const MAIL_SEND_PERMISSION = 'Mail.Send';
export const LATE_FEE_RATE = 0.1;

/** Retry only statuses where Graph definitively did not accept the message. */
export function isRetryableGraphStatus(status: number) {
  return [429, 500, 502, 503, 504].includes(Number(status) || 0);
}

/** Errors that fail for every recipient, so a batch must stop instead of repeating them. */
export function isFatalTransportCode(code: unknown) {
  return [
    'mail_send_not_granted',
    'credentials_missing',
    'invalid_client',
    'unauthorized_client',
    'token_rejected',
    'invalid_recipient',
  ].includes(String(code || ''));
}

export function money(value: unknown) {
  return Math.round(Number(value || 0) * 100) / 100;
}

export function hasMailSend(roles: unknown) {
  return (Array.isArray(roles) ? roles : []).map(String).includes(MAIL_SEND_PERMISSION);
}

export type GraphFailure = { code: string; status: number; retryable: boolean; message: string };

export function classifyGraphFailure(status: number, payload: any): GraphFailure {
  const raw = payload?.error;
  const code = String(
    (raw && typeof raw === 'object' ? raw.code : raw)
      || payload?.error_code
      || (status ? `http_${status}` : 'network_error'),
  );
  const message = String(
    payload?.error_description
      || (raw && typeof raw === 'object' ? raw.message : '')
      || '',
  );
  return {
    code,
    status: Number(status) || 0,
    retryable: isRetryableGraphStatus(Number(status) || 0),
    message: message.slice(0, 300),
  };
}

/**
 * Only an explicitly accepted delivery row counts as sent. A recorded failure
 * must never suppress the retry, and must never be reported as delivered.
 */
export function acceptedRecipientKeys(rows: any[]) {
  const keys = new Set<string>();
  for (const row of rows || []) {
    if (String(row?.action || '') !== 'create') continue;
    if (!/^graph accepted/i.test(String(row?.description || ''))) continue;
    const key = String(row?.after_value || '').trim();
    if (key) keys.add(key);
  }
  return keys;
}

const BILLABLE_STATES = ['sent', 'pending', 'partial', 'overdue'];

export type LateFeePlan = {
  base: number;
  fee: number;
  total: number;
  assessNewFee: boolean;
  reusedFee: boolean;
};

/**
 * One 10% assessment per invoice. An invoice that already carries a late fee
 * keeps that exact fee, so a retry can never charge a second one.
 */
export function lateFeePlan(invoice: any, today: string): { apply: boolean; reason: string; plan?: LateFeePlan } {
  const state = String(invoice?.status || '').toLowerCase();
  if (!BILLABLE_STATES.includes(state)) return { apply: false, reason: 'not_billable' };
  if (!invoice?.due_date || String(invoice.due_date) >= String(today)) return { apply: false, reason: 'not_past_due' };
  if (invoice?.billing_review_required === true) return { apply: false, reason: 'under_review' };
  if (String(invoice?.delivery_status || '').toLowerCase() !== 'accepted') return { apply: false, reason: 'not_provider_accepted' };

  const existingFee = money(invoice?.late_fee_amount);
  const base = money(invoice?.base_amount || money(invoice?.total_amount) - existingFee);
  if (base <= 0) return { apply: false, reason: 'no_billable_balance' };
  if (money(invoice?.amount_paid) >= money(base + existingFee)) return { apply: false, reason: 'already_paid' };

  const fee = existingFee > 0 ? existingFee : money(base * LATE_FEE_RATE);
  return {
    apply: true,
    reason: existingFee > 0 ? 'reuse_fee' : 'assess_fee',
    plan: { base, fee, total: money(base + fee), assessNewFee: existingFee <= 0, reusedFee: existingFee > 0 },
  };
}

/** One notice per invoice: an accepted notice is never re-sent. */
export function noticeDue(invoice: any) {
  return String(invoice?.late_notice_status || '').toLowerCase() !== 'accepted';
}