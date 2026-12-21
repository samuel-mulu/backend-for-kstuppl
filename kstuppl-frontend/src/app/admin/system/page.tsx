'use client';

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card, CardHeader, ErrorState, LoadingBlock, PageHeader } from '@/components/ui/display';
import { api, errorMessage } from '@/lib/api/client';

interface SystemStatus {
  environment: string;
  database: { status: string; latencyMs: number };
  email: { transport: string; configured: boolean };
  sms: { transport: string; configured: boolean };
  storage: { driver: string; configured: boolean };
  payments: { provider: string; configured: boolean; webhookSecretConfigured: boolean; mode: string };
  youtube: { metadataApiConfigured: boolean };
  sessions: { active: number };
  accessTokenTtlSeconds: number;
  refreshTokenTtlDays: number;
}

function Check({ ok, label, detail }: { ok: boolean; label: string; detail: ReactNode }) {
  return (
    <li className="flex gap-3 px-5 py-4">
      {ok ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden /> : <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />}
      <div>
        <p className="font-semibold text-ink">
          {label} <span className={ok ? 'text-[13px] font-normal text-success' : 'text-[13px] font-normal text-warning'}>{ok ? 'Ready' : 'Needs attention'}</span>
        </p>
        <p className="text-[14px] text-muted">{detail}</p>
      </div>
    </li>
  );
}

export default function SystemPage() {
  const q = useQuery({ queryKey: ['admin-system'], queryFn: () => api.get<SystemStatus>('admin/system') });
  if (q.isLoading) return <LoadingBlock rows={6} />;
  if (q.error || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const s = q.data;

  return (
    <>
      <PageHeader eyebrow="System" title="System status" description={`Integration readiness for the ${s.environment} environment. Secrets are never shown here; they are set as server environment variables.`} />
      <Card className="max-w-3xl">
        <CardHeader title="Integrations" />
        <ul className="divide-y divide-line">
          <Check ok={s.database.status === 'ok'} label="Database" detail={`PostgreSQL responded in ${s.database.latencyMs} ms`} />
          <Check
            ok={s.payments.configured && s.payments.webhookSecretConfigured}
            label="Payments (Chapa)"
            detail={
              s.payments.configured
                ? `Credentials configured, ${s.payments.mode} mode.${s.payments.webhookSecretConfigured ? ' Webhook signatures are verified.' : ' Set CHAPA_WEBHOOK_SECRET so webhooks can be verified.'}`
                : 'Set CHAPA_SECRET_KEY and CHAPA_WEBHOOK_SECRET. Until then checkout stays closed and no payment is ever simulated.'
            }
          />
          <Check ok={s.email.configured} label="Email" detail={s.email.configured ? 'SMTP delivery is configured.' : `Transport is “${s.email.transport}”: ${s.email.transport === 'log' ? 'messages are written to the server log, not delivered' : 'messages are not delivered'}. Configure SMTP for verification, password reset and notifications.`} />
          <Check ok={s.sms.configured} label="SMS (Geez SMS)" detail={s.sms.configured ? 'Messages are delivered through Geez SMS.' : `Transport is “${s.sms.transport}”: ${s.sms.transport === 'log' ? 'messages are written to the server log, not delivered' : 'messages are not sent'}. Set SMS_TRANSPORT=geez and GEEZSMS_TOKEN to send them.`} />
          <Check ok={s.storage.configured} label="File storage" detail={s.storage.configured ? 'Cloudflare R2 is configured.' : `Using the “${s.storage.driver}” driver (server disk). Configure R2 for production durability and backups.`} />
          <Check ok={s.youtube.metadataApiConfigured} label="YouTube metadata" detail={s.youtube.metadataApiConfigured ? 'Video titles and durations are read from the YouTube Data API.' : 'Optional. Without YOUTUBE_API_KEY, links are checked through oEmbed and durations are entered by instructors.'} />
        </ul>
      </Card>
      <Card className="mt-6 max-w-3xl">
        <CardHeader title="Sessions" />
        <dl className="divide-y divide-line text-[14px]">
          <div className="flex justify-between px-5 py-3">
            <dt className="text-muted">Active sessions</dt>
            <dd className="tabular-nums">{s.sessions.active}</dd>
          </div>
          <div className="flex justify-between px-5 py-3">
            <dt className="text-muted">Access token lifetime</dt>
            <dd>{Math.round(s.accessTokenTtlSeconds / 60)} minutes</dd>
          </div>
          <div className="flex justify-between px-5 py-3">
            <dt className="text-muted">Refresh token lifetime</dt>
            <dd>{s.refreshTokenTtlDays} days</dd>
          </div>
        </dl>
      </Card>
    </>
  );
}
