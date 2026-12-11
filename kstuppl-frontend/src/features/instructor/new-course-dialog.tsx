'use client';

import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, FormError, Input } from '@/components/ui/form';
import { api, errorMessage } from '@/lib/api/client';

export function NewCourseDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const create = useMutation({
    mutationFn: () => api.post<{ id: string }>('instructor/courses', { title: title.trim() }),
    onSuccess: (c) => router.push(`/instructor/courses/${c.id}`),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Start a new course"
      description="Give it a working title. You can change it until the course is first published."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button loading={create.isPending} disabled={title.trim().length < 5} onClick={() => create.mutate()}>
            Create draft
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim().length >= 5) create.mutate();
        }}
        className="space-y-4"
      >
        <Field label="Course title" hint="At least 5 characters. For example: Grade 10 Chemistry — Atomic Structure">
          {(p) => <Input {...p} autoFocus maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        <FormError message={create.error ? errorMessage(create.error) : null} />
      </form>
    </Dialog>
  );
}
