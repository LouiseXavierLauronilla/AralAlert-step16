// Writes one row to audit_logs. The admin page that lists and filters the rows
// builds on this table; callers only need record().

const MAX_IP_LENGTH = 64;

export function createAuditService(pool) {
  return {
    async record({
      userId = null,
      action,
      entity = null,
      entityId = null,
      details = null,
      ip = null,
    }) {
      if (!action) throw new Error('An audit entry needs an action.');
      await pool.query(
        `INSERT INTO audit_logs (user_id, action, entity, entity_id, details, ip_address)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          userId,
          action,
          entity,
          entityId === null ? null : String(entityId),
          details === null ? null : JSON.stringify(details),
          ip ? String(ip).slice(0, MAX_IP_LENGTH) : null,
        ],
      );
    },
  };
}
