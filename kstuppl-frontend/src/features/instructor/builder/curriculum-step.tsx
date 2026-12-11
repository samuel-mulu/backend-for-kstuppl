'use client';

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FileQuestion, FileText, GripVertical, ListChecks, MoreHorizontal, Pencil, PlayCircle, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useSyncedState } from '@/lib/hooks/use-synced-state';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Badge, EmptyState, Notice } from '@/components/ui/display';
import { Input, Select } from '@/components/ui/form';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@/components/ui/navigation';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api/client';
import type { LessonType } from '@/lib/api/types';
import { cn, LESSON_TYPE_LABEL } from '@/lib/utils/format';
import type { ManagedCourse, ManagedLesson, ManagedSection } from '../types';
import { courseKey } from '../use-course';
import { LessonEditor } from './lesson-editor';

const ICON = { VIDEO: PlayCircle, ARTICLE: FileText, QUIZ: FileQuestion, ASSIGNMENT: ListChecks } as const;

function lessonIssue(l: ManagedLesson) {
  if (l.type === 'VIDEO' && !l.youtubeVideoId) return 'Add a YouTube video';
  if (l.type === 'ARTICLE' && l.content.trim().length < 50) return 'Write the lesson text';
  if (l.type === 'QUIZ' && !l.quiz?._count.questions) return 'Add questions';
  if (l.type === 'ASSIGNMENT' && (l.assignment?.instructions.trim().length ?? 0) < 20) return 'Write instructions';
  return null;
}

