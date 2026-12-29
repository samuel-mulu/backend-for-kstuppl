// Response shapes of the PERFECT KSTUPPL API (see the backend OpenAPI document at /docs).

export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'REGISTRAR' | 'INSTRUCTOR' | 'STUDENT';
export type CourseStatus = 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED' | 'CHANGES_REQUIRED' | 'ARCHIVED';
export type Difficulty = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'ALL_LEVELS';
export type LessonType = 'VIDEO' | 'ARTICLE' | 'QUIZ' | 'ASSIGNMENT';
export type QuestionType = 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'TRUE_FALSE' | 'SHORT_ANSWER';

export interface Me {
  id: string;
  /** Empty for learners who signed up with a phone number only. */
  email: string | null;
  /** International digits, e.g. 251911223344. */
  phone: string | null;
  name: string;
  locale: string;
  roles: Role[];
  permissions: string[];
  emailVerified: boolean;
  phoneVerified: boolean;
  /** A confirmed email or phone number: needed before buying. */
  verified: boolean;
  onboarded: boolean;
  instructorStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  /** Set when an office account only sees one branch. */
  staffBranch: { id: string; name: string } | null;
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  audience: string;
  parentId: string | null;
  position: number;
  isActive: boolean;
  publishedCourses: number;
}
export interface EducationLevel {
  id: string;
  name: string;
  slug: string;
  categoryId: string | null;
  position: number;
  isActive: boolean;
}
export interface Subject {
  id: string;
  name: string;
  slug: string;
  categoryId: string | null;
  isActive: boolean;
}
export interface Language {
  id: string;
  code: string;
  name: string;
  nativeName: string;
  isActive: boolean;
}
export interface Taxonomy {
  categories: Category[];
  levels: EducationLevel[];
  subjects: Subject[];
  languages: Language[];
}

interface Ref {
  id: string;
  name: string;
  slug: string;
}

export interface CourseCard {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  priceMinor: number;
  currency: string;
  difficulty: Difficulty;
  thumbnailUrl: string | null;
  publishedAt: string | null;
  instructor: { id: string; name: string };
  primaryCategory: Ref | null;
  educationLevel: Ref | null;
  subject: Ref | null;
  language: { code: string; name: string } | null;
  lessonCount: number;
  enrollmentCount: number;
  durationMinutes: number;
  rating: { average: number; count: number };
}

export interface PublicLesson {
  id: string;
  title: string;
  type: LessonType;
  durationMinutes: number;
  isFreePreview: boolean;
  isRequired: boolean;
}
export interface CourseDetail extends Omit<CourseCard, 'primaryCategory'> {
  description: string;
  outcomes: string[];
  requirements: string[];
  audience: string;
  status: CourseStatus;
  progression: 'FLEXIBLE' | 'SEQUENTIAL';
  certificateEnabled: boolean;
  introVideoId: string | null;
  primaryCategory: Ref | null;
  categories: Ref[];
  prerequisites: { id: string; title: string; slug: string }[];
  instructor: { id: string; name: string; headline?: string; bio?: string; expertise?: string; website?: string | null };
  sections: { id: string; title: string; description: string; lessons: PublicLesson[] }[];
  reviews: { id: string; rating: number; body: string; createdAt: string; user: { name: string } }[];
  updatedAt: string;
  viewer: { enrolled: boolean; progressPercent: number; completedAt: string | null; pendingOrderId: string | null; canManage: boolean } | null;
}

export interface Enrollment {
  id: string;
  progressPercent: number;
  completedLessons: number;
  completedAt: string | null;
  lastAccessedAt: string | null;
  createdAt: string;
  resumeLessonId: string | null;
  resumeLessonTitle: string | null;
  source: 'FREE' | 'PURCHASE' | 'ADMIN_GRANT';
  certificate: { verificationCode: string; revokedAt: string | null } | null;
  course: { id: string; slug: string; title: string; subtitle: string; status: CourseStatus; thumbnailUrl: string | null; instructor: { name: string }; primaryCategory: { name: string } | null; requiredLessons: number };
}

export interface PlayerLesson extends PublicLesson {
  completed: boolean;
  locked: boolean;
}
export interface Completion {
  lessons: { required: number; completed: number; remaining: { id: string; title: string }[] };
  quizzes: { required: number; passed: number; pending: { lessonId: string; title: string }[] };
  assignments: { required: number; passed: number; awaitingGrade: number; pending: { lessonId: string; title: string }[] };
  complete: boolean;
}
export interface Player {
  mode: 'learner' | 'preview';
  course: { id: string; slug: string; title: string; status: CourseStatus; progression: 'FLEXIBLE' | 'SEQUENTIAL'; certificateEnabled: boolean; instructorName: string };
  enrollment: { id: string; progressPercent: number; completedAt: string | null; resumeLessonId: string | null; resumePositionSeconds: number } | null;
  resumeLessonId: string | null;
  sections: { id: string; title: string; description: string; lessons: PlayerLesson[] }[];
  completion: Completion | null;
  certificate: { id: string; verificationCode: string; revokedAt: string | null } | null;
}

