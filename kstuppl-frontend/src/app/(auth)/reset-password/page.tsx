import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SetPasswordForm } from '../set-password-form';

export const metadata: Metadata = { title: 'Reset password', robots: { index: false } };

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <SetPasswordForm mode="reset" />
    </Suspense>
  );
}
