'use client';

import { Suspense } from 'react';
import { LoadingBlock } from '@/components/ui/display';
import { ChatPage } from '@/features/chat/chat-page';

export default function Chat() {
  // The open chat is in the address (?c=…), which needs a Suspense boundary.
  return (
    <Suspense fallback={<LoadingBlock rows={6} />}>
      <ChatPage area="instructor" />
    </Suspense>
  );
}
