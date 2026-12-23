import {
  inCatalogOrder,
  isPermissionCode,
  PERMISSION_CODES,
  PERMISSION_SECTIONS,
  PERMISSIONS,
  PRESET_ROLES,
  REGISTRAR_PRESET,
} from './permissions.catalog';

describe('permissions catalog', () => {
  it('has exactly the 60 codes in catalog order', () => {
    expect(PERMISSION_CODES).toEqual([
      'PAYMENTS_VIEW', 'PAYMENTS_VIEW_ALL', 'PAYMENTS_CREATE', 'PAYMENTS_EDIT', 'PAYMENTS_DELETE', 'PAYMENT_VALIDITY_SET',
      'PAYMENTS_BACKDATE', 'REPORTS_DAILY', 'REPORTS_MONTHLY', 'REPORTS_YEARLY', 'REPORTS_EXPORT', 'FEEDBACK_VIEW', 'DAY_CLOSE',
      'DAY_REOPEN', 'PATIENTS_VIEW', 'PATIENTS_CREATE', 'PATIENTS_NAME_EDIT', 'PATIENTS_DELETE', 'PATIENTS_IMPORT',
      'MEDICAL_RECORDS_VIEW', 'MEDICAL_RECORDS_VIEW_ALL', 'MEDICAL_TEMPLATES_MANAGE',
      'APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE', 'QUEUE_RESTORE', 'SERVICES_VIEW', 'SERVICES_MANAGE', 'DOCTORS_VIEW',
      'DOCTORS_MANAGE', 'STAFF_VIEW', 'STAFF_MANAGE', 'CONTRACTS_VIEW', 'CONTRACTS_MANAGE', 'GUARANTEE_LETTERS_VIEW',
      'GUARANTEE_LETTERS_UPLOAD', 'SYSTEM_UPDATE', 'LAB_RESULTS_VIEW', 'LAB_RESULTS_MANAGE', 'SAMPLES_VIEW', 'SAMPLES_MANAGE', 'LAB_DISPOSALS_ENTER', 'LAB_REFERRALS_MANAGE', 'LAB_TESTS_MANAGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE', 'LAB_CRITICAL_ACKNOWLEDGE', 'LAB_FINDINGS_MANAGE', 'LAB_JOURNALS_VIEW', 'REAGENTS_VIEW', 'REAGENTS_STOCK', 'REAGENTS_MANAGE', 'EQUIPMENT_VIEW', 'EQUIPMENT_MANAGE', 'TEMPERATURE_ENTER', 'QC_ENTER', 'QC_MANAGE', 'ANALYZER_COUNTS_ENTER', 'CONTROL_REPORTS_VIEW', 'REAGENT_NORMS_MANAGE', 'INVENTORY_COUNT', 'REAGENT_WRITEOFF_APPROVE', 'CONTROL_RUNS_ENTER', 'HYGIENE_TRAINING_MANAGE', 'HYGIENE_TRAINING_APPROVE', 'WEBSITE_MANAGE', 'WEBSITE_SETTINGS',
    ]);
    expect(PERMISSIONS.map((p) => p.code)).toEqual([...PERMISSION_CODES]);
  });

  it('every code has uz, ru, en and tr labels and a known section', () => {
    for (const p of PERMISSIONS) {
      expect(p.labelUz.trim().length).toBeGreaterThan(0);
      expect(p.labelRu.trim().length).toBeGreaterThan(0);
      expect(p.labelEn.trim().length).toBeGreaterThan(0);
      expect(p.labelTr.trim().length).toBeGreaterThan(0);
      expect(PERMISSION_SECTIONS).toContain(p.section);
    }
    // every section is used at least once
    expect(new Set(PERMISSIONS.map((p) => p.section))).toEqual(new Set(PERMISSION_SECTIONS));
  });

  it('labels are distinct within each language (the checklist shows them side by side)', () => {
    for (const key of ['labelUz', 'labelRu', 'labelEn', 'labelTr'] as const) {
      expect(new Set(PERMISSIONS.map((p) => p[key])).size).toBe(PERMISSIONS.length);
    }
  });

  it('registrar preset is a subset of the catalog', () => {
    expect(REGISTRAR_PRESET).toEqual([
      'PAYMENTS_VIEW', 'PAYMENTS_VIEW_ALL', 'PAYMENTS_CREATE', 'PATIENTS_VIEW', 'PATIENTS_CREATE', 'PATIENTS_NAME_EDIT',
      'APPOINTMENTS_VIEW', 'APPOINTMENTS_MANAGE', 'SERVICES_VIEW', 'DOCTORS_VIEW', 'CONTRACTS_VIEW', 'GUARANTEE_LETTERS_VIEW',
    ]);
    for (const code of REGISTRAR_PRESET) expect(PERMISSION_CODES).toContain(code);
  });

  it('presets: Administrator has every code, Registrator the registrar set', () => {
    expect(PRESET_ROLES.map((r) => r.name)).toEqual(['Administrator', 'Registrator']);
    expect([...PRESET_ROLES[0].permissions]).toEqual([...PERMISSION_CODES]);
    expect([...PRESET_ROLES[1].permissions]).toEqual(REGISTRAR_PRESET);
  });

  it('inCatalogOrder sorts by catalog, drops duplicates and unknown codes', () => {
    expect(inCatalogOrder(['SYSTEM_UPDATE', 'PAYMENTS_VIEW', 'NOPE', 'SYSTEM_UPDATE', 'payments_edit', 'AUDIT_VIEW'])).toEqual(['PAYMENTS_VIEW', 'SYSTEM_UPDATE']);
    expect(inCatalogOrder(new Set<string>())).toEqual([]);
  });

  it('isPermissionCode accepts only catalog codes', () => {
    expect(isPermissionCode('PAYMENTS_VIEW')).toBe(true);
    expect(isPermissionCode('payments_view')).toBe(false);
    expect(isPermissionCode('ROLES_MANAGE')).toBe(false);
  });
});
