/**
 * Registered patient tests per day, shared by the analyzer reconciliation and the reagent norms: a ticket service of a ticket
 * that was not cancelled, counted by its queue day, times the payment line quantity. "Paid" follows the result
 * payment rule (paid, or billed to an organization / patient contract).
 */
export const PAID_TICKET_SQL = `(t.contract_usage_id IS NOT NULL OR p.status = 'PAID'
  OR (p.status IN ('PARTIALLY_PAID', 'UNPAID') AND (p.contract_id IS NOT NULL OR p.patient_contract_id IS NOT NULL)))`;

export const REGISTERED_FROM_SQL = `
  FROM queue_ticket_services qts
  JOIN queue_tickets t ON t.id = qts.ticket_id AND t.status <> 'CANCELLED'
  LEFT JOIN payment_items pi ON pi.id = qts.payment_item_id
  LEFT JOIN payments p ON p.id = t.payment_id AND p.deleted_at IS NULL`;

/** Analyses of site samples (water, food, air…): the lab services of a test protocol, counted on their start day. */
export const SITE_TESTS_FROM_SQL = `
  FROM test_protocol_services ps
  JOIN test_protocols tp ON tp.id = ps.protocol_id
  JOIN lab_samples ls ON ls.id = tp.sample_id`;

export const SITE_STAGE_REACHED_SQL = `coalesce(ps.stage, ${32767})`;

/** quantity of one ticket service line */
export const LINE_QTY_SQL = `COALESCE(pi.quantity, 1)`;

/**
 * The last analysis stage a ticket service line reached: the stage the lab marked the result at, else all stages.
 * A norm line of stage s counts the line only when s ≤ this.
 */
export const STAGE_REACHED_SQL = `COALESCE((SELECT st.stage FROM lab_stage_stops st WHERE st.ticket_service_id = qts.id), ${32767})`;
