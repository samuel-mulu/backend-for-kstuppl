import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Player } from '@/features/player/player';

export const metadata: Metadata = { title: 'Learning', robots: { index: false } };

export default async function LearnPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <Suspense>
      <Player slug={slug} />
    </Suspense>
  );
}
