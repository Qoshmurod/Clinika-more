import { Logger } from '@nestjs/common';
import { randomInt } from 'crypto';
import { buildConfig } from '../../config/configuration';
import { loadEnvFiles } from '../../config/load-env';
import { Patient } from '../../modules/patients/entities/patient.entity';
import { Payment } from '../../modules/payments/entities/payment.entity';
import { AppDataSource } from '../data-source';
import { demoDataProblem } from './demo-guard';
import { runSeed } from './seeder';

// Fills an empty TEST copy with invented data. Started by deploy/demo-data.sh; see demo-guard.ts for what stops it.

/** Letters and digits that are not mistaken for each other when copied by hand. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
const randomPassword = (): string => Array.from({ length: 14 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

const main = async (): Promise<void> => {
  loadEnvFiles();
  const config = buildConfig();
  await AppDataSource.initialize();
  try {
    const problem = demoDataProblem({
      allowed: process.env.DEMO_DATA_ALLOWED,
      publicAppUrl: config.publicAppUrl,
      confirm: process.env.DEMO_CONFIRM,
      patients: await AppDataSource.getRepository(Patient).count({ withDeleted: true }),
      payments: await AppDataSource.getRepository(Payment).count({ withDeleted: true }),
    });
    if (problem) throw new Error(problem);
    const created: string[] = [];
    await runSeed(AppDataSource, {
      isProduction: config.isProduction,
      bcryptRounds: config.bcryptRounds,
      adminLogin: process.env.SEED_ADMIN_LOGIN ?? 'admin01',
      adminPassword: process.env.SEED_ADMIN_PASSWORD,
      kioskLogin: process.env.SEED_KIOSK_LOGIN ?? 'panel01',
      kioskPassword: process.env.SEED_KIOSK_PASSWORD,
      demoData: true,
      timezone: config.timezone,
      // The test site is open to the internet: the documented demo passwords must not work there.
      demoStaffPassword: randomPassword,
      onDemoStaff: (login, password, title) => created.push(`${login.padEnd(12)} ${password}   ${title}`),
    });
    process.stdout.write(`\nDemo logins (shown once):\n${created.join('\n') || '(already existed, passwords unchanged)'}\n`);
  } finally {
    await AppDataSource.destroy();
  }
};

main().catch((error: unknown) => {
  new Logger('DemoSeeder').error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
