import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { installBranchScope } from './common/branch-scope/branch-scope.driver';
import { BranchScopeGuard } from './common/branch-scope/branch-scope.guard';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AccessGuard } from './common/guards/access.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PasswordChangeGuard } from './common/guards/password-change.guard';
import { TwoFactorSetupGuard } from './common/guards/two-factor-setup.guard';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor';
import { SecurityModule } from './common/security/security.module';
import { StorageModule } from './common/storage/storage.module';
import { AlertBotModule } from './common/alert-bot/alert-bot.module';
import configuration, { AppConfig } from './config/configuration';
import { envValidationSchema } from './config/env.validation';
import { buildTypeOrmOptions } from './database/typeorm.options';
import { AppointmentsModule } from './modules/appointments/appointments.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { BranchesModule } from './modules/branches/branches.module';
import { DayCloseModule } from './modules/day-close/day-close.module';
import { DepartmentsModule } from './modules/departments/departments.module';
import { DoctorsModule } from './modules/doctors/doctors.module';
import { GuaranteeLettersModule } from './modules/guarantee-letters/guarantee-letters.module';
import { HealthModule } from './modules/health/health.module';
import { KioskModule } from './modules/kiosk/kiosk.module';
import { LabResultsModule } from './modules/lab-results/lab-results.module';
import { LabSamplesModule } from './modules/lab-samples/lab-samples.module';
import { HygieneTrainingModule } from './modules/hygiene-training/hygiene-training.module';
import { MedicalRecordsModule } from './modules/medical-records/medical-records.module';
import { SamplingActsModule } from './modules/sampling-acts/sampling-acts.module';
import { LabRegistersModule } from './modules/lab-registers/lab-registers.module';
import { LabRunsModule } from './modules/lab-runs/lab-runs.module';
import { LabReferralsModule } from './modules/lab-referrals/lab-referrals.module';
import { LabDisposalsModule } from './modules/lab-disposals/lab-disposals.module';
import { TemperatureLogModule } from './modules/temperature-log/temperature-log.module';
import { LabReportsModule } from './modules/lab-reports/lab-reports.module';
import { ServicePackagesModule } from './modules/service-packages/service-packages.module';
import { ContractDocumentsModule } from './modules/contract-documents/contract-documents.module';
import { EquipmentModule } from './modules/equipment/equipment.module';
import { LabControlModule } from './modules/lab-control/lab-control.module';
import { ControlAlertsModule } from './modules/control-alerts/control-alerts.module';
import { PatientFeedbackModule } from './modules/patient-feedback/patient-feedback.module';
import { LoginHistoryModule } from './modules/login-history/login-history.module';
import { OrganizationContractsModule } from './modules/organization-contracts/organization-contracts.module';
import { ReagentsModule } from './modules/reagents/reagents.module';
import { PatientsModule } from './modules/patients/patients.module';
import { SmsModule } from './modules/sms/sms.module';
import { OnlinePaymentsModule } from './modules/online-payments/online-payments.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { QueuesModule } from './modules/queues/queues.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { RegistrationsModule } from './modules/registrations/registrations.module';
import { PatientContractsModule } from './modules/patient-contracts/patient-contracts.module';
import { PermissionsModule } from './modules/permissions/permissions.module';
import { ReportsModule } from './modules/reports/reports.module';
import { RolesModule } from './modules/roles/roles.module';
import { ServicesModule } from './modules/services/services.module';
import { TestProtocolsModule } from './modules/test-protocols/test-protocols.module';
import { SettingsModule } from './modules/settings/settings.module';
import { StaffBotModule } from './modules/staff-bot/staff-bot.module';
import { SystemModule } from './modules/system/system.module';
import { TelegramBotModule } from './modules/patient-bot/telegram-bot.module';
import { TwoFactorModule } from './modules/two-factor/two-factor.module';
import { UsersModule } from './modules/users/users.module';
import { VisitsModule } from './modules/visits/visits.module';

import { WebsiteModule } from './modules/website/website.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../.env'],
      load: [configuration],
      validationSchema: envValidationSchema,
      validationOptions: { abortEarly: false },
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => buildTypeOrmOptions(config.getOrThrow<AppConfig>('app')),
      dataSourceFactory: async (options) => installBranchScope(new DataSource(options!)).initialize(),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const { ttlSeconds, limit } = config.getOrThrow<AppConfig>('app').throttle;
        return [{ name: 'default', ttl: ttlSeconds * 1000, limit }];
      },
    }),
    BranchesModule,
    SecurityModule,
    StorageModule,
    AlertBotModule,
    SettingsModule,
    AuditModule,
    LoginHistoryModule,
    AuthModule,
    TwoFactorModule,
    RealtimeModule,
    UsersModule,
    RolesModule,
    PermissionsModule,
    DoctorsModule,
    DepartmentsModule,
    ServicesModule,
    PatientsModule,
    KioskModule,
    VisitsModule,
    QueuesModule,
    AppointmentsModule,
    DayCloseModule,
    PaymentsModule,
    OnlinePaymentsModule,
    SmsModule,
    RegistrationsModule,
    PatientContractsModule,
    OrganizationContractsModule,
    GuaranteeLettersModule,
    LabResultsModule,
    LabSamplesModule,
    SamplingActsModule,
    TestProtocolsModule,
    HygieneTrainingModule,
    LabRegistersModule,
    LabRunsModule,
    TemperatureLogModule,
    LabDisposalsModule,
    LabReferralsModule,
    MedicalRecordsModule,
    LabReportsModule,
    ServicePackagesModule,
    ContractDocumentsModule,
    EquipmentModule,
    PatientFeedbackModule,
    ControlAlertsModule,
    LabControlModule,
    ReagentsModule,
    TelegramBotModule,
    StaffBotModule,
    ReportsModule,
    SystemModule,
    WebsiteModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_GUARD, useClass: PasswordChangeGuard },
    { provide: APP_GUARD, useClass: BranchScopeGuard },
    { provide: APP_GUARD, useClass: TwoFactorSetupGuard },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
