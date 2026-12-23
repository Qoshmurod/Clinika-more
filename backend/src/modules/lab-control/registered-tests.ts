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

/** All stages of an analysis; 0 = nothing was used here. */
const ALL_STAGES = 32767;

/**
 * Another laboratory does the whole service: every active indicator of it was sent out with a sample of the same visit
 * (or the protocol's sample), the sending was not cancelled and was not marked as also done here.
 */
const sentOutSql = (service: string, sample: string): string => `
  CASE WHEN EXISTS (SELECT 1 FROM lab_samples xs JOIN lab_referrals xf ON xf.sample_id = xs.id WHERE ${sample} AND xf.cancelled_at IS NULL AND NOT xf.done_here)
       THEN EXISTS (SELECT 1 FROM service_lab_tests xt JOIN lab_tests xl ON xl.id = xt.test_id AND xl.is_active WHERE xt.service_id = ${service})
        AND NOT EXISTS (
          SELECT 1 FROM service_lab_tests xt JOIN lab_tests xl ON xl.id = xt.test_id AND xl.is_active
           WHERE xt.service_id = ${service}
             AND NOT EXISTS (SELECT 1 FROM lab_samples xs JOIN lab_referrals xf ON xf.sample_id = xs.id JOIN lab_referral_tests xr ON xr.referral_id = xf.id
                              WHERE ${sample} AND xr.test_id = xt.test_id AND xf.cancelled_at IS NULL AND NOT xf.done_here))
       ELSE false END`;

/** A stage chosen in the protocol was done here, also when the rest went to another laboratory. */
export const SITE_STAGE_REACHED_SQL = `coalesce(ps.stage, CASE WHEN ${sentOutSql('ps.service_id', 'xs.id = tp.sample_id')} THEN 0 ELSE ${ALL_STAGES} END)`;

/** quantity of one ticket service line */
export const LINE_QTY_SQL = `COALESCE(pi.quantity, 1)`;

/**
 * The last analysis stage a ticket service line reached: the stage the lab marked the result at, else none when another
 * laboratory does the test, else all stages.
 * A norm line of stage s counts the line only when s ≤ this.
 */
export const STAGE_REACHED_SQL = `COALESCE((SELECT st.stage FROM lab_stage_stops st WHERE st.ticket_service_id = qts.id),
  CASE WHEN ${sentOutSql('qts.service_id', 'xs.queue_ticket_id = t.id')} THEN 0 ELSE ${ALL_STAGES} END)`;
