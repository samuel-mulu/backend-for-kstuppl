/**
 * Administrative capabilities. SUPER_ADMIN always holds all of them. The ADMIN role holds the
 * subset stored in RolePermission, which a super administrator can change; so does REGISTRAR, limited
 * to office work because that role can be restricted to one branch. Instructor and student
 * capabilities are ownership based and enforced inside each service.
 */
export const PERMISSIONS = {
  'users.manage': 'View learners and instructors, suspend accounts and approve instructors',
  'taxonomy.manage': 'Manage categories, subjects, education levels and languages',
  'courses.review': 'Review, publish, request changes and archive courses; override prices',
  'paths.manage': 'Create and publish learning paths',
  'enrollments.manage': 'Grant and revoke course enrollments',
  'finance.view': 'View orders, payments and refund requests',
  'finance.refund': 'Approve or reject refunds',
  'certificates.manage': 'Revoke certificates',
  'communication.manage': 'Publish platform announcements, moderate reviews and handle contact messages',
  'reports.view': 'View platform analytics and reports',
  'students.manage': 'Register students, edit their records, programs and progress, and create their logins',
  'payments.record': 'Record student payments and print receipts',
  'payments.void': 'Void a student payment entered by mistake',
  'office.manage': 'Manage branches, training programs, payment types and payment methods',
  'accounting.manage': 'Record other income and expenses and view the finance report',
  'sms.send': 'Send text messages to students and view the SMS history',
  'sms.manage': 'Edit and switch automatic SMS messages',
  'classes.manage': 'Manage rooms, classes, class students and the weekly timetable',
  'attendance.manage': 'Take and correct student attendance, correct staff check-in times, and see attendance reports',
  'library.manage': 'Add, change, publish and remove items in the digital library',
} as const;

export const SUPER_ADMIN_ONLY = {
  'admins.manage': 'Create administrators and change privileged roles',
  'permissions.manage': 'Change administrator permissions',
  'settings.manage': 'Change platform settings',
  'audit.view': 'View the audit log',
} as const;

export type Permission = keyof typeof PERMISSIONS | keyof typeof SUPER_ADMIN_ONLY;
export const ADMIN_ASSIGNABLE = Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[];
export const DEFAULT_ADMIN_PERMISSIONS: (keyof typeof PERMISSIONS)[] = ADMIN_ASSIGNABLE.filter((p) => p !== 'finance.refund');

/** Only permissions whose data is limited by branch may be given to the Registrar & Cashier role. */
export const REGISTRAR_ASSIGNABLE: (keyof typeof PERMISSIONS)[] = ['students.manage', 'payments.record', 'payments.void', 'sms.send', 'classes.manage', 'attendance.manage'];
export const DEFAULT_REGISTRAR_PERMISSIONS: (keyof typeof PERMISSIONS)[] = ['students.manage', 'payments.record', 'sms.send'];

/** Anyone holding one of these works in the office and may choose from its lists. */
export const OFFICE_PERMISSIONS: Permission[] = ['students.manage', 'payments.record', 'payments.void', 'sms.send', 'sms.manage', 'office.manage', 'accounting.manage', 'finance.view', 'admins.manage', 'classes.manage', 'attendance.manage'];
