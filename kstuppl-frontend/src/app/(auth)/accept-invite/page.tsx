import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SetPasswordForm } from '../set-password-form';

export const metadata: Metadata = { title: 'Activate your account', robots: { index: false } };

export default function AcceptInvitePage() {
  return (
    <Suspense>
      <SetPasswordForm mode="invite" />
    </Suspense>
  );
}
