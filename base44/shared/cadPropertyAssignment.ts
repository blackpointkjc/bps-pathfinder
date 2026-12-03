const inactivePropertyStates = new Set(['resolved', 'false_alarm', 'test', 'inactive', 'closed']);

export async function hasActivePropertyAlert(entities: any, callId: string) {
  const pageSize = 50;
  for (let offset = 0; ; offset += pageSize) {
    const alerts = await entities.PropertyAlert.filter({ callId }, '-created_date', pageSize, offset);
    if (!Array.isArray(alerts)) return false;
    if (alerts.some((alert: any) =>
      alert.propertyId && alert.propertyId !== 'public-helpme' &&
      alert.is_test !== true &&
      !inactivePropertyStates.has(String(alert.lifecycle_status || '').trim().toLowerCase())
    )) return true;
    if (alerts.length < pageSize || offset >= 200) return false;
  }
}
