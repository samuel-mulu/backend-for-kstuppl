import { BadgeCheck, ShieldAlert, ShieldX } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LogoMark } from '@/components/brand/logo';
import { TiletBand } from '@/components/brand/tilet';
import { serverApi } from '@/lib/api/client';
import { formatDate } from '@/lib/utils/format';
import { VerifyForm } from '../verify-form';

export const metadata: Metadata = { title: 'Certificate verification', robots: { index: false, follow: false } };

type Result =
  | { valid: false; code: string; status?: undefined }
  | { valid: boolean; code: string; status: 'VALID' | 'REVOKED'; recipientName: string; courseTitle: string; courseSlug: string | null; instructorName: string; issuer: string; issuedAt: string; revokedAt: string | null };

export default async function VerifyCodePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  let result: Result | null = null;
  try {
    result = await serverApi.get<Result>(`certificates/verify/${encodeURIComponent(code.toUpperCase())}`, undefined, 0);
  } catch {
    result = null;
  }

  return (
    <div className="container-page max-w-3xl py-14">
      {!result ? (
        <Outcome icon={<ShieldAlert className="size-8 text-warning" />} title="Verification is temporarily unavailable" body="We could not reach the verification service. Please try again in a few minutes." />
      ) : !result.status ? (
        <Outcome icon={<ShieldX className="size-8 text-danger" />} title="No certificate matches this code" body={`We could not find a certificate with the code ${result.code}. Check the code for typing mistakes and try again.`} />
      ) : (
        <article className="border border-line bg-white">
          <div className={result.status === 'VALID' ? 'bg-evergreen px-8 py-6 text-white' : 'bg-[#7f1d1d] px-8 py-6 text-white'}>
            <div className="flex items-center gap-3">
              {result.status === 'VALID' ? <BadgeCheck className="size-8 text-gold" aria-hidden /> : <ShieldX className="size-8" aria-hidden />}
              <div>
                <p className="font-sans text-[12px] font-semibold uppercase tracking-[0.16em] text-gold">{result.status === 'VALID' ? 'Verified certificate' : 'Revoked certificate'}</p>
                <h1 className="text-[24px] font-extrabold text-white">{result.status === 'VALID' ? 'This certificate is genuine' : 'This certificate is no longer valid'}</h1>
              </div>
            </div>
          </div>
          <TiletBand />
          <dl className="grid gap-6 p-8 sm:grid-cols-2">
            <Item label="Awarded to" value={result.recipientName} />
            <Item label="Course" value={result.courseSlug ? <Link href={`/courses/${result.courseSlug}`}>{result.courseTitle}</Link> : result.courseTitle} />
            <Item label="Instructor" value={result.instructorName} />
            <Item label="Issued by" value={result.issuer} />
            <Item label="Date of issue" value={formatDate(result.issuedAt)} />
            <Item label="Verification code" value={<span className="font-mono">{result.code}</span>} />
            {result.revokedAt && <Item label="Revoked on" value={formatDate(result.revokedAt)} />}
          </dl>
          <div className="flex items-center gap-3 border-t border-line px-8 py-5 text-[13px] text-muted">
            <LogoMark className="size-6" /> Certificates recognise completion of a PERFECT KSTUPPL course and are not accredited academic degrees.
          </div>
        </article>
      )}
      <div className="mt-12">
        <h2 className="text-[17px] font-bold">Check another code</h2>
        <VerifyForm />
      </div>
    </div>
  );
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[12px] font-semibold uppercase tracking-[0.1em] text-muted">{label}</dt>
      <dd className="mt-1 font-serif text-[19px] text-ink">{value}</dd>
    </div>
  );
}

function Outcome({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="border border-line bg-white p-8">
      {icon}
      <h1 className="mt-4 text-[26px] font-extrabold">{title}</h1>
      <p className="mt-2 text-[16px] text-muted">{body}</p>
    </div>
  );
}
