import { describe, expect, it } from 'vitest';
import { parseYouTubeId } from '../../src/integrations/youtube.js';
import { slugify } from '../../src/common/text.js';
import { humanCode } from '../../src/common/security.js';
import { toCsv } from '../../src/modules/admin/analytics.service.js';
import { validateQuestion } from '../../src/modules/assessments/assessments.service.js';
import { requiredWatchSeconds } from '../../src/modules/learning/learning.service.js';

describe('parseYouTubeId', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?t=10', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  ])('extracts the id from %s', (input, id) => expect(parseYouTubeId(input)).toBe(id));
  it.each(['https://example.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/short', 'javascript:alert(1)', ''])('rejects %s', (input) => expect(parseYouTubeId(input)).toBeNull());
});

describe('slugify', () => {
  it('produces URL-safe slugs', () => {
    expect(slugify('Kids & Kindergarten — Early Years!')).toBe('kids-kindergarten-early-years');
    expect(slugify('አማርኛ')).toBe('item');
  });
});

describe('humanCode', () => {
  it('uses unambiguous characters', () => {
    const code = humanCode(3, 4);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  });
});

describe('toCsv', () => {
  it('escapes values and neutralises formula injection', () => {
    expect(toCsv([{ a: 'x,y', b: '=SUM(A1)', c: 'say "hi"' }])).toBe('a,b,c\n"x,y",\'=SUM(A1),"say ""hi"""');
  });
});

describe('validateQuestion', () => {
  it('enforces answer keys per question type', () => {
    expect(() => validateQuestion({ type: 'TRUE_FALSE', prompt: 'p', options: [{ text: 'True', isCorrect: true }, { text: 'False', isCorrect: false }] })).not.toThrow();
    expect(() => validateQuestion({ type: 'TRUE_FALSE', prompt: 'p', options: [{ text: 'True', isCorrect: true }] })).toThrow();
    expect(() => validateQuestion({ type: 'MULTIPLE_CHOICE', prompt: 'p', options: [{ text: 'a', isCorrect: false }, { text: 'b', isCorrect: false }] })).toThrow();
    expect(() => validateQuestion({ type: 'SHORT_ANSWER', prompt: 'p', acceptedAnswers: [] })).toThrow();
  });
});

describe('requiredWatchSeconds', () => {
  it.each([
    [360, 288], // 6 min: 80%
    [600, 480], // 10 min: 80%
    [120, 60], // short videos: one minute of slack for rounded lengths
    [60, 0],
  ])('%i s of video needs %i s watched', (total, required) => {
    expect(requiredWatchSeconds(total)).toBe(required);
  });
});
