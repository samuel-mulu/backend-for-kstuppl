// Response shapes of the office part of the API (students, payments, SMS, income and expenses).

export interface Named {
  id: string;
  name: string;
}
export type StudyStatus = 'PENDING' | 'ACTIVE' | 'ON_BREAK' | 'COMPLETED' | 'CANCELLED';
export type PaymentState = 'OVERDUE' | 'DUE_SOON' | 'ON_SCHEDULE' | 'PAID' | 'FEE_NOT_SET' | 'NONE';
export type Plan = 'MONTHLY' | 'FULL' | 'INSTALLMENT';
export type Gender = 'MALE' | 'FEMALE' | 'OTHER';
export type LearningMode = 'IN_PERSON' | 'ONLINE' | 'HYBRID';
export type Purpose = 'PROGRAM_FEE' | 'REGISTRATION_FEE' | 'OTHER';
export type SmsKind = 'WELCOME' | 'PAYMENT' | 'DUE_SOON' | 'OVERDUE' | 'ACCOUNT_LINK' | 'MANUAL';
export type SmsStatus = 'QUEUED' | 'SENDING' | 'SENT' | 'FAILED';
export type FinanceKind = 'INCOME' | 'EXPENSE';

export interface ProgramOption extends Named {
  registrationFeeMinor: number;
  feeMinor: number;
  monthlyFeeMinor: number;
  durationMonths: number;
}
export interface PublicOffice {
  branches: Named[];
  programs: (ProgramOption & { description: string })[];
  levels: Named[];
}
type Active = { isActive: boolean };
export interface OfficeOptions {
  branches: (Named & Active & { code: string })[];
  programs: (ProgramOption & Active & { courseId: string | null })[];
  paymentTypes: (Named & Active & { purpose: Purpose })[];
  paymentMethods: (Named & Active)[];
  levels: (Named & Active)[];
}

export interface StudentRow {
  id: string;
  studentNo: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  branch: Named;
  educationLevel: Named | null;
  hasLogin: boolean;
  programs: (Named & { registrationId: string; status: StudyStatus })[];
  paidMinor: number;
  balanceMinor: number;
  nextDueOn: string | null;
  payment: PaymentState;
  registeredAt: string;
}

export interface Registration {
  id: string;
  program: Named & { course: { id: string; title: string } | null };
  status: StudyStatus;
  plan: Plan;
  totalFeeMinor: number | null;
  installmentCount: number;
  paidMinor: number;
  balanceMinor: number | null;
  startDate: string;
  nextDueOn: string | null;
  schedule: { number: number; dueOn: string; amountMinor: number; openMinor: number }[];
  progressPercent: number;
  automaticProgress: boolean;
  progressNote: string | null;
  createdAt: string;
  /** Only in the student's own record: suggested amount for an online payment. */
  dueMinor?: number;
}

export interface PaymentRow {
  id: string;
  receiptNo: string;
  amountMinor: number;
  paidOn: string;
  forMonth: string | null;
  reference: string | null;
  notes: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  program: string | null;
  registrationId: string | null;
  student: { id: string; studentNo: string; fullName: string; phone: string | null; educationLevel: { name: string } | null };
  branch: Named;
  type: Named & { purpose: Purpose };
  method: Named;
  receivedBy: Named | null;
  /** Staff name, "Online (Chapa)" or "Old system". */
  receivedByLabel: string;
  voidedBy: { name: string } | null;
}

export interface PersonalDetails {
  phone: string | null;
  gender: Gender | null;
  dateOfBirth: string | null;
  nationality: string | null;
  address: string | null;
  educationLevel: Named | null;
  educationNote: string | null;
  emergencyName: string | null;
  emergencyRelation: string | null;
  emergencyPhone: string | null;
  learningMode: LearningMode | null;
  hasExperience: boolean | null;
  experienceDetails: string | null;
  motivation: string | null;
}

