'use client';

import { useCallback } from 'react';
import { Field, Input, Textarea } from '@/components/ui/form';
import { ListEditor } from '@/components/ui/list-editor';
import { MarkdownEditor } from '@/components/ui/markdown';
import type { ManagedCourse } from '../types';
import { StepFrame } from './step-frame';
import { useCourseDraft } from './use-draft';

export function BasicsStep({ course, editable, onNext }: { course: ManagedCourse; editable: boolean; onNext: () => void }) {
  const pick = useCallback(
    (c: ManagedCourse) => ({ title: c.title, subtitle: c.subtitle, description: c.description, outcomes: c.outcomes, requirements: c.requirements, audience: c.audience }),
    [],
  );
  const d = useCourseDraft(course, pick, (v) => ({ ...v, outcomes: v.outcomes.map((o) => o.trim()).filter(Boolean), requirements: v.requirements.map((o) => o.trim()).filter(Boolean) }));
  const issue = (field: string) => course.readiness.find((r) => r.field === field)?.message;
  const descLength = d.draft.description.trim().length;

  return (
    <StepFrame title="Basic information" description="Tell learners what the course is about and what they will be able to do afterwards." editable={editable} dirty={d.dirty} saving={d.saving} error={d.error} onSave={d.save} onNext={onNext}>
      <Field label="Course title" error={issue('title')} hint={course.publishedAt ? 'The web address stays the same after first publication.' : undefined}>
        {(p) => <Input {...p} maxLength={160} value={d.draft.title} onChange={(e) => d.set('title', e.target.value)} />}
      </Field>
      <Field label="Subtitle" optional hint="One sentence that appears under the title in the catalogue.">
        {(p) => <Input {...p} maxLength={240} value={d.draft.subtitle} onChange={(e) => d.set('subtitle', e.target.value)} />}
      </Field>
      <Field label="Course description" error={issue('description')} hint={`${descLength} characters · at least 100 required`}>
        {(p) => <MarkdownEditor id={p.id} describedBy={p['aria-describedby']} invalid={p['aria-invalid']} value={d.draft.description} onChange={(v) => d.set('description', v)} rows={12} maxLength={20_000} placeholder="Explain what the course covers, how it is taught and how learners will be assessed." />}
      </Field>
      <div>
        <p className="mb-1.5 text-[14px] font-semibold">Learning outcomes</p>
        <p className="mb-3 text-[13px] text-muted">At least two. Start each with a verb: “Solve linear equations…”, “Prepare a cash-flow statement…”.</p>
        {issue('outcomes') && <p className="mb-2 text-[13px] font-medium text-danger">{issue('outcomes')}</p>}
        <ListEditor label="Outcome" value={d.draft.outcomes} onChange={(v) => d.set('outcomes', v)} placeholder="Learners will be able to…" />
      </div>
      <div>
        <p className="mb-1.5 text-[14px] font-semibold">
          Requirements <span className="font-normal text-muted">(optional)</span>
        </p>
        <p className="mb-3 text-[13px] text-muted">Knowledge, tools or materials learners need before starting.</p>
        <ListEditor label="Requirement" value={d.draft.requirements} onChange={(v) => d.set('requirements', v)} placeholder="For example: A scientific calculator" />
      </div>
      <Field label="Who this course is for" optional>
        {(p) => <Textarea {...p} rows={3} maxLength={1000} value={d.draft.audience} onChange={(e) => d.set('audience', e.target.value)} />}
      </Field>
    </StepFrame>
  );
}
