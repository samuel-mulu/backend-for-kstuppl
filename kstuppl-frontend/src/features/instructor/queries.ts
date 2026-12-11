'use client';

import { useQuery } from '@tanstack/react-query';
import type { Point } from '@/components/charts/column-chart';
import { api } from '@/lib/api/client';
import type { FileRef } from '@/lib/api/types';

export interface CourseReportRow {
  id: string;
  title: string;
  status: string;
  instructor: string;
  enrollments: number;
  completions: number;
  completionRate: number;
  averageProgress: number;
  revenueMinor: number;
  rating: number | null;
  reviews: number;
}

export interface InstructorAnalytics {
  courses: CourseReportRow[];
  totals: { learners: number; completions: number; revenueMinor: number; awaitingGrade: number };
  series: { enrollments: Point[] };
}

export type SubmissionStatus = 'SUBMITTED' | 'REVISION_REQUESTED' | 'GRADED';

export interface QueueItem {
  id: string;
  status: SubmissionStatus;
  revision: number;
  points: number | null;
  passed: boolean | null;
  submittedAt: string;
  gradedAt: string | null;
  enrollment: { user: { name: string; email: string } };
  assignment: { maxPoints: number; kind: 'ASSIGNMENT' | 'PROJECT'; lesson: { title: string; course: { id: string; title: string } } };
}

export interface ReviewSubmission {
  id: string;
  body: string;
  status: SubmissionStatus;
  revision: number;
  points: number | null;
  passed: boolean | null;
  feedback: string | null;
  submittedAt: string;
  gradedAt: string | null;
  assignment: {
    id: string;
    kind: 'ASSIGNMENT' | 'PROJECT';
    instructions: string;
    rubric: string;
    maxPoints: number;
    passPoints: number;
    lesson: { id: string; title: string; course: { id: string; title: string } };
  };
  enrollment: { id: string; user: { id: string; name: string; email: string } };
  files: { asset: FileRef }[];
  gradedBy: { name: string } | null;
}

export const useInstructorAnalytics = () => useQuery({ queryKey: ['instructor-analytics'], queryFn: () => api.get<InstructorAnalytics>('instructor/analytics') });

export const useReviewQueue = (status: SubmissionStatus | '', page: number, courseId?: string) =>
  useQuery({
    queryKey: ['review-queue', status, page, courseId ?? ''],
    queryFn: () => api.page<QueueItem>('instructor/submissions', { status: status || undefined, page, limit: 20, courseId }),
  });
