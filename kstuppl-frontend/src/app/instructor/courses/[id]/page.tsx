'use client';

import { use } from 'react';
import { CourseBuilder } from '@/features/instructor/builder/course-builder';

export default function CourseBuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <CourseBuilder courseId={id} />;
}
