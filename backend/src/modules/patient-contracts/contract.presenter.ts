import { ContractPaymentStatus, PatientContractStatus } from '../../common/constants/enums';
import { roundMoney } from '../../common/utils/money.util';
import { shortDoctorName } from '../../common/utils/person.util';
import { Payment } from '../payments/entities/payment.entity';
import { QueueTicket } from '../queues/entities/queue-ticket.entity';
import { netPaidOf, toUsageItem } from './contract-state';
import { consumedValue, contractRefundable } from './domain/contract-rules';
import { PatientContract } from './entities/patient-contract.entity';

export interface ContractPatientView {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  middleName: string | null;
  phone: string | null;
  birthDate: string | null;
  passport: string | null;
  address: string | null;
}

export interface ContractItemView {
  id: string;
  serviceId: string;
  serviceName: string;
  serviceCode: string;
  doctor: { id: string; name: string; roomNumber: string } | null;
  quantity: number;
  usedQuantity: number;
  remainingQuantity: number;
  catalogPrice: number;
  price: number;
  amount: number;
}

export interface ContractSummary {
  /** What the patient owes for the contract (the payment total; shrinks to the used value on cancel). */
  billable: number;
  netPaid: number;
  remaining: number;
  consumed: number;
  /** Prepaid money not yet used; null when credit is allowed. */
  availableToUse: number | null;
  refundable: number;
}

export interface ContractView {
  id: string;
  contractNumber: string;
  status: PatientContractStatus;
  patient: ContractPatientView;
  diagnosis: string;
  allowCredit: boolean;
  validUntil: string | null;
  paymentTerms: string | null;
  payerContract: { id: string; contractNumber: string; organization: string | null } | null;
  items: ContractItemView[];
  totalAmount: number;
  paidAmount: number;
  paymentStatus: ContractPaymentStatus;
  summary: ContractSummary;
  payment: Payment | null;
  /** The viewer's payment departments cover only some lines: the other lines and their money are left out. */
  scopedPartial?: boolean;
  tickets: QueueTicket[];
  verificationToken: string;
  activatedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  createdBy: { id: string; firstName: string; lastName: string } | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ContractListItemView {
  id: string;
  branchId: string;
  contractNumber: string;
  status: PatientContractStatus;
  patient: ContractPatientView;
  totalAmount: number;
  paidAmount: number;
  paymentStatus: ContractPaymentStatus;
  usedUnits: number;
  totalUnits: number;
  validUntil: string | null;
  createdAt: Date;
}

const patientView = (c: PatientContract): ContractPatientView => {
  const p = c.patient!;
  return {
    id: p.id,
    patientCode: p.patientCode,
    firstName: p.firstName,
    lastName: p.lastName,
    middleName: p.middleName,
    phone: p.phone,
    birthDate: p.birthDate,
    passport: p.passport,
    address: p.address,
  };
};

export const summarize = (c: PatientContract, payment: Payment | null): ContractSummary => {
  const consumed = consumedValue((c.items ?? []).map(toUsageItem));
  const netPaid = payment ? netPaidOf(payment) : 0;
  return {
    billable: payment ? payment.totalAmount : c.totalAmount,
    netPaid,
    remaining: payment ? payment.remainingAmount : c.totalAmount,
    consumed,
    availableToUse: c.allowCredit ? null : Math.max(0, roundMoney(netPaid - consumed)),
    refundable: c.status === PatientContractStatus.CANCELLED ? contractRefundable(netPaid, consumed) : 0,
  };
};

export const presentContract = (c: PatientContract, payment: Payment | null): ContractView => {
  const tickets = payment?.queueTickets ?? [];
  if (payment) delete payment.queueTickets;
  return {
    id: c.id,
    contractNumber: c.contractNumber,
    status: c.status,
    patient: patientView(c),
    diagnosis: c.diagnosis,
    allowCredit: c.allowCredit,
    validUntil: c.validUntil,
    paymentTerms: c.paymentTerms,
    payerContract: c.payerContract
      ? { id: c.payerContract.id, contractNumber: c.payerContract.contractNumber, organization: c.payerContract.organization }
      : null,
    items: (c.items ?? []).map((i) => ({
      id: i.id,
      serviceId: i.serviceId,
      serviceName: i.serviceName,
      serviceCode: i.serviceCode,
      doctor: i.doctor ? { id: i.doctor.id, name: shortDoctorName(i.doctor.user), roomNumber: i.doctor.roomNumber } : null,
      quantity: i.quantity,
      usedQuantity: i.usedQuantity,
      remainingQuantity: i.quantity - i.usedQuantity,
      catalogPrice: i.catalogPrice,
      price: i.priceAtMoment,
      amount: roundMoney(i.priceAtMoment * i.quantity),
    })),
    totalAmount: c.totalAmount,
    paidAmount: c.paidAmount,
    paymentStatus: c.paymentStatus,
    summary: summarize(c, payment),
    payment,
    tickets,
    verificationToken: c.verificationToken,
    activatedAt: c.activatedAt,
    completedAt: c.completedAt,
    cancelledAt: c.cancelledAt,
    cancelReason: c.cancelReason,
    createdBy: c.createdBy ? { id: c.createdBy.id, firstName: c.createdBy.firstName, lastName: c.createdBy.lastName } : null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
};

export const presentListItem = (c: PatientContract): ContractListItemView => ({
  id: c.id,
  branchId: c.branchId,
  contractNumber: c.contractNumber,
  status: c.status,
  patient: patientView(c),
  totalAmount: c.totalAmount,
  paidAmount: c.paidAmount,
  paymentStatus: c.paymentStatus,
  usedUnits: (c.items ?? []).reduce((acc, i) => acc + i.usedQuantity, 0),
  totalUnits: (c.items ?? []).reduce((acc, i) => acc + i.quantity, 0),
  validUntil: c.validUntil,
  createdAt: c.createdAt,
});

/** Public data behind the QR code — nothing medical or financial. */
export interface ContractVerification {
  contractNumber: string;
  issuedAt: string;
  validUntil: string | null;
  status: PatientContractStatus;
  patientInitials: string;
  clinic: { name: string; logo: string | null; stamp: string | null };
}
