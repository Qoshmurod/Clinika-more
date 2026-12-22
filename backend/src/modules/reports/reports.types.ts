import { PaymentMethod } from '../../common/constants/enums';

/** One line of the branch comparison (head office). */
export interface BranchStat {
  branchId: string;
  code: string;
  name: string;
  isActive: boolean;
  revenue: RevenueSummary;
  newPatients: number;
  visitsCompleted: number;
}

export interface RevenueSummary {
  cash: number;
  card: number;
  transfer: number;
  contract: number;
  total: number;
  refunded: number;
  count: number;
  debt: number;
}

export interface RevenuePoint {
  period: string;
  cash: number;
  card: number;
  transfer: number;
  contract: number;
  total: number;
  count: number;
}

export interface ServiceStat {
  serviceId: string;
  name: string;
  code: string;
  departmentName: string;
  count: number;
  amount: number;
}

export interface DoctorStat {
  doctorId: string;
  name: string;
  specialty: string;
  roomNumber: string;
  servicesCount: number;
  patientsServed: number;
  amount: number;
}

export interface DepartmentStat {
  departmentId: string;
  name: string;
  servicesCount: number;
  amount: number;
  patients: number;
}

export interface PaymentMethodStat {
  method: PaymentMethod;
  amount: number;
  count: number;
}

export interface DashboardStats {
  today: {
    patients: number;
    newPatients: number;
    services: number;
    payments: number;
    revenue: RevenueSummary;
    waiting: number;
    inProgress: number;
    completed: number;
    activeDoctors: number;
    pendingKioskRequests: number;
  };
  revenueLast30Days: RevenuePoint[];
  paymentMethods: PaymentMethodStat[];
  topServices: ServiceStat[];
  doctors: DoctorStat[];
  departments: DepartmentStat[];
}

export interface QueueSummary {
  WAITING: number;
  CALLED: number;
  IN_PROGRESS: number;
  COMPLETED: number;
  SKIPPED: number;
  CANCELLED: number;
  avgWaitMinutes: number | null;
  avgServiceMinutes: number | null;
}

export interface CompareMetrics {
  amount: number;
  servicesCount: number;
  patients: number;
}

/** One row of the month comparison; `change*` is in percent, null when the previous month had nothing. */
export interface CompareRow {
  id: string;
  name: string;
  /** Doctors only: specialty. */
  specialty?: string;
  current: CompareMetrics;
  previous: CompareMetrics;
  amountChange: number | null;
  servicesChange: number | null;
  patientsChange: number | null;
}

export interface MonthComparison {
  month: string;
  previousMonth: string;
  current: { dateFrom: string; dateTo: string };
  previous: { dateFrom: string; dateTo: string };
  partial: boolean;
  totals: Omit<CompareRow, 'id' | 'name' | 'specialty'>;
  departments: CompareRow[];
  doctors: CompareRow[];
}
