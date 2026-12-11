'use client';

import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { Checkbox, Field, Input, Radio } from '@/components/ui/form';
import { Notice } from '@/components/ui/display';
import { api } from '@/lib/api/client';
import type { PublicSettings } from '@/lib/api/types';
import { etbToMinor, minorToEtb, money } from '@/lib/utils/format';
import type { ManagedCourse } from '../types';
import { StepFrame } from './step-frame';
import { useCourseDraft } from './use-draft';

export function PricingStep({ course, editable, onNext }: { course: ManagedCourse; editable: boolean; onNext: () => void }) {
  const settings = useQuery({ queryKey: ['settings', 'public'], queryFn: () => api.get<PublicSettings>('settings/public'), staleTime: 10 * 60_000 });
  const pick = useCallback((c: ManagedCourse) => ({ paid: c.priceMinor > 0, price: c.priceMinor > 0 ? minorToEtb(c.priceMinor) : '', certificateEnabled: c.certificateEnabled }), []);
  const d = useCourseDraft(course, pick, (v) => ({ priceMinor: v.paid ? etbToMinor(v.price || 0) : 0, certificateEnabled: v.certificateEnabled }));
  const min = settings.data?.['commerce.minCoursePriceMinor'] ?? 0;
  const max = settings.data?.['commerce.maxCoursePriceMinor'] ?? 0;
  const priceMinor = etbToMinor(d.draft.price || 0);
  const outOfRange = d.draft.paid && settings.data && (priceMinor < min || priceMinor > max);

  return (
    <StepFrame
      title="Pricing and certificate"
      description="Courses are free or sold with a one-time payment in Ethiopian birr."
      editable={editable}
      dirty={d.dirty}
      saving={d.saving}
      error={d.error ?? (outOfRange ? `Paid courses must cost between ${money(min)} and ${money(max)}.` : null)}
      onSave={outOfRange ? undefined : d.save}
      onNext={onNext}
    >
      <fieldset className="space-y-3">
        <legend className="mb-2 text-[14px] font-semibold">Price</legend>
        <Radio name="price" label="Free" description="Any registered learner can enroll." checked={!d.draft.paid} onChange={() => d.set('paid', false)} />
        <Radio name="price" label="Paid" description={settings.data ? `Between ${money(min)} and ${money(max)}, set by the platform.` : 'One-time payment.'} checked={d.draft.paid} onChange={() => d.set('paid', true)} />
      </fieldset>
      {d.draft.paid && (
        <Field label="Price in ETB" error={outOfRange ? `Enter an amount between ${minorToEtb(min)} and ${minorToEtb(max)}` : undefined}>
          {(p) => (
            <div className="flex max-w-xs items-center">
              <Input {...p} type="number" inputMode="decimal" min={min / 100} max={max / 100} step="0.01" value={d.draft.price} onChange={(e) => d.set('price', e.target.value)} className="rounded-r-none" />
              <span className="flex h-11 items-center border border-l-0 border-line-strong bg-paper px-3 text-[14px] font-semibold text-muted">ETB</span>
            </div>
          )}
        </Field>
      )}
      {d.draft.paid && settings.data && !settings.data.paymentsAvailable && (
        <Notice tone="gold" title="Online payments are not enabled yet">
          You can set a price now. Learners will be able to buy the course once the platform enables payments.
        </Notice>
      )}
      <Checkbox label="Award a certificate of completion" description="Issued automatically when a learner completes every required lesson, passes required quizzes and passes required assignments." checked={d.draft.certificateEnabled} onChange={(e) => d.set('certificateEnabled', e.target.checked)} />
    </StepFrame>
  );
}
