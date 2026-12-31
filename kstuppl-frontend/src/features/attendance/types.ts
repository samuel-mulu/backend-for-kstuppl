export type AttendanceStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
export const ATTENDANCE: AttendanceStatus[] = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];
export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = { PRESENT: 'Present', LATE: 'Late', ABSENT: 'Absent', EXCUSED: 'Excused' };
export const ATTENDANCE_LETTER: Record<AttendanceStatus, string> = { PRESENT: 'P', LATE: 'L', ABSENT: 'A', EXCUSED: 'E' };
export const ATTENDANCE_TONE = { PRESENT: 'success', LATE: 'warning', ABSENT: 'danger', EXCUSED: 'info' } as const;

export interface Summary {
  present: number;
  late: number;
  absent: number;
  excused: number;
  /** Present or late, out of sessions that count (excused ones do not). */
  rate: number | null;
}

export interface RosterRow {
  registrationId: string;
  studentNo: string;
  fullName: string;
  inClass: boolean;
  status: AttendanceStatus | null;
  note: string | null;
  markedAt: string | null;
  markedBy: string | null;
  /** The student checked in themselves and nobody has changed the line since. */
  self: boolean;
  checkInAt: string | null;
  checkOutAt: string | null;
}

export interface SessionAttendance {
  session: { id: string; classId: string; className: string; date: string; startTime: string; endTime: string; status: 'SCHEDULED' | 'CANCELLED' | 'DONE'; topic: string | null };
  canEdit: boolean;
  reason: string | null;
  editableUntil: string | null;
  taken: boolean;
  /** Students who checked in from their phone. */
  checkedIn: number;
  students: RosterRow[];
}

export interface ClassAttendance {
  from: string;
  to: string;
  sessions: { id: string; date: string; startTime: string; topic: string | null }[];
  students: { registrationId: string; studentId: string; studentNo: string; fullName: string; inClass: boolean; marks: Record<string, AttendanceStatus>; summary: Summary }[];
  summary: Summary;
}

export interface StudentAttendance {
  summary: Summary;
  classes: { classId: string; className: string; program: string; summary: Summary }[];
  recent: { date: string; startTime: string; className: string; topic: string | null; status: AttendanceStatus; note: string | null; checkInAt: string | null; checkOutAt: string | null }[];
}

export interface ReportRow extends Summary {
  key: string;
  studentId: string;
  studentNo: string;
  fullName: string;
  phone: string | null;
  classId: string;
  className: string;
  program: string;
  branch: string;
  teacher: string;
}
