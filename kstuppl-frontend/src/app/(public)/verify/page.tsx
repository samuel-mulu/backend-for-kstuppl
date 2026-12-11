import type { Metadata } from 'next';
import { VerifyForm } from './verify-form';

export const metadata: Metadata = { title: 'Verify a certificate', description: 'Confirm that a PERFECT KSTUPPL certificate is genuine.' };

export default function VerifyPage() {
  return (
    <div className="container-page max-w-3xl py-16">
      <p className="eyebrow">Certificate verification</p>
      <h1 className="mt-2 text-[34px] font-extrabold">Check a certificate</h1>
      <p className="mt-3 text-[17px] text-muted">Enter the verification code printed on the certificate, for example KST-ABCD-EFGH-JKLM. You can also scan the QR code on the certificate.</p>
      <VerifyForm />
      <div className="mt-12 border-t border-line pt-8 text-[15px] text-muted">
        <h2 className="text-[17px] font-bold text-ink">What verification shows</h2>
        <p className="mt-2">
          A valid result confirms that PERFECT KSTUPPL issued the certificate for the named course and that it has not been revoked. Learners choose whether their full name is shown; otherwise only initials appear. Certificates
          recognise course completion and are not accredited academic degrees.
        </p>
      </div>
    </div>
  );
}
