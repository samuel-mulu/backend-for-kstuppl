'use client';

import { useTranslations } from 'next-intl';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { todayIso } from './shared';
import type { Gender, LearningMode, Named, PersonalDetails } from './types';

/** Form values: an empty text means "no value" and is sent as null. */
export interface PersonalValues {
  phone: string;
  gender: '' | Gender;
  dateOfBirth: string;
  nationality: string;
  address: string;
  educationLevelId: string;
  educationNote: string;
  emergencyName: string;
  emergencyRelation: string;
  emergencyPhone: string;
  learningMode: '' | LearningMode;
  hasExperience: '' | 'yes' | 'no';
  experienceDetails: string;
  motivation: string;
}

export const localPhone = (phone: string | null | undefined) => (phone ? (/^251\d{9}$/.test(phone) ? `0${phone.slice(3)}` : `+${phone}`) : '');

export const personalValues = (s?: PersonalDetails | null): PersonalValues => ({
  phone: localPhone(s?.phone),
  gender: s?.gender ?? '',
  dateOfBirth: s?.dateOfBirth ?? '',
  nationality: s ? (s.nationality ?? '') : 'Ethiopian',
  address: s?.address ?? '',
  educationLevelId: s?.educationLevel?.id ?? '',
  educationNote: s?.educationNote ?? '',
  emergencyName: s?.emergencyName ?? '',
  emergencyRelation: s?.emergencyRelation ?? '',
  emergencyPhone: localPhone(s?.emergencyPhone),
  learningMode: s?.learningMode ?? '',
  hasExperience: s?.hasExperience === true ? 'yes' : s?.hasExperience === false ? 'no' : '',
  experienceDetails: s?.experienceDetails ?? '',
  motivation: s?.motivation ?? '',
});

export const personalBody = (v: PersonalValues) => ({
  ...v,
  gender: v.gender || null,
  educationLevelId: v.educationLevelId || null,
  learningMode: v.learningMode || null,
  hasExperience: v.hasExperience === '' ? null : v.hasExperience === 'yes',
  experienceDetails: v.hasExperience === 'yes' ? v.experienceDetails : '',
});

type Errors = Record<string, string | undefined>;
interface Props {
  values: PersonalValues;
  onChange: (change: Partial<PersonalValues>) => void;
  errors: Errors;
}
const grid = 'grid gap-4 sm:grid-cols-2';

/** Gender, birth date, nationality and address. */
export function AboutFields({ values: v, onChange, errors }: Props) {
  const t = useTranslations('details');
  return (
    <div className={grid}>
      <Field label={t('gender')} optional error={errors.gender}>
        {(p) => (
          <Select {...p} value={v.gender} onChange={(e) => onChange({ gender: e.target.value as PersonalValues['gender'] })}>
            <option value="">{t('choose')}</option>
            <option value="FEMALE">{t('female')}</option>
            <option value="MALE">{t('male')}</option>
            <option value="OTHER">{t('other')}</option>
          </Select>
        )}
      </Field>
      <Field label={t('dateOfBirth')} optional error={errors.dateOfBirth}>
        {(p) => <Input {...p} type="date" max={todayIso()} value={v.dateOfBirth} onChange={(e) => onChange({ dateOfBirth: e.target.value })} />}
      </Field>
      <Field label={t('nationality')} optional error={errors.nationality}>
        {(p) => <Input {...p} maxLength={80} value={v.nationality} onChange={(e) => onChange({ nationality: e.target.value })} />}
      </Field>
      <Field label={t('address')} optional error={errors.address}>
        {(p) => <Input {...p} maxLength={300} value={v.address} onChange={(e) => onChange({ address: e.target.value })} />}
      </Field>
    </div>
  );
}

export function EmergencyFields({ values: v, onChange, errors }: Props) {
  const t = useTranslations('details');
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Field label={t('emergencyName')} optional error={errors.emergencyName}>
        {(p) => <Input {...p} maxLength={120} value={v.emergencyName} onChange={(e) => onChange({ emergencyName: e.target.value })} />}
      </Field>
      <Field label={t('emergencyRelation')} optional error={errors.emergencyRelation}>
        {(p) => <Input {...p} maxLength={60} value={v.emergencyRelation} onChange={(e) => onChange({ emergencyRelation: e.target.value })} />}
      </Field>
      <Field label={t('emergencyPhone')} optional error={errors.emergencyPhone}>
        {(p) => <Input {...p} type="tel" inputMode="tel" value={v.emergencyPhone} onChange={(e) => onChange({ emergencyPhone: e.target.value })} />}
      </Field>
    </div>
  );
}

export function EducationFields({ values: v, onChange, errors, levels }: Props & { levels: Named[] }) {
  const t = useTranslations('details');
  return (
    <div className={grid}>
      <Field label={t('educationLevel')} optional error={errors.educationLevelId}>
        {(p) => (
          <Select {...p} value={v.educationLevelId} onChange={(e) => onChange({ educationLevelId: e.target.value })}>
            <option value="">{t('choose')}</option>
            {levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t('educationNote')} optional error={errors.educationNote}>
        {(p) => <Input {...p} maxLength={200} value={v.educationNote} onChange={(e) => onChange({ educationNote: e.target.value })} />}
      </Field>
      <Field label={t('learningMode')} optional error={errors.learningMode}>
        {(p) => (
          <Select {...p} value={v.learningMode} onChange={(e) => onChange({ learningMode: e.target.value as PersonalValues['learningMode'] })}>
            <option value="">{t('choose')}</option>
            <option value="IN_PERSON">{t('inPerson')}</option>
            <option value="ONLINE">{t('online')}</option>
            <option value="HYBRID">{t('hybrid')}</option>
          </Select>
        )}
      </Field>
      <Field label={t('hasExperience')} optional error={errors.hasExperience}>
        {(p) => (
          <Select {...p} value={v.hasExperience} onChange={(e) => onChange({ hasExperience: e.target.value as PersonalValues['hasExperience'] })}>
            <option value="">{t('choose')}</option>
            <option value="yes">{t('yes')}</option>
            <option value="no">{t('no')}</option>
          </Select>
        )}
      </Field>
      {v.hasExperience === 'yes' && (
        <Field label={t('experienceDetails')} optional error={errors.experienceDetails} className="sm:col-span-2">
          {(p) => <Textarea {...p} rows={2} maxLength={1000} value={v.experienceDetails} onChange={(e) => onChange({ experienceDetails: e.target.value })} />}
        </Field>
      )}
      <Field label={t('motivation')} optional error={errors.motivation} className="sm:col-span-2">
        {(p) => <Textarea {...p} rows={2} maxLength={1000} value={v.motivation} onChange={(e) => onChange({ motivation: e.target.value })} />}
      </Field>
    </div>
  );
}
