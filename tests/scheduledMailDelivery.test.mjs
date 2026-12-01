import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildSync, transformSync} from 'esbuild';

// ---------------------------------------------------------------------------
// These tests exercise the scheduled-email delivery rules with mocks only.
// No email is sent and no invoice is charged: the Graph transport, token
// endpoint and SDK are replaced by in-memory fakes.
// ---------------------------------------------------------------------------

const loadModule = (path) => {
  const code = transformSync(fs.readFileSync(path, 'utf8'), {loader: 'ts', format: 'esm', target: 'es2022'}).code;
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
};

let moduleSeq = 0;
// Each scenario needs its own module instance: the transport caches its token.
const loadBundle = (path) => {
  const bundled = buildSync({entryPoints: [path], bundle: true, write: false, format: 'esm', platform: 'neutral', target: 'es2022'});
  const url = 'data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64');
  return import(url + '#' + (++moduleSeq));
};

const policy = await loadModule('base44/shared/mailDeliveryPolicy.ts');

// ---------------------------------------------------------------------------
// Late-fee assessment: exactly one 10% fee per invoice, never a second one.
// ---------------------------------------------------------------------------
const TODAY = '2026-12-01';
// Verbatim production values for invoice 26042 (Armstrong), fee already posted.
const posted = {
  id: 'inv-26042', invoice_number: '26042', status: 'overdue', due_date: '2026-11-22',
  base_amount: 5956.06, late_fee_amount: 595.61, total_amount: 6551.67, amount_paid: 0,
  delivery_status: 'accepted', billing_review_required: false, late_notice_status: 'failed',
};
const postedPlan = policy.lateFeePlan(posted, TODAY);
assert.equal(postedPlan.apply, true);
assert.equal(postedPlan.plan.assessNewFee, false, 'an invoice that already carries a fee must never be charged again');
assert.equal(postedPlan.plan.fee, 595.61);
assert.equal(postedPlan.plan.total, 6551.67, 'the retry must leave the posted total untouched');
assert.equal(policy.money(postedPlan.plan.base * policy.LATE_FEE_RATE), 595.61);

// A first assessment charges exactly 10% of the service charges.
const fresh = {id: 'inv-new', status: 'sent', due_date: '2026-11-20', total_amount: 1000, base_amount: 1000, amount_paid: 0, delivery_status: 'accepted'};
const freshPlan = policy.lateFeePlan(fresh, TODAY);
assert.equal(freshPlan.apply, true);
assert.equal(freshPlan.plan.fee, 100);
assert.equal(freshPlan.plan.total, 1100);
assert.equal(freshPlan.plan.assessNewFee, true);

// Replaying the run with the invoice now carrying the fee changes nothing.
const replayed = policy.lateFeePlan({...fresh, status: 'overdue', late_fee_amount: 100, total_amount: 1100, late_fee_applied_at: '2026-12-01T13:00:00.000Z'}, TODAY);
assert.equal(replayed.plan.fee, 100);
assert.equal(replayed.plan.total, 1100);
assert.equal(replayed.plan.assessNewFee, false, 'a replayed run must not add a second 10% fee');

const assessable = {
  id: 'inv-guard', invoice_number: 'guard', status: 'overdue', due_date: '2026-11-20',
  base_amount: 1000, late_fee_amount: 100, total_amount: 1100, amount_paid: 0,
  delivery_status: 'accepted', billing_review_required: false,
};
for (const [label, patch, reason] of [
  ['draft invoice', {status: 'draft'}, 'not_billable'],
  ['due today', {due_date: TODAY}, 'not_past_due'],
  ['billing review', {billing_review_required: true}, 'under_review'],
  ['never delivered', {delivery_status: 'pending'}, 'not_provider_accepted'],
  ['fully paid', {amount_paid: 1100}, 'already_paid'],
  ['no balance', {base_amount: 0, total_amount: 0, late_fee_amount: 0}, 'no_billable_balance'],
]) {
  const decision = policy.lateFeePlan({...assessable, ...patch}, TODAY);
  assert.equal(decision.apply, false, label + ' must not be assessed');
  assert.equal(decision.reason, reason, label);
}

// One notice per invoice, retried only while it is not accepted.
assert.equal(policy.noticeDue({late_notice_status: 'accepted'}), false, 'an accepted notice is never re-sent');
assert.equal(policy.noticeDue({late_notice_status: 'failed'}), true, 'a failed notice is retried');
assert.equal(policy.noticeDue({late_notice_status: null}), true);
assert.equal(policy.noticeDue({}), true);

