import type { Role } from '@/lib/api/types';

export interface UserRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  emailVerifiedAt: string | null;
  phoneVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  roles: Role[];
  instructorStatus: string | null;
  staffBranch: { id: string; name: string } | null;
  student: { id: string; studentNo: string } | null;
  _count: { enrollments: number; courses: number };
}

export const ROLE_LABEL: Record<Role, string> = { STUDENT: 'Learner', INSTRUCTOR: 'Instructor', REGISTRAR: 'Registrar & cashier', ADMIN: 'Admin', SUPER_ADMIN: 'Super admin' };
