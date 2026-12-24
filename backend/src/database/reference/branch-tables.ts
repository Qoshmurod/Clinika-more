/**
 * Which tables belong to one branch. The single source of truth for the migrations and for the schema test
 * (test/smoke/branches.smoke.mjs): a new table must be added either to a branch list or to NETWORK_TABLES, otherwise the
 * test fails. A list that a migration has used is closed: later tables go to a new list with a migration of its own.
 */
export interface BranchTable {
  table: string;
  /**
   * `[column, parent table]` — the row must be in the same branch as each of these parents. When the row has no branch
   * yet it takes the branch of the first parent that has one. Checked by the `branch_guard` trigger.
   */
  parents: [string, string][];
}

/** Protected by the migration Branches1793004300000. */
export const FIRST_BRANCH_TABLES: BranchTable[] = [
  // people
  { table: 'doctors', parents: [['user_id', 'users']] },
  { table: 'doctor_services', parents: [['doctor_id', 'doctors']] },
  { table: 'patients', parents: [] },
  // contracts
  { table: 'contracts', parents: [] },
  { table: 'contract_clients', parents: [['contract_id', 'contracts'], ['patient_id', 'patients']] },
  { table: 'contract_requisites', parents: [['contract_id', 'contracts']] },
  { table: 'contract_settlements', parents: [['contract_id', 'contracts']] },
  { table: 'guarantee_letters', parents: [['contract_id', 'contracts']] },
  { table: 'patient_contracts', parents: [['patient_id', 'patients'], ['payer_contract_id', 'contracts']] },
  { table: 'patient_contract_items', parents: [['contract_id', 'patient_contracts'], ['doctor_id', 'doctors']] },
  { table: 'patient_contract_usages', parents: [['contract_id', 'patient_contracts']] },
  // money
  { table: 'payments', parents: [['patient_id', 'patients'], ['contract_id', 'contracts'], ['patient_contract_id', 'patient_contracts']] },
  { table: 'payment_items', parents: [['payment_id', 'payments'], ['doctor_id', 'doctors']] },
  { table: 'payment_transactions', parents: [['payment_id', 'payments']] },
  { table: 'day_closures', parents: [] },
  { table: 'day_closure_items', parents: [['closure_id', 'day_closures'], ['payment_id', 'payments']] },
  // reception and queue
  { table: 'kiosk_requests', parents: [['payment_id', 'payments']] },
  { table: 'kiosk_request_items', parents: [['kiosk_request_id', 'kiosk_requests']] },
  { table: 'queue_counters', parents: [] },
  {
    table: 'queue_tickets',
    parents: [['patient_id', 'patients'], ['doctor_id', 'doctors'], ['payment_id', 'payments'], ['contract_usage_id', 'patient_contract_usages']],
  },
  { table: 'queue_ticket_services', parents: [['ticket_id', 'queue_tickets'], ['payment_item_id', 'payment_items']] },
  { table: 'visits', parents: [['queue_ticket_id', 'queue_tickets'], ['patient_id', 'patients'], ['doctor_id', 'doctors']] },
  // laboratory
  { table: 'lab_results', parents: [['patient_id', 'patients'], ['queue_ticket_id', 'queue_tickets']] },
  { table: 'lab_result_deliveries', parents: [['lab_result_id', 'lab_results']] },
  { table: 'patient_feedback', parents: [['lab_result_id', 'lab_results'], ['patient_id', 'patients']] },
  { table: 'lab_reports', parents: [['patient_id', 'patients'], ['queue_ticket_id', 'queue_tickets']] },
  { table: 'lab_report_values', parents: [['report_id', 'lab_reports']] },
  { table: 'sampling_acts', parents: [['contract_id', 'contracts']] },
  {
    table: 'lab_samples',
    parents: [['patient_id', 'patients'], ['queue_ticket_id', 'queue_tickets'], ['sampling_act_id', 'sampling_acts'], ['lab_result_id', 'lab_results']],
  },
  { table: 'lab_sample_objects', parents: [['sample_id', 'lab_samples']] },
  { table: 'lab_stage_stops', parents: [['ticket_service_id', 'queue_ticket_services']] },
  { table: 'test_protocols', parents: [['sample_id', 'lab_samples']] },
  { table: 'test_protocol_values', parents: [['protocol_id', 'test_protocols']] },
  { table: 'test_protocol_services', parents: [['protocol_id', 'test_protocols']] },
  // equipment and stock
  { table: 'equipment', parents: [] },
  { table: 'equipment_events', parents: [['equipment_id', 'equipment']] },
  { table: 'service_analyzers', parents: [['equipment_id', 'equipment']] },
  { table: 'analyzer_counts', parents: [['equipment_id', 'equipment']] },
  { table: 'qc_materials', parents: [['equipment_id', 'equipment']] },
  { table: 'qc_results', parents: [['material_id', 'qc_materials']] },
  { table: 'reagents', parents: [] },
  { table: 'reagent_movements', parents: [['reagent_id', 'reagents']] },
  { table: 'reagent_lots', parents: [['reagent_id', 'reagents']] },
  { table: 'reagent_norms', parents: [['reagent_id', 'reagents']] },
  { table: 'reagent_norm_stages', parents: [] },
  { table: 'reagent_norm_runs', parents: [['reagent_id', 'reagents']] },
  { table: 'reagent_inventories', parents: [] },
  { table: 'reagent_inventory_lines', parents: [['inventory_id', 'reagent_inventories'], ['reagent_id', 'reagents']] },
  { table: 'reagent_writeoffs', parents: [['reagent_id', 'reagents']] },
  { table: 'reagent_control_runs', parents: [] },
];

