'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSyncedState } from '@/lib/hooks/use-synced-state';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, FormError, Textarea } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import { cn } from '@/lib/utils/format';

interface MyReview {
  id: string;
  rating: number;
  body: string;
  status: string;
}

export function ReviewDialog({ open, onOpenChange, courseId }: { open: boolean; onOpenChange: (o: boolean) => void; courseId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const existing = useQuery({ queryKey: ['my-review', courseId], queryFn: () => api.get<MyReview | null>(`courses/${courseId}/my-review`), enabled: open });
  const [hover, setHover] = useState(0);
  const [draft, setDraft] = useSyncedState(useMemo(() => ({ rating: existing.data?.rating ?? 0, body: existing.data?.body ?? '' }), [existing.data]));
  const { rating, body } = draft;
  const setRating = (r: number) => setDraft((d) => ({ ...d, rating: r }));
  const setBody = (b: string) => setDraft((d) => ({ ...d, body: b }));
  const save = useMutation({
    mutationFn: () => api.put(`courses/${courseId}/review`, { rating, body: body.trim() }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['my-review', courseId] });
      onOpenChange(false);
      toast.success('Thank you for your review');
    },
  });
  const labels = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={existing.data ? 'Update your review' : 'Rate this course'}
      description="Your first name, rating and comment appear on the course page after moderation checks."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button loading={save.isPending} disabled={!rating} onClick={() => save.mutate()}>
            Submit review
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <fieldset>
          <legend className="mb-2 text-[14px] font-semibold">Your rating</legend>
          <div className="flex items-center gap-1" onMouseLeave={() => setHover(0)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" aria-label={`${n} star${n > 1 ? 's' : ''} — ${labels[n]}`} aria-pressed={rating === n} onMouseEnter={() => setHover(n)} onClick={() => setRating(n)} className="p-1">
                <Star className={cn('size-7', n <= (hover || rating) ? 'fill-gold text-gold' : 'text-line-strong')} />
              </button>
            ))}
            <span className="ml-2 text-[14px] text-muted">{labels[hover || rating]}</span>
          </div>
        </fieldset>
        <Field label="Comment" optional>
          {(p) => <Textarea {...p} rows={4} maxLength={3000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What did you find most useful? What could be better?" />}
        </Field>
        <FormError message={save.error ? errorMessage(save.error) : null} />
      </div>
    </Dialog>
  );
}
