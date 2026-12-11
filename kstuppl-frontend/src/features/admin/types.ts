import type { Role } from '@/lib/api/types';

export interface UserRow {
  id: string;
  name: string;
  email: string;
  status: 'ACTIVE' | 'SUSPENDED';
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  roles: Role[];
  instructorStatus: string | null;
  _count: { enrollments: number; courses: number };
}

export const ROLE_LABEL: Record<Role, string> = { STUDENT: 'Learner', INSTRUCTOR: 'Instructor', ADMIN: 'Admin', SUPER_ADMIN: 'Super admin' };
