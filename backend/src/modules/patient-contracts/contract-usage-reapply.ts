import { EntityManager } from 'typeorm';

/** Thrown when a restore would exceed a contract item's quantity. */
export class ContractCapacityError extends Error {
  constructor() {
    super('Contract item has no remaining quantity for this restore');
  }
}

/**
 * Takes contract units back when a cancelled ticket is restored (inverse of releaseContractUsage).
 * A plain function, not a provider, so the queues module does not depend on the contracts module.
 */
export const reapplyContractUsage = async (manager: EntityManager, ticketIds: string[]): Promise<void> => {
  if (!ticketIds.length) return;
  const rows: { contract_item_id: string; units: string }[] = await manager.query(
    `SELECT contract_item_id, COUNT(*) AS units
     FROM queue_ticket_services
     WHERE ticket_id = ANY($1::uuid[]) AND contract_item_id IS NOT NULL
     GROUP BY contract_item_id
     ORDER BY contract_item_id`, // same item lock order as use/sync
    [ticketIds],
  );
  for (const row of rows) {
    const units = Number(row.units);
    const cap: { ok: boolean }[] = await manager.query(
      `SELECT (used_quantity + $2 <= quantity) AS ok FROM patient_contract_items WHERE id = $1 FOR UPDATE`,
      [row.contract_item_id, units],
    );
    if (!cap.length || !cap[0].ok) throw new ContractCapacityError();
    await manager.query(`UPDATE patient_contract_items SET used_quantity = used_quantity + $2 WHERE id = $1`, [
      row.contract_item_id,
      units,
    ]);
  }
};
