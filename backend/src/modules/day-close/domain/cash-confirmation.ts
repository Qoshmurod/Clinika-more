/**
 * Cash rule of the Reports page and its exports (owner decision 2026-11-11):
 *  - until its day is closed, a CASH movement is reported as CASH, like everywhere else;
 *  - once the responsible employee closes its day and confirms that payment's cash line, it is reported as CARD.
 * The dashboard, the payments list and the receipt always show the method the patient really paid with.
 * Reopening the day (super admin) deletes the closure, so its cash is reported as CASH again — nothing is stored.
 *
 * A leaf module (plain SQL strings) so reports can use it without importing the day-close service.
 */

/**
 * SQL predicate: the CASH movement `tx` was seen and confirmed by the closure of its clinic-local day.
 * @param tx       alias of a `payment_transactions` row
 * @param tzParam  positional parameter holding the clinic time zone, e.g. `$3`
 */
export const cashConfirmedSql = (tx: string, tzParam: string): string =>
  `EXISTS (SELECT 1 FROM day_closures dc
            JOIN day_closure_items dci ON dci.closure_id = dc.id
           WHERE dc.date = (${tx}.created_at AT TIME ZONE ${tzParam})::date
             AND ${tx}.id = ANY(dc.snapshot_tx_ids)
             AND dci.payment_id = ${tx}.payment_id AND dci.method = 'CASH')`;

/** SQL expression (text): the method a movement is reported under on the Reports page — confirmed cash → CARD. */
export const reportMethodSql = (tx: string, tzParam: string): string =>
  `CASE WHEN ${tx}.method = 'CASH' AND ${cashConfirmedSql(tx, tzParam)} THEN 'CARD' ELSE ${tx}.method::text END`;