// ---------------------------------------------------------------------------
// Daily summary: only an accepted delivery suppresses the resend.
// ---------------------------------------------------------------------------
const accepted = 'a'.repeat(64), rejected = 'b'.repeat(64), pending = 'c'.repeat(64);
const keys = policy.acceptedRecipientKeys([
  {action: 'create', description: 'Graph accepted daily summary', after_value: accepted},
  {action: 'update', description: 'Graph rejected daily summary: no Mail.Send', after_value: JSON.stringify({recipient: rejected})},
  {action: 'create', description: 'Graph rejected daily summary: throttled', after_value: rejected},
  {action: 'status_change', description: 'Graph accepted daily summary', after_value: pending},
]);
assert.equal(keys.has(accepted), true, 'an accepted recipient is not emailed twice');
assert.equal(keys.has(rejected), false, 'a recorded failure must never be treated as delivered');
assert.equal(keys.has(pending), false, 'a non-create row is not a delivery');
assert.equal(keys.size, 1);

// ---------------------------------------------------------------------------
// Failure classification: retry only definitive refusals, stop on fatal codes.
// ---------------------------------------------------------------------------
assert.equal(policy.classifyGraphFailure(503, {}).retryable, true);
assert.equal(policy.classifyGraphFailure(429, {}).retryable, true);
assert.equal(policy.classifyGraphFailure(400, {error: {code: 'ErrorInvalidRecipients', message: 'bad mailbox'}}).retryable, false);
assert.equal(policy.classifyGraphFailure(400, {error: {code: 'ErrorInvalidRecipients'}}).code, 'ErrorInvalidRecipients');
assert.equal(policy.classifyGraphFailure(200, {error: 'invalid_grant', error_description: 'AADSTS700084: expired'}).code, 'invalid_grant');
assert.equal(policy.classifyGraphFailure(401, {}).code, 'http_401');
assert.equal(policy.isFatalTransportCode('mail_send_not_granted'), true);
assert.equal(policy.isFatalTransportCode('credentials_missing'), true);
assert.equal(policy.isFatalTransportCode('graph_unreachable'), false, 'an ambiguous timeout is not a fatal permission error');
assert.equal(policy.hasMailSend(['Sites.Read.All']), false);
assert.equal(policy.hasMailSend(['Sites.Read.All', 'Mail.Send']), true);

// ---------------------------------------------------------------------------
// Graph transport against a mocked token endpoint and sendMail.
// ---------------------------------------------------------------------------
function mockGraph({roles, sendStatuses}) {
  const calls = {token: 0, send: 0};
  globalThis.Deno = {env: {get: (name) => ({IA_GRAPH_CLIENT_ID: 'test-client', IA_GRAPH_CLIENT_SECRET: 'test-secret'}[name] || '')}};
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('/token')) {
      calls.token += 1;
      const token = 'h.' + Buffer.from(JSON.stringify({roles})).toString('base64url') + '.s';
      return Response.json({access_token: token, expires_in: 3600});
    }
    calls.send += 1;
    const status = sendStatuses[Math.min(calls.send - 1, sendStatuses.length - 1)];
    if (status === 202) return new Response(null, {status: 202});
    return Response.json({error: {code: 'GraphRefused', message: 'refused'}}, {status});
  };
  return calls;
}

// 1. Authenticated but without Mail.Send: refuse before any message is attempted.
let graph = await loadBundle('base44/shared/companyGraph.ts');
let calls = mockGraph({roles: ['Sites.Read.All', 'Sites.Manage.All'], sendStatuses: [202]});
let failure = await graph.sendCompanyEmail({to: 'client@example.invalid', subject: 'S', body: 'B'}).then(() => null, (error) => error);
assert.ok(failure, 'sending must fail when the application has no Mail.Send');
assert.equal(failure.code, 'mail_send_not_granted');
assert.equal(calls.send, 0, 'no message may be attempted without Mail.Send');
assert.match(failure.message, /Mail\.Send/);

// 2. With Mail.Send the message is accepted once.
graph = await loadBundle('base44/shared/companyGraph.ts');
calls = mockGraph({roles: ['Mail.Send'], sendStatuses: [202]});
let sent = await graph.sendCompanyEmail({to: 'client@example.invalid', subject: 'S', body: 'B'});
assert.equal(sent.accepted, true);
assert.equal(calls.send, 1);

