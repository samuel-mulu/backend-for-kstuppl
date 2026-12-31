'use client';

import { use } from 'react';
import { ClassPage } from '@/features/classes/class-detail';

export default function TeacherClassPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ClassPage id={id} back={{ href: '/instructor/classes', label: 'My classes' }} />;
}
