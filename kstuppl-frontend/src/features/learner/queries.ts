'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import type { Certificate, Enrollment, Order } from '@/lib/api/types';

export interface MyPath {
  id: string;
  joinedAt: string;
  completedAt: string | null;
  path: { id: string; slug: string; title: string; summary: string };
  requiredCourses: number;
  completedCourses: number;
  progressPercent: number;
  nextCourse: { id: string; slug: string; title: string; priceMinor: number } | null;
}
export interface QuizResult {
  id: string;
  attemptNumber: number;
  scorePercent: number;
  passed: boolean;
  submittedAt: string;
  quiz: { passPercent: number; lesson: { id: string; title: string; course: { title: string; slug: string } } };
}
export interface MySubmission {
  id: string;
  status: 'SUBMITTED' | 'REVISION_REQUESTED' | 'GRADED';
  revision: number;
  points: number | null;
  passed: boolean | null;
  feedback: string | null;
  submittedAt: string;
  gradedAt: string | null;
  assignment: { maxPoints: number; passPoints: number; kind: 'ASSIGNMENT' | 'PROJECT'; lesson: { id: string; title: string; course: { title: string; slug: string } } };
}
export interface Announcement {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  author: { name: string };
  course: { title: string; slug: string } | null;
}

export const useEnrollments = (filter: 'all' | 'active' | 'completed' = 'all') =>
  useQuery({ queryKey: ['enrollments', filter], queryFn: () => api.get<Enrollment[]>('me/enrollments', { filter }), staleTime: 30_000 });
export const useMyPaths = () => useQuery({ queryKey: ['my-paths'], queryFn: () => api.get<MyPath[]>('me/learning-paths'), staleTime: 30_000 });
export const useMyCertificates = () => useQuery({ queryKey: ['certificates'], queryFn: () => api.get<Certificate[]>('me/certificates') });
export const useMyOrders = () => useQuery({ queryKey: ['orders'], queryFn: () => api.get<Order[]>('me/orders'), staleTime: 15_000 });
export const useMyQuizResults = () => useQuery({ queryKey: ['my-assessments'], queryFn: () => api.get<QuizResult[]>('me/assessments') });
export const useMySubmissions = () => useQuery({ queryKey: ['my-submissions'], queryFn: () => api.get<MySubmission[]>('me/submissions') });
export const useMyAnnouncements = () => useQuery({ queryKey: ['my-announcements'], queryFn: () => api.get<Announcement[]>('me/announcements') });
