'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Award, Download, ExternalLink, Share2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { Checkbox } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { useMyCertificates } from '@/features/learner/queries';
import { api, errorMessage } from '@/lib/api/client';
import { downloadProtected } from '@/lib/api/download';
import type { Certificate } from '@/lib/api/types';
import { formatDate } from '@/lib/utils/format';

export default function CertificatesPage() {
  const q = useMyCertificates();
  return (
    <>
      <PageHeader eyebrow="My learning" title="Certificates" description="Certificates are issued automatically when you complete every requirement of a course that offers one." />
      {q.isLoading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : q.data?.length ? (
        <ul className="grid gap-5 lg:grid-cols-2">
          {q.data.map((c) => (
            <CertificateCard key={c.id} c={c} />
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<Award className="size-6" />}
          title="No certificates yet"
          description="Complete a course to earn its certificate. Your course page shows what remains."
          action={
            <Button asChild>
              <Link href="/learning/courses">Go to my courses</Link>
            </Button>
          }
        />
      )}
    </>
  );
}

/**
 * LinkedIn's "Add licence or certification" form, pre-filled. The credential URL is the public
 * verification page, so anyone viewing the profile can confirm the certificate.
 */
function linkedInAddUrl(c: Certificate) {
  const issued = new Date(c.issuedAt);
  const params = new URLSearchParams({
    startTask: 'CERTIFICATION_NAME',
    name: c.courseTitle,
    organizationName: 'PERFECT KSTUPPL',
    issueYear: String(issued.getFullYear()),
    issueMonth: String(issued.getMonth() + 1),
    certUrl: `${window.location.origin}/verify/${c.verificationCode}`,
    certId: c.verificationCode,
  });
  return `https://www.linkedin.com/profile/add?${params}`;
}

function CertificateCard({ c }: { c: Certificate }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [downloading, setDownloading] = useState(false);
  const visibility = useMutation({
    mutationFn: (show: boolean) => api.patch(`me/certificates/${c.id}`, { showRecipientName: show }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['certificates'] }),
    onError: (e) => toast.error('Could not update the setting', errorMessage(e)),
  });
  return (
    <li className="flex flex-col border border-line bg-white">
      <div className="border-b-[3px] border-gold bg-evergreen px-6 py-5 text-white">
        <p className="font-sans text-[11px] font-semibold uppercase tracking-[0.16em] text-gold">Certificate of completion</p>
        <h2 className="mt-1 font-serif text-[21px] leading-snug text-white">{c.courseTitle}</h2>
      </div>
      <div className="flex flex-1 flex-col p-6">
        <dl className="grid grid-cols-2 gap-4 text-[14px]">
          <div>
            <dt className="text-muted">Issued</dt>
            <dd className="font-semibold">{formatDate(c.issuedAt)}</dd>
          </div>
          <div>
            <dt className="text-muted">Instructor</dt>
            <dd className="font-semibold">{c.instructorName}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-muted">Verification code</dt>
            <dd className="font-mono font-semibold">{c.verificationCode}</dd>
          </div>
        </dl>
        {c.revokedAt ? (
          <div className="mt-5">
            <Badge tone="danger">Revoked {formatDate(c.revokedAt)}</Badge>
            {c.revokedReason && <p className="mt-2 text-[14px] text-muted">{c.revokedReason}</p>}
          </div>
        ) : (
          <>
            <Checkbox
              className="mt-5"
              checked={c.showRecipientName}
              disabled={visibility.isPending}
              onChange={(e) => visibility.mutate(e.target.checked)}
              label="Show my full name on the public verification page"
              description="When off, verification shows only your initials."
            />
            <div className="mt-auto flex flex-wrap gap-2 pt-6">
              <Button
                size="sm"
                loading={downloading}
                onClick={async () => {
                  setDownloading(true);
                  try {
                    await downloadProtected(`certificates/${c.id}/pdf`, `${c.verificationCode}.pdf`);
                  } catch (e) {
                    toast.error('Download failed', errorMessage(e));
                  } finally {
                    setDownloading(false);
                  }
                }}
              >
                <Download /> Download PDF
              </Button>
              <Button asChild size="sm" variant="secondary">
                <Link href={`/verify/${c.verificationCode}`} target="_blank">
                  <ExternalLink /> Public verification
                </Link>
              </Button>
              <Button asChild size="sm" variant="secondary">
                <a href={linkedInAddUrl(c)} target="_blank" rel="noopener noreferrer">
                  <Share2 /> Add to LinkedIn
                </a>
              </Button>
            </div>
          </>
        )}
      </div>
    </li>
  );
}
