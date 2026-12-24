import { AnalyzerCount, ServiceAnalyzer } from '../modules/lab-control/entities/analyzer.entities';
import { ReagentInventory, ReagentInventoryLine, ReagentNorm, ReagentNormRun, ReagentWriteoff, ReagentControlRun, ReagentNormStage, LabStageStop } from '../modules/lab-control/entities/reagent-control.entities';
import { AuditLog } from '../modules/audit/entities/audit-log.entity';
import { LoginChallenge } from '../modules/auth/entities/login-challenge.entity';
import { StaffTelegramCode, StaffTelegramLink } from '../modules/staff-bot/entities/staff-telegram.entities';
import { TwoFactorRequirement, UserRecoveryCode, UserTwoFactor } from '../modules/two-factor/entities/two-factor.entities';
import { RefreshToken } from '../modules/auth/entities/refresh-token.entity';
import { DayClosureItem } from '../modules/day-close/entities/day-closure-item.entity';
import { DayClosure } from '../modules/day-close/entities/day-closure.entity';
import { Department } from '../modules/departments/entities/department.entity';
import { DoctorService } from '../modules/doctors/entities/doctor-service.entity';
import { GuaranteeLetter } from '../modules/guarantee-letters/entities/guarantee-letter.entity';
import { Doctor } from '../modules/doctors/entities/doctor.entity';
import { LabResultDelivery } from '../modules/lab-results/entities/lab-result-delivery.entity';
import { LabResult } from '../modules/lab-results/entities/lab-result.entity';
import { LabSample } from '../modules/lab-samples/entities/lab-sample.entity';
import { LabReportValue } from '../modules/lab-reports/entities/lab-report-value.entity';
import { LabReport } from '../modules/lab-reports/entities/lab-report.entity';
import { LabAntibiotic, LabIsolateSensitivity, LabOrganism, LabOrganismAntibiotic, LabReportIsolate, LabReportPreliminary } from '../modules/lab-reports/entities/microbiology.entity';
import { LabTestRange } from '../modules/lab-reports/entities/lab-test-range.entity';
import { LabTest } from '../modules/lab-reports/entities/lab-test.entity';
import { ServiceLabTest } from '../modules/lab-reports/entities/service-lab-test.entity';
import { ServicePackage, ServicePackageItem } from '../modules/service-packages/entities/service-package.entity';
import { ContractRequisites } from '../modules/contract-documents/entities/contract-requisites.entity';
import { ContractSettlement } from '../modules/contract-documents/entities/contract-settlement.entity';
import { EquipmentEvent } from '../modules/equipment/entities/equipment-event.entity';
import { Equipment } from '../modules/equipment/entities/equipment.entity';
import { QcMaterial, QcResult } from '../modules/equipment/entities/qc.entity';
import { PatientFeedback } from '../modules/patient-feedback/entities/patient-feedback.entity';
import { ReagentMovement } from '../modules/reagents/entities/reagent-movement.entity';
import { ReagentLot } from '../modules/reagents/entities/reagent-lot.entity';
import { Reagent } from '../modules/reagents/entities/reagent.entity';
import { KioskRequestItem } from '../modules/kiosk/entities/kiosk-request-item.entity';
import { KioskRequest } from '../modules/kiosk/entities/kiosk-request.entity';
import { LoginHistory } from '../modules/login-history/entities/login-history.entity';
import { ContractClient } from '../modules/organization-contracts/entities/contract-client.entity';
import { Patient } from '../modules/patients/entities/patient.entity';
import { PatientContractCounter } from '../modules/patient-contracts/entities/patient-contract-counter.entity';
import { PatientContractItem } from '../modules/patient-contracts/entities/patient-contract-item.entity';
import { PatientContractUsage } from '../modules/patient-contracts/entities/patient-contract-usage.entity';
import { PatientContract } from '../modules/patient-contracts/entities/patient-contract.entity';
import { Contract } from '../modules/payments/entities/contract.entity';
import { UserPermission } from '../modules/permissions/entities/user-permission.entity';
import { PaymentItem } from '../modules/payments/entities/payment-item.entity';
import { PaymentTransaction } from '../modules/payments/entities/payment-transaction.entity';
import { Payment } from '../modules/payments/entities/payment.entity';
import { QueueCounter } from '../modules/queues/entities/queue-counter.entity';
import { QueueTicketService } from '../modules/queues/entities/queue-ticket-service.entity';
import { QueueTicket } from '../modules/queues/entities/queue-ticket.entity';
import { RolePermission } from '../modules/roles/entities/role-permission.entity';
import { CustomRole } from '../modules/roles/entities/role.entity';
import { ServicePriceHistory } from '../modules/services/entities/service-price-history.entity';
import { MedicalService } from '../modules/services/entities/service.entity';
import { SystemSetting } from '../modules/settings/entities/system-setting.entity';
import { User } from '../modules/users/entities/user.entity';
import { Visit } from '../modules/visits/entities/visit.entity';
import { LabSampleObject } from '../modules/sampling-acts/entities/lab-sample-object.entity';
import { LabFinding, LabFindingNotification } from '../modules/lab-registers/entities/lab-finding.entity';
import { LabCriticalAlert, LabCriticalEvent } from '../modules/lab-registers/entities/lab-critical.entity';
import { LabJournal } from '../modules/lab-registers/entities/lab-journal.entity';
import { LabReferral, LabReferralTest } from '../modules/lab-referrals/entities/lab-referral.entities';
import { LabDisposal, LabDisposalItem } from '../modules/lab-disposals/entities/lab-disposal.entities';
import { TemperaturePoint, TemperatureReading, TemperatureScheduleEntity } from '../modules/temperature-log/entities/temperature.entities';
import { LabAssay, LabRun, LabRunWell } from '../modules/lab-runs/entities/lab-run.entities';
import { MedicalNoteTemplate } from '../modules/medical-records/entities/medical-note-template.entity';
import { MedicalNote, MedicalNoteAddendum } from '../modules/medical-records/entities/medical-note.entity';
import { HygieneGroup, HygieneParticipant, HygieneProgram } from '../modules/hygiene-training/entities/hygiene-training.entity';
import { SamplingAct } from '../modules/sampling-acts/entities/sampling-act.entity';
import { RequirementSet, RequirementSetItem, RequirementSetService } from '../modules/test-protocols/entities/requirement-set.entity';
import { TestProtocol, TestProtocolService, TestProtocolValue } from '../modules/test-protocols/entities/test-protocol.entity';
import { TelegramChat } from '../modules/patient-bot/entities/telegram-chat.entity';
import { Article } from '../modules/website/entities/article.entity';
import { Branch } from '../modules/branches/entities/branch.entity';
import { GeoRegion, GeoUnit } from '../modules/geo/entities/geo.entities';
import { SmsMessage } from '../modules/sms/entities/sms-message.entity';
import { OnlineFiscalReceipt } from '../modules/online-payments/entities/online-fiscal-receipt.entity';
import { OnlinePayment, OnlinePaymentOrder } from '../modules/online-payments/entities/online-payment.entity';