export function CurriculumStep({ course, editable, focus, onNext }: { course: ManagedCourse; editable: boolean; focus: 'all' | 'assessments'; onNext: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [sections, setSections] = useSyncedState<ManagedSection[]>(course.sections);
  const [editing, setEditing] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: courseKey(course.id) });
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const fail = (title: string) => (e: unknown) => {
    toast.error(title, errorMessage(e));
    setSections(course.sections);
    void refresh();
  };

  const reorderSections = useMutation({ mutationFn: (ids: string[]) => api.put(`instructor/courses/${course.id}/sections/order`, { sectionIds: ids }), onSuccess: refresh, onError: fail('Could not reorder sections') });
  const reorderLessons = useMutation({ mutationFn: (v: { sectionId: string; ids: string[] }) => api.put(`instructor/sections/${v.sectionId}/lessons/order`, { lessonIds: v.ids }), onSuccess: refresh, onError: fail('Could not reorder lessons') });
  const addSection = useMutation({ mutationFn: (title: string) => api.post(`instructor/courses/${course.id}/sections`, { title }), onSuccess: refresh, onError: (e) => toast.error('Could not add the section', errorMessage(e)) });

  function onSectionDrag(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const from = sections.findIndex((s) => s.id === e.active.id);
    const to = sections.findIndex((s) => s.id === e.over!.id);
    const next = arrayMove(sections, from, to);
    setSections(next);
    reorderSections.mutate(next.map((s) => s.id));
  }

  const lessonsAll = sections.flatMap((s) => s.lessons);
  const assessments = lessonsAll.filter((l) => l.type === 'QUIZ' || l.type === 'ASSIGNMENT');
  const editingLesson = lessonsAll.find((l) => l.id === editing) ?? null;
  const issues = course.readiness.filter((r) => r.field === (focus === 'all' ? 'curriculum' : 'assessments'));

  return (
    <section className="border border-line bg-white">
      <header className="border-b border-line px-6 py-5">
        <h2 className="text-[20px] font-bold">{focus === 'all' ? 'Curriculum and resources' : 'Assessments'}</h2>
        <p className="mt-1 text-[14.5px] text-muted">
          {focus === 'all'
            ? 'Organise the course into sections and lessons. Drag the handles to reorder; open a lesson to add its video, text, resources, quiz or assignment.'
            : 'Quizzes and assignments check understanding. Required ones must be passed to complete the course and earn the certificate.'}
        </p>
      </header>
      <div className="space-y-5 px-6 py-6">
        {issues.length > 0 && (
          <Notice tone="warning" title="Still to do before submission">
            <ul className="list-disc pl-5">
              {issues.map((i) => (
                <li key={i.message}>{i.message}</li>
              ))}
            </ul>
          </Notice>
        )}
        {!editable && <Notice tone="info">The curriculum is read-only in the current status.</Notice>}

        {focus === 'assessments' ? (
          assessments.length ? (
            <ul className="divide-y divide-line border border-line">
              {assessments.map((l) => {
                const Icon = ICON[l.type];
                const issue = lessonIssue(l);
                return (
                  <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <Icon className="size-5 text-jade" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{l.title}</p>
                      <p className="text-[13px] text-muted">
                        {l.type === 'QUIZ' ? `${l.quiz?._count.questions ?? 0} questions` : `${l.assignment?.kind === 'PROJECT' ? 'Project' : 'Assignment'} · pass ${l.assignment?.passPoints}/${l.assignment?.maxPoints}`}
                        {l.isRequired ? ' · required' : ' · optional'}
                      </p>
                    </div>
                    {issue && <Badge tone="warning">{issue}</Badge>}
                    <Button size="sm" variant="secondary" onClick={() => setEditing(l.id)}>
                      <Pencil /> {editable ? 'Edit' : 'View'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState title="No assessments yet" description="Add a lesson of type Quiz or Assignment in the curriculum step to create one." />
          )
        ) : (
          <>
            {!sections.length && <EmptyState title="Start with a section" description="Sections group related lessons, like chapters in a book." />}
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onSectionDrag}>
              <SortableContext items={sections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
                <ol className="space-y-4">
                  {sections.map((s, i) => (
                    <SectionCard
                      key={s.id}
                      index={i}
                      section={s}
                      sections={sections}
                      editable={editable}
                      onEdit={setEditing}
                      onReorder={(ids) => {
                        setSections((all) => all.map((x) => (x.id === s.id ? { ...x, lessons: ids.map((id) => x.lessons.find((l) => l.id === id)!) } : x)));
                        reorderLessons.mutate({ sectionId: s.id, ids });
                      }}
                      onChanged={refresh}
                    />
                  ))}
                </ol>
              </SortableContext>
            </DndContext>
            {editable && <AddRow placeholder="New section title, e.g. Unit 1: Foundations" label="Add section" loading={addSection.isPending} onAdd={(t) => addSection.mutateAsync(t)} />}
          </>
        )}
      </div>
      <footer className="flex justify-end border-t border-line bg-paper px-6 py-4">
        <Button onClick={onNext}>Continue</Button>
      </footer>
      <LessonEditor lesson={editingLesson} courseId={course.id} editable={editable} onClose={() => setEditing(null)} />
    </section>
  );
}

function SectionCard({
  section,
  sections,
  index,
  editable,
  onEdit,
  onReorder,
  onChanged,
}: {
  section: ManagedSection;
  sections: ManagedSection[];
  index: number;
  editable: boolean;
  onEdit: (id: string) => void;
  onReorder: (ids: string[]) => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const { setNodeRef, transform, transition, isDragging, attributes, listeners } = useSortable({ id: section.id, disabled: !editable });
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(section.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const rename = useMutation({ mutationFn: () => api.patch(`instructor/sections/${section.id}`, { title: title.trim() }), onSuccess: () => (setRenaming(false), onChanged()), onError: (e) => toast.error('Could not rename', errorMessage(e)) });
  const remove = useMutation({ mutationFn: () => api.delete(`instructor/sections/${section.id}`), onSuccess: () => (setConfirmDelete(false), onChanged()), onError: (e) => toast.error('Could not delete the section', errorMessage(e)) });
  const addLesson = useMutation({
    mutationFn: (v: { title: string; type: LessonType }) => api.post<{ id: string }>(`instructor/sections/${section.id}/lessons`, v),
    onSuccess: (l) => {
      onChanged();
      onEdit(l.id);
    },
    onError: (e) => toast.error('Could not add the lesson', errorMessage(e)),
  });
  const move = useMutation({
    mutationFn: (v: { lessonId: string; sectionId: string; position: number }) => api.post(`instructor/lessons/${v.lessonId}/move`, { sectionId: v.sectionId, position: v.position }),
    onSuccess: onChanged,
    onError: (e) => toast.error('Could not move the lesson', errorMessage(e)),
  });

  function onLessonDrag(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = section.lessons.map((l) => l.id);
    onReorder(arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))));
  }

  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition: transition }} className={cn('border border-line-strong bg-paper', isDragging && 'relative z-10 shadow-lg')}>
      <div className="flex items-center gap-2 border-b border-line bg-white px-3 py-2.5">
        {editable && (
          <button type="button" className="cursor-grab p-1 text-muted hover:text-ink" aria-label={`Reorder section ${section.title}`} {...attributes} {...listeners}>
            <GripVertical className="size-5" />
          </button>
        )}
        <span className="font-serif text-[15px] italic text-gold">{index + 1}.</span>
        {renaming ? (
          <form
            className="flex flex-1 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (title.trim()) rename.mutate();
            }}
          >
            <Input value={title} onChange={(e) => setTitle(e.target.value)} className="h-9" autoFocus maxLength={200} aria-label="Section title" />
            <Button size="sm" type="submit" loading={rename.isPending}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => (setRenaming(false), setTitle(section.title))}>
              Cancel
            </Button>
          </form>
        ) : (
          <h3 className="flex-1 font-heading text-[16px] font-bold">{section.title}</h3>
        )}
        {editable && !renaming && (
          <Menu>
            <MenuTrigger className="p-1.5 text-muted hover:text-ink" aria-label={`Section ${section.title} options`}>
              <MoreHorizontal className="size-5" />
            </MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={() => setRenaming(true)}>
                <Pencil /> Rename
              </MenuItem>
              <MenuItem danger onSelect={() => setConfirmDelete(true)}>
                <Trash2 /> Delete section
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onLessonDrag}>
        <SortableContext items={section.lessons.map((l) => l.id)} strategy={verticalListSortingStrategy}>
          <ul className="divide-y divide-line">
            {section.lessons.map((l) => (
              <LessonRow
                key={l.id}
                lesson={l}
                editable={editable}
                onEdit={() => onEdit(l.id)}
                otherSections={sections.filter((s) => s.id !== section.id)}
                onMove={(sectionId) => move.mutate({ lessonId: l.id, sectionId, position: sections.find((s) => s.id === sectionId)?.lessons.length ?? 0 })}
              />
            ))}
            {!section.lessons.length && <li className="px-4 py-4 text-[14px] text-muted">No lessons in this section yet.</li>}
          </ul>
        </SortableContext>
      </DndContext>
      {editable && <AddLessonRow loading={addLesson.isPending} onAdd={(v) => addLesson.mutateAsync(v)} />}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete “${section.title}”?`}
        description="The section and all of its lessons, resources and assessments will be deleted. This cannot be undone."
        confirmLabel="Delete section"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </li>
  );
}

function LessonRow({ lesson, editable, onEdit, otherSections, onMove }: { lesson: ManagedLesson; editable: boolean; onEdit: () => void; otherSections: ManagedSection[]; onMove: (sectionId: string) => void }) {
  const { setNodeRef, transform, transition, isDragging, attributes, listeners } = useSortable({ id: lesson.id, disabled: !editable });
  const Icon = ICON[lesson.type];
  const issue = lessonIssue(lesson);
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition: transition }} className={cn('flex items-center gap-2 bg-white px-3 py-2.5', isDragging && 'relative z-10 shadow-md')}>
      {editable && (
        <button type="button" className="cursor-grab p-1 text-muted hover:text-ink" aria-label={`Reorder lesson ${lesson.title}`} {...attributes} {...listeners}>
          <GripVertical className="size-4" />
        </button>
      )}
      <Icon className="size-4 shrink-0 text-jade" aria-hidden />
      <button type="button" onClick={onEdit} className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[15px] font-medium hover:text-jade">{lesson.title}</span>
        <span className="block text-[12px] text-muted">
          {LESSON_TYPE_LABEL[lesson.type]}
          {lesson.durationMinutes ? ` · ${lesson.durationMinutes} min` : ''}
          {lesson.isFreePreview ? ' · free preview' : ''}
          {!lesson.isRequired ? ' · optional' : ''}
          {lesson.resources.length ? ` · ${lesson.resources.length} resource${lesson.resources.length > 1 ? 's' : ''}` : ''}
        </span>
      </button>
      {issue && (
        <span className="hidden items-center gap-1 text-[12px] font-medium text-warning sm:inline-flex">
          <AlertTriangle className="size-3.5" aria-hidden /> {issue}
        </span>
      )}
      {editable && otherSections.length > 0 && (
        <Menu>
          <MenuTrigger className="p-1.5 text-muted hover:text-ink" aria-label={`Lesson ${lesson.title} options`}>
            <MoreHorizontal className="size-4" />
          </MenuTrigger>
          <MenuContent>
            <MenuLabel>Move to section</MenuLabel>
            <MenuSeparator />
            {otherSections.map((s) => (
              <MenuItem key={s.id} onSelect={() => onMove(s.id)}>
                {s.title}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      )}
    </li>
  );
}

function AddRow({ placeholder, label, loading, onAdd }: { placeholder: string; label: string; loading: boolean; onAdd: (title: string) => Promise<unknown> }) {
  const [title, setTitle] = useState('');
  return (
    <form
      className="flex gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim()) return;
        await onAdd(title.trim()).then(() => setTitle('')).catch(() => undefined);
      }}
    >
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={placeholder} maxLength={200} aria-label={label} />
      <Button type="submit" variant="secondary" loading={loading} disabled={!title.trim()}>
        <Plus /> {label}
      </Button>
    </form>
  );
}

function AddLessonRow({ loading, onAdd }: { loading: boolean; onAdd: (v: { title: string; type: LessonType }) => Promise<unknown> }) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<LessonType>('VIDEO');
  return (
    <form
      className="flex flex-col gap-2 border-t border-line bg-paper px-3 py-3 sm:flex-row"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim()) return;
        await onAdd({ title: title.trim(), type }).then(() => setTitle('')).catch(() => undefined);
      }}
    >
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New lesson title" maxLength={200} aria-label="New lesson title" className="h-10" />
      <Select value={type} onChange={(e) => setType(e.target.value as LessonType)} className="h-10 sm:w-44" aria-label="Lesson type">
        <option value="VIDEO">Video</option>
        <option value="ARTICLE">Reading</option>
        <option value="QUIZ">Quiz</option>
        <option value="ASSIGNMENT">Assignment / project</option>
      </Select>
      <Button type="submit" size="sm" className="h-10" loading={loading} disabled={!title.trim()}>
        <Plus /> Add lesson
      </Button>
    </form>
  );
}
