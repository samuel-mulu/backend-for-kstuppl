'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Textarea } from '@/components/ui/form';

const schema = z.object({
  headline: z.string().trim().min(5, 'Write a short professional headline').max(160),
  bio: z.string().trim().min(50, 'Tell learners about your background in at least 50 characters').max(4000),
  expertise: z.string().trim().min(3, 'List your main subjects or skills').max(500),
  website: z.union([z.literal(''), z.string().trim().url('Enter a full address starting with https://').max(300)]),
});
export type InstructorProfileValues = z.infer<typeof schema>;

export function InstructorProfileForm({
  initial,
  submitLabel,
  loading,
  error,
  onSubmit,
}: {
  initial?: Partial<InstructorProfileValues>;
  submitLabel: string;
  loading?: boolean;
  error?: string | null;
  onSubmit: (values: { headline: string; bio: string; expertise: string; website: string | null }) => void;
}) {
  const form = useForm<InstructorProfileValues>({ resolver: zodResolver(schema), defaultValues: { headline: '', bio: '', expertise: '', website: '', ...initial } });
  const { errors } = form.formState;
  return (
    <form onSubmit={form.handleSubmit((v) => onSubmit({ ...v, website: v.website || null }))} className="space-y-5" noValidate>
      <FormError message={error} />
      <Field label="Professional headline" error={errors.headline?.message} hint="For example: Mathematics teacher, 12 years in secondary schools">
        {(p) => <Input {...p} maxLength={160} {...form.register('headline')} />}
      </Field>
      <Field label="Subjects and expertise" error={errors.expertise?.message} hint="For example: Grade 9–12 mathematics, national exam preparation">
        {(p) => <Input {...p} maxLength={500} {...form.register('expertise')} />}
      </Field>
      <Field label="About you" error={errors.bio?.message} hint="Your qualifications and teaching experience. Shown on your course pages.">
        {(p) => <Textarea {...p} rows={7} maxLength={4000} {...form.register('bio')} />}
      </Field>
      <Field label="Website or professional profile" optional error={errors.website?.message}>
        {(p) => <Input {...p} type="url" placeholder="https://" {...form.register('website')} />}
      </Field>
      <Button type="submit" loading={loading}>
        {submitLabel}
      </Button>
    </form>
  );
}