export interface StudentDetail extends PersonalDetails {
  id: string;
  studentNo: string;
  /** The long ID from before IDs became short, still found by search. */
  previousStudentNo: string | null;
  fullName: string;
  email: string | null;
  nationalId: string | null;
  notes: string | null;
  branch: Named;
  branchId: string;
  educationLevelId: string | null;
  source: 'SELF' | 'STAFF' | 'IMPORT';
  agreedAt: string | null;
  registeredAt: string;
  registeredBy: { name: string } | null;
  paidMinor: number;
  balanceMinor: number;
  payment: PaymentState;
  account: { id: string; email: string | null; phone: string | null; status: string; ready: boolean; emailVerified: boolean; phoneVerified: boolean; lastLoginAt: string | null } | null;
  registrations: Registration[];
  payments: PaymentRow[];
  enrollments: { id: string; status: string; source: string; progressPercent: number; createdAt: string; course: { id: string; title: string } }[];
  orders: { id: string; status: string; totalMinor: number; createdAt: string; title: string }[];
  certificates: { id: string; verificationCode: string; issuedAt: string; revokedAt: string | null; course: string }[];
  sms: { id: string; kind: SmsKind; body: string; status: SmsStatus; error: string | null; createdAt: string }[];
}

export interface HistoryRow {
  id: string;
  action: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { name: string } | null;
}

export interface DueRow {
  registrationId: string;
  student: { id: string; studentNo: string; fullName: string; phone: string | null; branch: { name: string }; educationLevel: { name: string } | null };
  program: string;
  dueOn: string;
  daysLate: number;
  state: 'OVERDUE' | 'DUE_SOON' | 'UPCOMING';
  dueMinor: number;
  paidMinor: number;
  balanceMinor: number | null;
  lastReminderAt: string | null;
}

export interface LoginResult {
  linked: boolean;
  inviteUrl: string | null;
  emailSent: boolean;
  smsSent: boolean;
  error?: string;
}

export interface MyStudent extends PersonalDetails {
  id: string;
  studentNo: string;
  fullName: string;
  branch: Named;
  paidMinor: number;
  balanceMinor: number;
  registrations: Registration[];
  payments: { id: string; receiptNo: string; amountMinor: number; paidOn: string; forMonth: string | null; type: string; method: string; program: string | null; voided: boolean }[];
}

export const STUDY_LABEL: Record<StudyStatus, string> = { PENDING: 'Pending', ACTIVE: 'Active', ON_BREAK: 'On break', COMPLETED: 'Completed', CANCELLED: 'Cancelled' };
export const PAYMENT_LABEL: Record<PaymentState, string> = { OVERDUE: 'Overdue', DUE_SOON: 'Due soon', ON_SCHEDULE: 'On schedule', PAID: 'Fully paid', FEE_NOT_SET: 'Fee not set', NONE: 'No program' };
export const PLAN_LABEL: Record<Plan, string> = { MONTHLY: 'Monthly', FULL: 'Full payment', INSTALLMENT: 'Installments' };
export const GENDER_LABEL: Record<Gender, string> = { MALE: 'Male', FEMALE: 'Female', OTHER: 'Other' };
export const MODE_LABEL: Record<LearningMode, string> = { IN_PERSON: 'In person', ONLINE: 'Online', HYBRID: 'In person and online' };
export const PURPOSE_LABEL: Record<Purpose, string> = { PROGRAM_FEE: 'Program fee (reduces the balance)', REGISTRATION_FEE: 'Registration fee', OTHER: 'Other (does not change the balance)' };
export const SMS_KIND_LABEL: Record<SmsKind, string> = { WELCOME: 'Welcome', PAYMENT: 'Payment receipt', DUE_SOON: 'Due soon', OVERDUE: 'Overdue', ACCOUNT_LINK: 'Login link', MANUAL: 'Written by staff' };
export const SMS_STATUS_LABEL: Record<SmsStatus, string> = { QUEUED: 'Waiting', SENDING: 'Sending', SENT: 'Sent', FAILED: 'Failed' };
