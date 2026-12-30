import { base44 } from '@/api/base44Client';

function serverMessage(error) {
  return error?.response?.data?.error || error?.data?.error || error?.message || 'Unable to save the training record.';
}

// A rotated or briefly unavailable secure session must never lose a save
// silently. Retry once after re-checking the session, then surface the reason.
async function invokeManage(body) {
  const send = () => base44.functions.invoke('manageTrainingRecords', body);
  try {
    return await send();
  } catch (error) {
    const status = Number(error?.response?.status || error?.status);
    const message = String(serverMessage(error));
    const retryable = status === 401 || status >= 500 || /network error|failed to fetch|timeout/i.test(message);
    if (!retryable) throw new Error(message);
    await base44.functions.invoke('portalSession', { action: 'check' }).catch(() => null);
    try {
      return await send();
    } catch (retryError) {
      throw new Error(serverMessage(retryError));
    }
  }
}

function payloadOf(result) {
  const payload = result?.data || result || {};
  if (payload.error) throw new Error(payload.error);
  return payload;
}

export async function trainingCreate(entity, data) {
  return payloadOf(await invokeManage({ entity, action: 'create', data })).record;
}

export async function trainingUpdate(entity, id, data) {
  return payloadOf(await invokeManage({ entity, action: 'update', id, data })).record;
}

export async function trainingDelete(entity, id) {
  return payloadOf(await invokeManage({ entity, action: 'delete', id }));
}

export async function trainingBulkCreate(entity, data) {
  return payloadOf(await invokeManage({ entity, action: 'bulkCreate', data })).records || [];
}