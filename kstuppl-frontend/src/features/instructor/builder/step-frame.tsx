'use client';

import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/form';

/** Frame for a builder step: heading, body and a save / continue footer. */
export function StepFrame({
  title,
  description,
  children,
  editable,
  dirty,
  saving,
  error,
  onSave,
  onNext,
  nextLabel = 'Save and continue',
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  editable: boolean;
  dirty?: boolean;
  saving?: boolean;
  error?: string | null;
  onSave?: () => Promise<unknown> | void;
  onNext?: () => void;
  nextLabel?: string;
}) {
  return (
    <section className="border border-line bg-white">
      <header className="border-b border-line px-6 py-5">
        <h2 className="text-[20px] font-bold">{title}</h2>
        {description && <p className="mt-1 text-[14.5px] text-muted">{description}</p>}
      </header>
      <fieldset disabled={!editable} className="space-y-6 px-6 py-6 disabled:opacity-80">
        {children}
      </fieldset>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper px-6 py-4">
        <div className="min-w-0 flex-1">
          <FormError message={error} />
          {!error && dirty && <p className="text-[13px] text-warning">You have unsaved changes.</p>}
        </div>
        <div className="flex gap-2">
          {editable && onSave && (
            <Button variant="secondary" loading={saving} disabled={!dirty} onClick={() => void onSave()}>
              Save draft
            </Button>
          )}
          {onNext && (
            <Button
              loading={saving}
              onClick={async () => {
                if (editable && dirty && onSave) {
                  try {
                    await onSave();
                  } catch {
                    return;
                  }
                }
                onNext();
              }}
            >
              {editable && dirty ? nextLabel : 'Continue'}
            </Button>
          )}
        </div>
      </footer>
    </section>
  );
}
