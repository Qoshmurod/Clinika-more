import { EntityManager } from 'typeorm';

/**
 * Gives contract units back when tickets are cancelled (called inside the cancelling transaction).
 * A plain function, not a provider, so the queues module does not depend on the contracts module.
 */
export const releaseContractUsage = async (manager: EntityManager, ticketIds: string[]): Promise<void> => {
  if (!ticketIds.length) return;
  const rows: { contract_item_id: string; units: string }[] = await manager.query(
    `SELECT contract_item_id, COUNT(*) AS units
     FROM queue_ticket_services
     WHERE ticket_id = ANY($1::uuid[]) AND contract_item_id IS NOT NULL
     GROUP BY contract_item_id
     ORDER BY contract_item_id`, // same item lock order as use/sync
    [ticketIds],
  );
  if (!rows.length) return;
  for (const row of rows) {
    await manager.query(`UPDATE patient_contract_items SET used_quantity = used_quantity - $2 WHERE id = $1`, [
      row.contract_item_id,
      Number(row.units),
    ]);
  }
  await manager.query(
    `UPDATE patient_contracts SET status = 'ACTIVE', completed_at = NULL, updated_at = now()
     WHERE status = 'COMPLETED' AND id IN (SELECT contract_id FROM patient_contract_items WHERE id = ANY($1::uuid[]))`,
    [rows.map((r) => r.contract_item_id)],
  );
};
