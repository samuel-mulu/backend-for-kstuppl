import type { CourseStatus, Difficulty, LessonType, QuestionType } from '@/lib/api/types';

export interface ManagedLesson {
  id: string;
  title: string;
  type: LessonType;
  content: string;
  youtubeVideoId: string | null;
  videoTitle: string | null;
  durationMinutes: number;
  isFreePreview: boolean;
  isRequired: boolean;
  position: number;
  resources: { id: string; title: string; kind: 'FILE' | 'LINK'; url: string | null; asset: { id: string; fileName: string; sizeBytes: number; contentType: string } | null }[];
  quiz: { id: string; _count: { questions: number } } | null;
  assignment: { id: string; kind: 'ASSIGNMENT' | 'PROJECT'; maxPoints: number; passPoints: number; instructions: string } | null;
}
export interface ManagedSection {
  id: string;
  title: string;
  description: string;
  position: number;
  lessons: ManagedLesson[];
}
export interface ManagedCourse {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  outcomes: string[];
  requirements: string[];
  audience: string;
  status: CourseStatus;
  difficulty: Difficulty;
  progression: 'FLEXIBLE' | 'SEQUENTIAL';
  languageId: string | null;
  primaryCategoryId: string | null;
  categoryIds: string[];
  subjectId: string | null;
  educationLevelId: string | null;
  priceMinor: number;
  currency: string;
  introVideoId: string | null;
  certificateEnabled: boolean;
  isFeatured: boolean;
  reviewNote: string | null;
  submittedAt: string | null;
  publishedAt: string | null;
  updatedAt: string;
  thumbnailUrl: string | null;
  thumbnail: { id: string; fileName: string } | null;
  instructor: { id: string; name: string; email: string };
  prerequisites: { id: string; title: string; slug: string }[];
  decisions: { id: string; action: string; note: string | null; createdAt: string; actor: { name: string } }[];
  sections: ManagedSection[];
  readiness: { field: string; message: string }[];
  _count: { enrollments: number };
}

export interface InstructorCourseRow {
  id: string;
  slug: string;
  title: string;
  status: CourseStatus;
  priceMinor: number;
  updatedAt: string;
  publishedAt: string | null;
  reviewNote: string | null;
  thumbnailUrl: string | null;
  _count: { enrollments: number; lessons: number; sections: number };
}

export interface AuthoringQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  explanation: string;
  points: number;
  position: number;
  acceptedAnswers: string[];
  options: { id: string; text: string; isCorrect: boolean; position: number }[];
}
export interface AuthoringQuiz {
  id: string;
  instructions: string;
  passPercent: number;
  maxAttempts: number | null;
  timeLimitMinutes: number | null;
  revealAnswers: boolean;
  questions: AuthoringQuestion[];
  _count: { attempts: number };
}
export interface AuthoringAssignment {
  id: string;
  kind: 'ASSIGNMENT' | 'PROJECT';
  instructions: string;
  rubric: string;
  maxPoints: number;
  passPoints: number;
  allowText: boolean;
  allowFiles: boolean;
  _count: { submissions: number };
}

export const EDITABLE: CourseStatus[] = ['DRAFT', 'CHANGES_REQUIRED'];