/** Protected by the migration BranchModules1793007100000. */
export const MODULE_BRANCH_TABLES: BranchTable[] = [
  // appointments and messages
  { table: 'doctor_booking_settings', parents: [['doctor_id', 'doctors']] },
  { table: 'doctor_schedule_exceptions', parents: [['doctor_id', 'doctors']] },
  { table: 'appointments', parents: [['doctor_id', 'doctors'], ['patient_id', 'patients'], ['payment_id', 'payments']] },
  { table: 'appointment_reminders', parents: [['appointment_id', 'appointments']] },
  { table: 'sms_messages', parents: [['patient_id', 'patients'], ['lab_result_id', 'lab_results'], ['appointment_id', 'appointments']] },
  // medical record
  { table: 'medical_notes', parents: [['visit_id', 'visits'], ['doctor_id', 'doctors']] },
  { table: 'medical_note_addenda', parents: [['note_id', 'medical_notes']] },
  // online payments
  { table: 'online_payment_orders', parents: [['payment_id', 'payments']] },
  { table: 'online_payments', parents: [['payment_id', 'payments']] },
  { table: 'online_fiscal_receipts', parents: [['online_payment_id', 'online_payments']] },
  // laboratory
  { table: 'lab_report_isolates', parents: [['report_id', 'lab_reports']] },
  { table: 'lab_isolate_sensitivities', parents: [['isolate_id', 'lab_report_isolates']] },
  { table: 'lab_report_preliminaries', parents: [['report_id', 'lab_reports']] },
  {
    table: 'lab_findings',
    parents: [['lab_report_id', 'lab_reports'], ['test_protocol_id', 'test_protocols'], ['patient_id', 'patients'], ['sample_id', 'lab_samples']],
  },
  { table: 'lab_finding_notifications', parents: [['finding_id', 'lab_findings']] },
  { table: 'lab_critical_alerts', parents: [['lab_report_id', 'lab_reports'], ['patient_id', 'patients']] },
  { table: 'lab_critical_events', parents: [['alert_id', 'lab_critical_alerts']] },
  // an assay belongs to a kit, and kits are in the stock of a branch
  { table: 'lab_assays', parents: [['reagent_id', 'reagents']] },
  { table: 'lab_runs', parents: [['assay_id', 'lab_assays'], ['equipment_id', 'equipment']] },
  { table: 'lab_run_wells', parents: [['run_id', 'lab_runs'], ['sample_id', 'lab_samples'], ['report_id', 'lab_reports']] },
  { table: 'lab_referrals', parents: [['sample_id', 'lab_samples']] },
  { table: 'lab_referral_tests', parents: [['referral_id', 'lab_referrals']] },
  { table: 'lab_disposals', parents: [['equipment_id', 'equipment']] },
  { table: 'lab_disposal_items', parents: [['disposal_id', 'lab_disposals'], ['sample_id', 'lab_samples']] },
  { table: 'temperature_points', parents: [['equipment_id', 'equipment']] },
  { table: 'temperature_schedules', parents: [['point_id', 'temperature_points']] },
  { table: 'temperature_readings', parents: [['point_id', 'temperature_points']] },
  // hygiene training
  { table: 'hygiene_groups', parents: [['contract_id', 'contracts']] },
  { table: 'hygiene_participants', parents: [['group_id', 'hygiene_groups']] },
];

export const BRANCH_TABLES: BranchTable[] = [...FIRST_BRANCH_TABLES, ...MODULE_BRANCH_TABLES];

/** Journals: `branch_id` is taken from the acting user when unknown and may stay NULL (head office, system events). */
export const BRANCH_JOURNALS = ['audit_logs', 'login_history'] as const;

/** Shared by the whole network, or reached only through a row that is itself protected (sessions, grants). */
export const NETWORK_TABLES = [
  'branches', 'geo_regions', 'geo_units',
  'departments', 'services', 'service_price_history', 'service_packages', 'service_package_items',
  'lab_tests', 'lab_test_ranges', 'service_lab_tests',
  'requirement_sets', 'requirement_set_items', 'requirement_set_services',
  'roles', 'role_permissions', 'role_departments', 'user_permissions', 'user_departments',
  'refresh_tokens', 'login_challenges', 'system_settings', 'telegram_chats', 'website_articles',
  'lab_organisms', 'lab_antibiotics', 'lab_organism_antibiotics', 'lab_journals', 'hygiene_programs', 'medical_note_templates',
  'user_two_factor', 'user_recovery_codes', 'two_factor_requirements', 'staff_telegram_links', 'staff_telegram_codes',
  // document numbers stay unique across the network
  'lab_sample_counters', 'patient_contract_counters', 'sampling_act_counters', 'test_protocol_counters',
  'hygiene_counters', 'lab_run_counters',
  'typeorm_migrations',
] as const;

/** Database role the API works under: no superuser, no BYPASSRLS, so row-level security always applies to it. */
export const APP_DB_ROLE = 'clinika_app';
