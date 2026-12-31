'use client';

import { useTranslations } from 'next-intl';
import { PageHeader } from '@/components/ui/display';
import { ClassCheckIn } from '@/features/attendance/class-check-in';
import { MyAttendance } from '@/features/attendance/student-attendance';

/** The student's attendance: check in and out of today's classes, and the history of every class. */
export default function Attendance() {
  const t = useTranslations('training.attendance');
  return (
    <>
      <PageHeader title={t('pageTitle')} description={t('pageLead')} />
      <div className="space-y-10">
        <ClassCheckIn showEmpty />
        <MyAttendance />
      </div>
    </>
  );
}
