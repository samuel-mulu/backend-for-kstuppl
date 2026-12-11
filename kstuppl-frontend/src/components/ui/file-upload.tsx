'use client';

import { FileUp, Loader2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { errorMessage, uploadFile } from '@/lib/api/client';
import { cn, fileSize } from '@/lib/utils/format';

export interface UploadedFile {
  id: string;
  fileName: string;
  sizeBytes: number;
}

/** Drop zone that uploads through signed URLs and reports validated assets. */
export function FileUpload({
  purpose,
  accept,
  hint,
  multiple,
  onUploaded,
  disabled,
  className,
}: {
  purpose: 'COURSE_THUMBNAIL' | 'LESSON_RESOURCE' | 'SUBMISSION_ATTACHMENT';
  accept?: string;
  hint?: string;
  multiple?: boolean;
  onUploaded: (file: UploadedFile) => void;
  disabled?: boolean;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<{ name: string; percent: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  async function handle(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    for (const file of Array.from(files).slice(0, multiple ? 5 : 1)) {
      setBusy({ name: file.name, percent: 0 });
      try {
        const asset = await uploadFile(file, purpose, (percent) => setBusy({ name: file.name, percent }));
        onUploaded({ id: asset.id, fileName: asset.fileName, sizeBytes: asset.sizeBytes });
      } catch (err) {
        setError(`${file.name}: ${errorMessage(err)}`);
      }
    }
    setBusy(null);
    if (input.current) input.current.value = '';
  }

  return (
    <div className={className}>
      <button
        type="button"
        disabled={disabled || Boolean(busy)}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void handle(e.dataTransfer.files);
        }}
        className={cn(
          'flex w-full flex-col items-center gap-2 border border-dashed border-line-strong bg-paper px-4 py-6 text-center transition-colors hover:border-jade disabled:cursor-not-allowed disabled:opacity-60',
          over && 'border-jade bg-jade-50',
        )}
      >
        {busy ? <Loader2 className="size-6 animate-spin text-jade" aria-hidden /> : <FileUp className="size-6 text-jade" aria-hidden />}
        <span className="text-[14px] font-semibold text-ink">{busy ? `Uploading ${busy.name} — ${busy.percent}%` : 'Choose a file or drop it here'}</span>
        {hint && <span className="text-[13px] text-muted">{hint}</span>}
      </button>
      <input ref={input} type="file" className="sr-only" accept={accept} multiple={multiple} onChange={(e) => void handle(e.target.files)} tabIndex={-1} aria-hidden />
      {error && (
        <p className="mt-2 text-[13px] font-medium text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function FileChip({ file, onRemove, href }: { file: { fileName: string; sizeBytes: number }; onRemove?: () => void; href?: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-2 border border-line bg-white px-3 py-1.5 text-[13px]">
      {href ? (
        <a href={href} className="truncate font-medium text-jade hover:underline">
          {file.fileName}
        </a>
      ) : (
        <span className="truncate font-medium">{file.fileName}</span>
      )}
      <span className="shrink-0 text-muted">{fileSize(file.sizeBytes)}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} className="text-muted hover:text-danger" aria-label={`Remove ${file.fileName}`}>
          <X className="size-3.5" />
        </button>
      )}
    </span>
  );
}
