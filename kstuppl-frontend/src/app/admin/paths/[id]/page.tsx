'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, ExternalLink, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { use, useMemo } from 'react';
import { useSyncedState } from '@/lib/hooks/use-synced-state';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, ErrorState, LoadingBlock, Notice, PageHeader, StatusBadge } from '@/components/ui/display';
import { Checkbox, Field, FormError, Input, Select, Textarea } from '@/components/ui/form';
import { ListEditor } from '@/components/ui/list-editor';
import { SearchSelect } from '@/components/ui/search-select';
import { useToast } from '@/components/ui/toast';
import { api, ApiError, errorMessage } from '@/lib/api/client';
import type { CourseStatus, Taxonomy } from '@/lib/api/types';
import { COURSE_STATUS_LABEL, money } from '@/lib/utils/format';

interface PathCourse {
  id: string;
  title: string;
  status: CourseStatus;
  priceMinor: number;
  isRequired: boolean;
  instructor: { name: string };
}
interface PathDetail {
  id: string;
  title: string;
  slug: string;
  summary: string;
  description: string;
  outcomes: string[];
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  categoryId: string | null;
  educationLevelId: string | null;
  courses: PathCourse[];
  _count: { enrollments: number };
}

export default function PathEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const toast = useToast();
  const key = ['admin-path', id];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<PathDetail>(`admin/learning-paths/${id}`) });
  const tax = useQuery({ queryKey: ['taxonomy'], queryFn: () => api.get<Taxonomy>('taxonomy'), staleTime: 10 * 60_000 });

  const infoSource = useMemo(() => {
    if (!q.data) return null;
    const { title, summary, description, outcomes, categoryId, educationLevelId } = q.data;
    return { title, summary, description, outcomes, categoryId, educationLevelId };
  }, [q.data]);
  const [info, setInfo] = useSyncedState(infoSource);
  const [courses, setCourses] = useSyncedState<PathCourse[] | null>(q.data?.courses ?? null);

  const after = (msg: string) => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ['admin-paths'] });
    toast.success(msg);
  };
  const saveInfo = useMutation({ mutationFn: () => api.patch(`admin/learning-paths/${id}`, info), onSuccess: () => after('Path details saved') });
  const saveCourses = useMutation({
    mutationFn: () => api.put<PathDetail>(`admin/learning-paths/${id}/courses`, { courses: (courses ?? []).map((c) => ({ courseId: c.id, isRequired: c.isRequired })) }),
    onSuccess: (d) => {
      setCourses(d.courses);
      after('Course sequence saved');
    },
  });
  const setStatus = useMutation({
    mutationFn: (status: PathDetail['status']) => api.post(`admin/learning-paths/${id}/status`, { status }),
    onSuccess: (_d, s) => after(s === 'PUBLISHED' ? 'Path published' : s === 'ARCHIVED' ? 'Path archived' : 'Path returned to draft'),
    onError: (e) => toast.error('Status not changed', errorMessage(e)),
  });

  if (q.isLoading || !info || !courses) return q.error ? <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} /> : <LoadingBlock rows={8} />;
  const p = q.data!;
  const fe = saveInfo.error instanceof ApiError ? saveInfo.error.fieldErrors : {};
  const coursesDirty = JSON.stringify(courses.map((c) => [c.id, c.isRequired])) !== JSON.stringify(p.courses.map((c) => [c.id, c.isRequired]));
  const move = (i: number, d: -1 | 1) => {
    const next = [...courses];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    setCourses(next);
  };
  const published = courses.filter((c) => c.status === 'PUBLISHED').length;

  return (
    <>
      <Link href="/admin/paths" className="mb-4 inline-flex items-center gap-1 text-[14px] font-semibold text-jade hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> Learning paths
      </Link>
      <PageHeader
        eyebrow="Learning path"
        title={p.title}
        description={`${p._count.enrollments} learners following`}
        actions={
          <>
            <StatusBadge status={p.status} />
            {p.status === 'PUBLISHED' && (
              <Button asChild variant="ghost" size="sm">
                <Link href={`/paths/${p.slug}`} target="_blank">
                  <ExternalLink /> Public page
                </Link>
              </Button>
            )}
            {p.status !== 'PUBLISHED' && (
              <Button size="sm" loading={setStatus.isPending} onClick={() => setStatus.mutate('PUBLISHED')}>
                Publish
              </Button>
            )}
            {p.status === 'PUBLISHED' && (
              <Button size="sm" variant="secondary" loading={setStatus.isPending} onClick={() => setStatus.mutate('DRAFT')}>
                Unpublish
              </Button>
            )}
            {p.status !== 'ARCHIVED' && (
              <Button size="sm" variant="danger-outline" loading={setStatus.isPending} onClick={() => setStatus.mutate('ARCHIVED')}>
                Archive
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Details" />
          <div className="space-y-4 p-5">
            <FormError message={saveInfo.error && !Object.keys(fe).length ? errorMessage(saveInfo.error) : null} />
            <Field label="Title" error={fe.title}>
              {(f) => <Input {...f} value={info.title} maxLength={160} onChange={(e) => setInfo({ ...info, title: e.target.value })} />}
            </Field>
            <Field label="Summary" error={fe.summary} hint="One or two sentences for the catalogue. At least 20 characters to publish.">
              {(f) => <Textarea {...f} rows={2} maxLength={400} value={info.summary} onChange={(e) => setInfo({ ...info, summary: e.target.value })} />}
            </Field>
            <Field label="Description" optional error={fe.description} hint="Markdown is supported">
              {(f) => <Textarea {...f} rows={6} maxLength={10_000} value={info.description} onChange={(e) => setInfo({ ...info, description: e.target.value })} />}
            </Field>
            <div>
              <p className="mb-2 text-[14px] font-semibold text-ink">Outcomes</p>
              <ListEditor label="Outcome" value={info.outcomes} onChange={(outcomes) => setInfo({ ...info, outcomes })} placeholder="Learners will be able to…" max={15} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Category" optional>
                {(f) => (
                  <Select {...f} value={info.categoryId ?? ''} onChange={(e) => setInfo({ ...info, categoryId: e.target.value || null })}>
                    <option value="">None</option>
                    {tax.data?.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Education level" optional>
                {(f) => (
                  <Select {...f} value={info.educationLevelId ?? ''} onChange={(e) => setInfo({ ...info, educationLevelId: e.target.value || null })}>
                    <option value="">None</option>
                    {tax.data?.levels.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <Button loading={saveInfo.isPending} onClick={() => saveInfo.mutate()}>
              Save details
            </Button>
          </div>
        </Card>

        <Card className="self-start">
          <CardHeader title="Courses, in order" description={`${published} of ${courses.length} published · at least 2 published needed`} />
          <div className="p-5">
            {courses.length === 0 ? (
              <p className="mb-4 text-[14px] text-muted">Add the courses learners should take, in the order they should take them.</p>
            ) : (
              <ol className="mb-4 divide-y divide-line border border-line">
                {courses.map((c, i) => (
                  <li key={c.id} className="flex items-start gap-3 p-3">
                    <span className="mt-0.5 w-5 text-right font-mono text-[13px] text-muted">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-ink">{c.title}</p>
                      <p className="text-[12px] text-muted">
                        {c.instructor.name} · {money(c.priceMinor)} · {COURSE_STATUS_LABEL[c.status]}
                      </p>
                      <Checkbox className="mt-1" label="Required" checked={c.isRequired} onChange={(e) => setCourses(courses.map((x) => (x.id === c.id ? { ...x, isRequired: e.target.checked } : x)))} />
                    </div>
                    <div className="flex shrink-0">
                      <Button size="icon" variant="ghost" aria-label={`Move ${c.title} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Move ${c.title} down`} disabled={i === courses.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDown />
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Remove ${c.title}`} onClick={() => setCourses(courses.filter((x) => x.id !== c.id))}>
                        <X />
                      </Button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            <SearchSelect
              value={null}
              queryKey="path-courses"
              placeholder="Search courses to add"
              renderTrigger={
                <Button variant="secondary" size="sm">
                  <Plus /> Add course
                </Button>
              }
              load={async (search) => {
                const r = await api.page<PathCourse & { status: CourseStatus }>('admin/courses', { search, limit: 15, status: 'PUBLISHED' });
                return r.data.filter((c) => !courses.some((x) => x.id === c.id)).map((c) => ({ value: c.id, label: c.title, hint: c.instructor.name, course: c }));
              }}
              onChange={(o) => {
                if (!o) return;
                const found = (o as unknown as { course: PathCourse }).course;
                setCourses([...courses, { ...found, isRequired: true }]);
              }}
            />
            {saveCourses.error && <Notice tone="danger" className="mt-4">{errorMessage(saveCourses.error)}</Notice>}
            <div className="mt-5 flex gap-2 border-t border-line pt-4">
              <Button loading={saveCourses.isPending} disabled={!coursesDirty || courses.length === 0} onClick={() => saveCourses.mutate()}>
                Save sequence
              </Button>
              {coursesDirty && (
                <Button variant="ghost" onClick={() => setCourses(p.courses)}>
                  Discard changes
                </Button>
              )}
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