// 3. A definitive 503 is retried and then accepted.
graph = await loadBundle('base44/shared/companyGraph.ts');
calls = mockGraph({roles: ['Mail.Send'], sendStatuses: [503, 202]});
sent = await graph.sendCompanyEmail({to: 'client@example.invalid', subject: 'S', body: 'B'});
assert.equal(sent.accepted, true);
assert.equal(calls.send, 2, 'a transient refusal is retried');

// 4. A permanent refusal is not retried, and the reason is surfaced.
graph = await loadBundle('base44/shared/companyGraph.ts');
calls = mockGraph({roles: ['Mail.Send'], sendStatuses: [400]});
failure = await graph.sendCompanyEmail({to: 'client@example.invalid', subject: 'S', body: 'B'}).then(() => null, (error) => error);
assert.equal(failure.code, 'GraphRefused');
assert.equal(calls.send, 1, 'a permanent refusal must not be retried');

// 5. An ambiguous timeout is never retried, so a message cannot be duplicated.
graph = await loadBundle('base44/shared/companyGraph.ts');
calls = {token: 0, send: 0};
globalThis.Deno = {env: {get: (name) => ({IA_GRAPH_CLIENT_ID: 'c', IA_GRAPH_CLIENT_SECRET: 's'}[name] || '')}};
globalThis.fetch = async (url) => {
  if (String(url).includes('/token')) return Response.json({access_token: 'h.' + Buffer.from(JSON.stringify({roles: ['Mail.Send']})).toString('base64url') + '.s', expires_in: 3600});
  calls.send += 1;
  throw new Error('The operation was aborted due to timeout');
};
failure = await graph.sendCompanyEmail({to: 'client@example.invalid', subject: 'S', body: 'B'}).then(() => null, (error) => error);
assert.equal(failure.code, 'graph_unreachable');
assert.equal(calls.send, 1, 'a timed-out send is ambiguous and must not be repeated');

// ---------------------------------------------------------------------------
// The scheduled jobs must not depend on an interactive sign-in.
// ---------------------------------------------------------------------------
const lateFees = fs.readFileSync('base44/functions/applyInvoiceLateFees/entry.ts', 'utf8');
assert.ok(!/refresh_token/.test(lateFees), 'the late-fee job must not use a refresh token');
assert.ok(!/creditFreeEmail|graphDelivery/.test(lateFees), 'the interactive Outlook transport is no longer used');
assert.ok(!fs.existsSync('base44/functions/applyInvoiceLateFees/graphDelivery.ts'), 'the refresh-token transport is removed');
assert.ok(!fs.existsSync('base44/functions/applyInvoiceLateFees/creditFreeEmail.ts'));
assert.ok(/shared\/companyGraph\.ts/.test(lateFees), 'notices use the application-only company transport');

const summary = fs.readFileSync('base44/functions/sendDailyCompanySummary/entry.ts', 'utf8');
assert.ok(/acceptedRecipientKeys/.test(summary), 'the summary counts only accepted deliveries as sent');
assert.ok(/email_error_code/.test(summary), 'the delivery audit records the machine-readable failure');
assert.ok(!/console\.warn\('Daily summary delivery failed'/.test(summary), 'a failed recipient is persisted, not only logged');

// A single 8 AM Eastern schedule: no function-level hourly automation may compete.
for (const file of ['base44/functions/applyInvoiceLateFees/function.jsonc', 'base44/functions/sendDailyCompanySummary/function.jsonc']) {
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(!Array.isArray(config.automations) || config.automations.length === 0, file + ' must not register a second (hourly) schedule');
}

for (const file of ['base44/workflows/Send daily company summary.jsonc', 'base44/workflows/Mark unpaid invoices overdue and apply 10 percent fee.jsonc']) {
  const workflow = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(workflow.trigger.config.cron_expression, '0 8 * * *', file + ' stays on the 8 AM Eastern schedule');
  assert.equal(workflow.trigger.config.timezone, 'America/New_York');
  assert.equal(workflow.definition.do[0].run_job.with.args.scheduled, true);
}

console.log('PASS: scheduled mail delivery — one fee, one notice, one email per recipient, real failures persisted.');