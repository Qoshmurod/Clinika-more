import { demoDataProblem, siteHost } from './demo-guard';

const ok = { allowed: 'true', publicAppUrl: 'https://test.example.uz', confirm: 'test.example.uz', patients: 0, payments: 0 };

describe('demo data guard', () => {
  it('allows an empty copy that is marked and confirmed', () => {
    expect(demoDataProblem(ok)).toBeNull();
    expect(demoDataProblem({ ...ok, confirm: ' TEST.example.uz ' })).toBeNull();
  });

  it('refuses a copy that is not marked as a test copy', () => {
    for (const allowed of [undefined, '', 'false', '1', 'TRUE ']) expect(demoDataProblem({ ...ok, allowed })).toContain('DEMO_DATA_ALLOWED');
  });

  it('refuses when another site name is typed', () => {
    for (const confirm of [undefined, '', 'app.example.uz', 'yes']) expect(demoDataProblem({ ...ok, confirm })).toContain('confirmation');
  });

  it('refuses a database that is in use', () => {
    expect(demoDataProblem({ ...ok, patients: 1 })).toContain('in use');
    expect(demoDataProblem({ ...ok, payments: 1 })).toContain('in use');
  });

  it('reads the host of the site address', () => {
    expect(siteHost('https://Test.example.uz/login?x=1')).toBe('test.example.uz');
    expect(siteHost('http://10.0.0.5:3000')).toBe('10.0.0.5:3000');
  });
});