import { Appointment } from '../modules/appointments/entities/appointment.entity';
import { DoctorBookingSettings, DoctorScheduleException } from '../modules/appointments/entities/doctor-booking.entity';

export const ENTITIES = [
  Branch,
  GeoRegion,
  GeoUnit,
  User,
  CustomRole,
  RolePermission,
  UserPermission,
  RefreshToken,
  LoginChallenge,
  UserTwoFactor,
  StaffTelegramLink,
  StaffTelegramCode,
  UserRecoveryCode,
  TwoFactorRequirement,
  Doctor,
  DoctorService,
  Department,
  MedicalService,
  ServicePriceHistory,
  Patient,
  KioskRequest,
  KioskRequestItem,
  Payment,
  PaymentItem,
  PaymentTransaction,
  OnlinePayment,
  OnlinePaymentOrder,
  OnlineFiscalReceipt,
  SmsMessage,
  Contract,
  ContractClient,
  GuaranteeLetter,
  PatientContract,
  PatientContractItem,
  PatientContractCounter,
  PatientContractUsage,
  QueueCounter,
  QueueTicket,
  QueueTicketService,
  Visit,
  Appointment,
  DoctorBookingSettings,
  DoctorScheduleException,
  AuditLog,
  LoginHistory,
  SystemSetting,
  DayClosure,
  DayClosureItem,
  Article,
  LabResult,
  TelegramChat,
  LabResultDelivery,
  LabSample,
  SamplingAct,
  LabSampleObject,
  LabTest,
  LabTestRange,
  ServiceLabTest,
  LabReport,
  LabOrganism,
  LabAntibiotic,
  LabOrganismAntibiotic,
  LabReportIsolate,
  LabIsolateSensitivity,
  LabReportPreliminary,
  LabReportValue,
  RequirementSet,
  RequirementSetItem,
  RequirementSetService,
  TestProtocol,
  TestProtocolService,
  TestProtocolValue,
  HygieneProgram,
  HygieneGroup,
  HygieneParticipant,
  LabFinding,
  LabFindingNotification,
  LabCriticalAlert,
  LabCriticalEvent,
  LabJournal,
  LabReferral,
  LabReferralTest,
  LabDisposal,
  LabDisposalItem,
  TemperaturePoint,
  TemperatureReading,
  TemperatureScheduleEntity,
  LabAssay,
  LabRun,
  LabRunWell,
  MedicalNote,
  MedicalNoteAddendum,
  MedicalNoteTemplate,
  ServicePackage,
  ServicePackageItem,
  ContractRequisites,
  ContractSettlement,
  Equipment,
  EquipmentEvent,
  QcMaterial,
  QcResult,
  PatientFeedback,
  Reagent,
  ReagentMovement,
  ReagentLot,
  ServiceAnalyzer,
  AnalyzerCount,
  ReagentNorm,
  ReagentNormRun,
  ReagentInventory,
  ReagentInventoryLine,
  ReagentWriteoff,
  ReagentControlRun,
  ReagentNormStage,
  LabStageStop,
];