export interface AttemptSummary {
  id: string;
  attemptNumber: number;
  status: 'IN_PROGRESS' | 'SUBMITTED';
  scorePercent: number;
  passed: boolean;
  startedAt: string;
  submittedAt: string | null;
  expiresAt: string | null;
}
export interface FileRef {
  id: string;
  fileName: string;
  sizeBytes: number;
  contentType?: string;
}
export interface Submission {
  id: string;
  body: string;
  status: 'SUBMITTED' | 'REVISION_REQUESTED' | 'GRADED';
  revision: number;
  points: number | null;
  passed: boolean | null;
  feedback: string | null;
  submittedAt: string;
  gradedAt: string | null;
  files: { asset: FileRef }[];
  gradedBy: { name: string } | null;
}
export interface LessonContent {
  lesson: { id: string; title: string; type: LessonType; content: string; youtubeVideoId: string | null; videoTitle: string | null; durationMinutes: number; isRequired: boolean };
  resources: { id: string; title: string; kind: 'FILE' | 'LINK'; url: string | null; asset: { fileName: string; sizeBytes: number; contentType: string } | null }[];
  progress: { positionSeconds: number; completedAt: string | null };
  quiz: { id: string; instructions: string; passPercent: number; maxAttempts: number | null; timeLimitMinutes: number | null; questionCount: number; totalPoints: number; attempts: AttemptSummary[] } | null;
  assignment: { id: string; kind: 'ASSIGNMENT' | 'PROJECT'; instructions: string; rubric: string; maxPoints: number; passPoints: number; allowText: boolean; allowFiles: boolean; submission: Submission | null } | null;
  previousLessonId: string | null;
  nextLessonId: string | null;
  mode: 'learner' | 'preview';
}

export interface QuizQuestionForLearner {
  id: string;
  type: QuestionType;
  prompt: string;
  points: number;
  options: { id: string; text: string }[];
}
export interface ReviewedQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  points: number;
  pointsAwarded: number;
  isCorrect: boolean;
  selectedOptionIds: string[];
  textAnswer: string | null;
  explanation: string;
  acceptedAnswers: string[];
  options: { id: string; text: string; isCorrect?: boolean }[];
}
export interface AttemptView {
  attempt: AttemptSummary & { quizId: string; scorePoints: number; maxPoints: number; quiz?: { passPercent: number; maxAttempts: number | null; revealAnswers: boolean } };
  questions: QuizQuestionForLearner[] | null;
  /** Present on submitted attempts: whether the answer key is included in `review`. */
  answerKey?: 'shown' | 'after-finish' | 'never';
  review: ReviewedQuestion[] | null;
}

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface Certificate {
  id: string;
  verificationCode: string;
  courseTitle: string;
  instructorName: string;
  recipientName: string;
  issuedAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
  showRecipientName: boolean;
  course: { slug: string };
}

export interface Order {
  id: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
  currency: string;
  totalMinor: number;
  paidAt: string | null;
  createdAt: string;
  items: { id: string; title: string; priceMinor: number; course: { id: string; slug: string; title: string } }[];
  /** Set when the order pays a training-program fee (then it has no items). */
  registration: { id: string; balanceMinor: number | null; program: { name: string } } | null;
  /** The office receipt a paid fee order created. */
  receipt: { id: string; receiptNo: string } | null;
  payments: {
    id: string;
    txRef: string;
    status: 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'REFUNDED';
    amountMinor: number;
    method: string | null;
    failureReason: string | null;
    createdAt: string;
    checkoutUrl: string | null;
    refunds: { id: string; status: string; amountMinor: number; reason: string; decisionNote: string | null; createdAt: string }[];
  }[];
}

export interface PublicSettings {
  'platform.supportEmail': string;
  'registration.minimumAge': number;
  'registration.instructorApplicationsOpen': boolean;
  'commerce.minCoursePriceMinor': number;
  'commerce.maxCoursePriceMinor': number;
  'commerce.refundWindowDays': number;
  'certificates.issuerName': string;
  currency: 'ETB';
  paymentsAvailable: boolean;
  /** Sign-up and password reset by SMS code are available. */
  phoneSignIn: boolean;
}

export interface LearningPathSummary {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  outcomes: string[];
  category: { name: string; slug: string } | null;
  educationLevel: { name: string } | null;
  courses: PathCourse[];
  courseCount?: number;
  totalPriceMinor: number;
}
export interface PathCourse {
  position: number;
  isRequired: boolean;
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  status: CourseStatus;
  priceMinor: number;
  difficulty: Difficulty;
  thumbnailUrl: string | null;
  lessonCount: number;
  instructor: { name: string };
  viewer?: { progressPercent: number; completedAt: string | null } | null;
}
