'use client';

import { use } from 'react';
import { ClassPage } from '@/features/classes/class-detail';

export default function AdminClassPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ClassPage id={id} back={{ href: '/admin/classes', label: 'All classes' }} />;
}
