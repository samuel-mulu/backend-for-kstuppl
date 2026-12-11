/**
 * Administrative capabilities. SUPER_ADMIN always holds all of them. The ADMIN role holds the
 * subset stored in RolePermission, which a super administrator can change. Instructor and student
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
