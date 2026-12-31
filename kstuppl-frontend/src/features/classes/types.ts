export type LearningMode = 'IN_PERSON' | 'ONLINE' | 'HYBRID';
export type SessionStatus = 'SCHEDULED' | 'CANCELLED' | 'DONE';

export const MODE_LABEL: Record<LearningMode, string> = { IN_PERSON: 'In person', ONLINE: 'Online', HYBRID: 'In person + online' };
export const WEEKDAY_LABEL = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const WEEKDAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface Named {
  id: string;
  name: string;
}

export interface Room extends Named {
  branchId: string;
  capacity: number | null;
  isActive: boolean;
  branch?: Named;
  used?: boolean;
}

export interface Slot {
  id: string;
  weekday: number;
  startTime: string;
  endTime: string;
  title: string | null;
  roomId: string | null;
}

export interface ClassRow {
  id: string;
  name: string;
  mode: LearningMode;
  meetingUrl: string | null;
  startsOn: string;
  endsOn: string | null;
  isActive: boolean;
  notes: string | null;
  programId: string;
  branchId: string;
  teacherId: string;
  roomId: string | null;
  program: Named;
  branch: Named;
  teacher: Named;
  room: Named | null;
  slots: Slot[];
  students: number;
}

export interface ClassMember {
  registrationId: string;
  status: 'PENDING' | 'ACTIVE' | 'ON_BREAK' | 'COMPLETED' | 'CANCELLED';
  studentId: string;
  studentNo: string;
  fullName: string;
  phone: string | null;
  hasAccount: boolean;
}

export interface ClassDetail extends ClassRow {
  canManage: boolean;
  members: ClassMember[];
}

/** One meeting in a week view: from the weekly pattern, or a real (changed or extra) session. */
export interface Occurrence {
  sessionId: string | null;
  slotId: string | null;
  classId: string;
  className: string;
  program: Named;
  branch: Named;
  teacher: Named;
  mode: LearningMode;
  meetingUrl: string | null;
  room: Named | null;
  date: string;
  startTime: string;
  endTime: string;
  title: string | null;
  note: string | null;
  status: SessionStatus;
  moved: boolean;
  extra: boolean;
}

export interface Week {
  from: string;
  to: string;
  items: Occurrence[];
}

export interface ClassOptions {
  teachers: (Named & { phone: string | null; email: string | null })[];
  rooms: Room[];
  branchId: string | null;
}
