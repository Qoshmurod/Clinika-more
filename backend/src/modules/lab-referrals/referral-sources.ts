import { EntityManager } from 'typeorm';
import type { ExternalSource } from './domain/referral';

const COLUMNS = `f.id AS "referralId", f.number AS "referralNumber", ft.test_id AS "testId", t.name AS "testName", f.destination, f.due_on::text AS "dueOn",
  f.received_at AS "receivedAt", f.document_number AS "documentNumber", f.document_date::text AS "documentDate"`;

/** What came after the approval does not belong to the approved document. */
const inTime = (alias: string) => `f.cancelled_at IS NULL AND (${alias}.status <> 'APPROVED' OR f.received_at <= ${alias}.approved_at)`;

const group = (rows: (ExternalSource & { ownerId: string })[]): Map<string, ExternalSource[]> => {
  const map = new Map<string, ExternalSource[]>();
  for (const { ownerId, ...source } of rows) map.set(ownerId, [...(map.get(ownerId) ?? []), source]);
  return map;
};

/** Tests of a patient result that went to another laboratory, through the samples of the same visit. */
export const externalOfReports = async (manager: EntityManager, reportIds: string[]): Promise<Map<string, ExternalSource[]>> =>
  reportIds.length
    ? group(
        await manager.query(
          `SELECT r.id AS "ownerId", ${COLUMNS}
             FROM lab_reports r
             JOIN lab_samples s ON s.queue_ticket_id = r.queue_ticket_id AND s.patient_id = r.patient_id
             JOIN lab_referrals f ON f.sample_id = s.id
             JOIN lab_referral_tests ft ON ft.referral_id = f.id
             JOIN lab_tests t ON t.id = ft.test_id
            WHERE r.id = ANY($1::uuid[]) AND ${inTime('r')}
              AND EXISTS (SELECT 1 FROM lab_report_values v WHERE v.report_id = r.id AND v.test_id = ft.test_id)
            ORDER BY f.number, t.name`,
          [reportIds],
        ),
      )
    : new Map();

/** The same for the test protocol of a site sample. */
export const externalOfProtocol = async (manager: EntityManager, protocolId: string): Promise<ExternalSource[]> =>
  group(
    await manager.query(
      `SELECT p.id AS "ownerId", ${COLUMNS}
         FROM test_protocols p
         JOIN lab_referrals f ON f.sample_id = p.sample_id
         JOIN lab_referral_tests ft ON ft.referral_id = f.id
         JOIN lab_tests t ON t.id = ft.test_id
        WHERE p.id = $1 AND ${inTime('p')}
          AND EXISTS (SELECT 1 FROM test_protocol_values v WHERE v.protocol_id = p.id AND v.test_id = ft.test_id)
        ORDER BY f.number, t.name`,
      [protocolId],
    ),
  ).get(protocolId) ?? [];
