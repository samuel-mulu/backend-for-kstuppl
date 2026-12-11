'use client';

import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Checkbox, Field, Radio, Select } from '@/components/ui/form';
import { SearchSelect } from '@/components/ui/search-select';
import { api } from '@/lib/api/client';
import type { Taxonomy } from '@/lib/api/types';
import type { ManagedCourse } from '../types';
import { StepFrame } from './step-frame';
import { useCourseDraft } from './use-draft';

export function ClassificationStep({ course, editable, onNext }: { course: ManagedCourse; editable: boolean; onNext: () => void }) {
  const taxonomy = useQuery({ queryKey: ['taxonomy'], queryFn: () => api.get<Taxonomy>('taxonomy'), staleTime: 10 * 60_000 });
  const pick = useCallback(
    (c: ManagedCourse) => ({
      primaryCategoryId: c.primaryCategoryId ?? '',
      categoryIds: c.categoryIds.filter((id) => id !== c.primaryCategoryId),
      educationLevelId: c.educationLevelId ?? '',
      subjectId: c.subjectId ?? '',
      languageId: c.languageId ?? '',
      difficulty: c.difficulty,
      progression: c.progression,
      prerequisiteIds: c.prerequisites.map((p) => p.id),
    }),
    [],
  );
  const d = useCourseDraft(course, pick, (v) => ({
    primaryCategoryId: v.primaryCategoryId || null,
    categoryIds: v.categoryIds.filter((id) => id !== v.primaryCategoryId),
    educationLevelId: v.educationLevelId || null,
    subjectId: v.subjectId || null,
    languageId: v.languageId || null,
    difficulty: v.difficulty,
    progression: v.progression,
    prerequisiteIds: v.prerequisiteIds,
  }));
  const [prereqLabels, setPrereqLabels] = useState<Record<string, string>>(() => Object.fromEntries(course.prerequisites.map((p) => [p.id, p.title])));
  const t = taxonomy.data;
  const categories = t?.categories.filter((c) => c.isActive && !c.parentId) ?? [];
  const levels = t?.levels.filter((l) => l.isActive && (!d.draft.primaryCategoryId || l.categoryId === d.draft.primaryCategoryId)) ?? [];
  const subjects = t?.subjects.filter((s) => s.isActive && (!d.draft.primaryCategoryId || !s.categoryId || s.categoryId === d.draft.primaryCategoryId)) ?? [];
  const issue = course.readiness.filter((r) => r.field === 'classification').map((r) => r.message);

  return (
    <StepFrame title="Classification" description="Place the course in the education structure so learners can find it. Grade level and difficulty are separate." editable={editable} dirty={d.dirty} saving={d.saving} error={d.error} onSave={d.save} onNext={onNext}>
      {issue.length > 0 && <p className="text-[14px] font-medium text-danger">{issue.join(' · ')}</p>}
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Main education category">
          {(p) => (
            <Select {...p} value={d.draft.primaryCategoryId} onChange={(e) => d.setDraft((x) => ({ ...x, primaryCategoryId: e.target.value, educationLevelId: '', subjectId: '' }))}>
              <option value="">Choose a category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Teaching language">
          {(p) => (
            <Select {...p} value={d.draft.languageId} onChange={(e) => d.set('languageId', e.target.value)}>
              <option value="">Choose a language</option>
              {t?.languages
                .filter((l) => l.isActive)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <Field label="Grade or stage" optional>
          {(p) => (
            <Select {...p} value={d.draft.educationLevelId} onChange={(e) => d.set('educationLevelId', e.target.value)} disabled={!d.draft.primaryCategoryId}>
              <option value="">Not specific to a grade</option>
              {levels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Subject" optional>
          {(p) => (
            <Select {...p} value={d.draft.subjectId} onChange={(e) => d.set('subjectId', e.target.value)}>
              <option value="">No specific subject</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Difficulty">
          {(p) => (
            <Select {...p} value={d.draft.difficulty} onChange={(e) => d.set('difficulty', e.target.value as typeof d.draft.difficulty)}>
              <option value="BEGINNER">Beginner</option>
              <option value="INTERMEDIATE">Intermediate</option>
              <option value="ADVANCED">Advanced</option>
              <option value="ALL_LEVELS">All levels</option>
            </Select>
          )}
        </Field>
      </div>
      <fieldset>
        <legend className="mb-2 text-[14px] font-semibold">Also list the course under (up to 4)</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {categories
            .filter((c) => c.id !== d.draft.primaryCategoryId)
            .map((c) => (
              <Checkbox
                key={c.id}
                label={c.name}
                checked={d.draft.categoryIds.includes(c.id)}
                disabled={!d.draft.categoryIds.includes(c.id) && d.draft.categoryIds.length >= 4}
                onChange={(e) => d.set('categoryIds', e.target.checked ? [...d.draft.categoryIds, c.id] : d.draft.categoryIds.filter((x) => x !== c.id))}
              />
            ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[14px] font-semibold">Lesson order</legend>
        <div className="space-y-3">
          <Radio name="progression" label="Flexible" description="Learners may study lessons in any order." checked={d.draft.progression === 'FLEXIBLE'} onChange={() => d.set('progression', 'FLEXIBLE')} />
          <Radio name="progression" label="Sequential" description="Each required lesson unlocks after the previous ones are completed." checked={d.draft.progression === 'SEQUENTIAL'} onChange={() => d.set('progression', 'SEQUENTIAL')} />
        </div>
      </fieldset>
      <div>
        <p className="mb-1.5 text-[14px] font-semibold">
          Prerequisite courses <span className="font-normal text-muted">(optional)</span>
        </p>
        <p className="mb-3 text-[13px] text-muted">Learners must complete these published courses before they can enroll.</p>
        {d.draft.prerequisiteIds.length > 0 && (
          <ul className="mb-3 flex flex-wrap gap-2">
            {d.draft.prerequisiteIds.map((id) => (
              <li key={id} className="inline-flex items-center gap-2 border border-line bg-paper px-3 py-1.5 text-[14px]">
                {prereqLabels[id] ?? 'Course'}
                <button type="button" aria-label="Remove prerequisite" onClick={() => d.set('prerequisiteIds', d.draft.prerequisiteIds.filter((x) => x !== id))}>
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {d.draft.prerequisiteIds.length < 10 && (
          <SearchSelect
            value={null}
            queryKey="course-options"
            placeholder="Search published courses"
            load={async (search) => (await api.get<{ id: string; title: string; instructor: { name: string } }[]>('course-options', { search })).filter((c) => c.id !== course.id).map((c) => ({ value: c.id, label: c.title, hint: c.instructor.name }))}
            onChange={(o) => {
              if (!o || d.draft.prerequisiteIds.includes(o.value)) return;
              setPrereqLabels((m) => ({ ...m, [o.value]: o.label }));
              d.set('prerequisiteIds', [...d.draft.prerequisiteIds, o.value]);
            }}
          />
        )}
      </div>
    </StepFrame>
  );
}
