/**
 * Demo course catalogue: at least two published courses in every education category.
 * Every YouTube video was checked to exist and allow embedding; lengths are the real lengths.
 */
import type { QuestionInput } from '../../src/modules/assessments/assessments.service.js';

export interface Pdf {
  fileName: string;
  title: string;
  heading: string;
  rows: [string, string][];
}

interface Attachments {
  pdf?: Pdf;
  link?: { title: string; url: string };
}

export type LessonSpec =
  | ({ title: string; type: 'VIDEO'; video: string; minutes: number; preview?: boolean } & Attachments)
  | ({ title: string; type: 'ARTICLE'; content: string; minutes: number; preview?: boolean } & Attachments)
  | { title: string; type: 'QUIZ'; passPercent: number; maxAttempts: number | null; questions: QuestionInput[] }
  | { title: string; type: 'ASSIGNMENT'; instructions: string; rubric: string; maxPoints: number; passPoints: number; sampleAnswer: string };

export type InstructorKey = 'selam' | 'meron' | 'yared' | 'kebede' | 'samuel' | 'tewodros' | 'rahel' | 'mekdes';

export interface CourseSpec {
  key: string;
  instructor: InstructorKey;
  title: string;
  subtitle: string;
  description: string;
  outcomes: string[];
  requirements: string[];
  audience: string;
  difficulty: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'ALL_LEVELS';
  progression?: 'FLEXIBLE' | 'SEQUENTIAL';
  category: string;
  subject: string;
  level: string | null;
  priceMinor: number;
  introVideoId: string;
  /** PUBLISHED goes through review and approval; PENDING stops in the review queue; DRAFT is never submitted. */
  state: 'PUBLISHED' | 'PENDING' | 'DRAFT';
  featured?: boolean;
  /** Chance (0–1) that a demo learner enrolls: makes some courses busier than others. */
  popularity: number;
  /** Days since publication. */
  publishedDaysAgo: number;
  sections: { title: string; lessons: LessonSpec[] }[];
}

// ─── Builders ──────────────────────────────────────────────────────────────

const v = (title: string, video: string, seconds: number, extra: { preview?: boolean } & Attachments = {}): LessonSpec => ({ title, type: 'VIDEO', video, minutes: Math.ceil(seconds / 60), ...extra });
const read = (title: string, content: string, minutes = 3, extra: { preview?: boolean } & Attachments = {}): LessonSpec => ({ title, type: 'ARTICLE', content, minutes, ...extra });
const quiz = (title: string, questions: QuestionInput[], passPercent = 70, maxAttempts: number | null = null): LessonSpec => ({ title, type: 'QUIZ', passPercent, maxAttempts, questions });
const task = (title: string, instructions: string, rubric: string, sampleAnswer: string, passPoints = 60): LessonSpec => ({ title, type: 'ASSIGNMENT', instructions, rubric, maxPoints: 100, passPoints, sampleAnswer });

/** Single choice: the option at `correct` is right. */
const one = (prompt: string, options: string[], correct: number, explanation = ''): QuestionInput => ({ type: 'SINGLE_CHOICE', prompt, explanation, options: options.map((text, i) => ({ text, isCorrect: i === correct })) });
const many = (prompt: string, options: [string, boolean][], explanation = ''): QuestionInput => ({ type: 'MULTIPLE_CHOICE', prompt, explanation, options: options.map(([text, isCorrect]) => ({ text, isCorrect })) });
const tf = (prompt: string, answer: boolean, explanation = ''): QuestionInput => ({ type: 'TRUE_FALSE', prompt, explanation, options: [{ text: 'True', isCorrect: answer }, { text: 'False', isCorrect: !answer }] });
const short = (prompt: string, accepted: string[], explanation = ''): QuestionInput => ({ type: 'SHORT_ANSWER', prompt, explanation, acceptedAnswers: accepted });

const HOW_IT_WORKS = `Each section has short videos, a reading and a check at the end.

How completion works:
- A video lesson completes on its own when you reach the end of the video.
- A reading completes when you press "Mark as complete".
- Quizzes need the pass mark; you can retry them.
- Graded tasks are marked by your instructor, usually within two days.

Download the handout below and keep it next to you while you watch.`;

// ─── Courses ───────────────────────────────────────────────────────────────

export const COURSES: CourseSpec[] = [
  // ── Kids & Kindergarten ──
  {
    key: 'phonics',
    instructor: 'meron',
    title: 'Phonics and First Letters',
    subtitle: 'Letter sounds, songs and early reading for ages 3–6',
    description:
      'A gentle, song-based introduction to letter sounds for young children, designed to be watched together with a parent or teacher. Children hear and repeat each sound, connect it to a picture and an action, and begin to blend simple sounds. Each lesson is short enough for a young attention span.',
    outcomes: ['Recognise the 26 letters of the English alphabet', 'Say the main sound each letter makes', 'Blend simple sounds such as c-a-t'],
    requirements: ['A parent, guardian or teacher watching together'],
    audience: 'Children aged 3 to 6 with a parent, guardian or kindergarten teacher.',
    difficulty: 'BEGINNER',
    category: 'kids-and-kindergarten',
    subject: 'Early literacy',
    level: 'Early years (ages 3–6)',
    priceMinor: 0,
    introVideoId: 'ChqnN3cKzXQ',
    state: 'PUBLISHED',
    featured: true,
    popularity: 0.16,
    publishedDaysAgo: 150,
    sections: [
      {
        title: 'Hearing the sounds',
        lessons: [
          v('The ABC phonics chant', 'ChqnN3cKzXQ', 263, { preview: true }),
          read(
            'For parents: how to use these lessons',
            'Sit with your child and sing along. Pause after each letter and ask your child to repeat the sound and copy the action. Short daily sessions of 10 minutes work better than one long session each week. Praise effort, not only correct answers.\n\nUse the printable letter-sound card below on the fridge or wall.',
            3,
            {
              pdf: {
                fileName: 'letter-sound-card.pdf',
                title: 'Letter sound card',
                heading: 'Say the sound, not the letter name. Point to something at home that starts with it.',
                rows: [
                  ['A a', '/a/ as in apple'],
                  ['B b', '/b/ as in ball'],
                  ['C c', '/k/ as in cat'],
                  ['D d', '/d/ as in dog'],
                  ['M m', '/m/ as in mango'],
                  ['S s', '/s/ as in sun'],
                  ['T t', '/t/ as in table'],
                ],
              },
            },
          ),
          v('Alphabet sounds song', 'tKsIi1MH4lw', 295),
        ],
      },
      {
        title: 'Practice',
        lessons: [
          v('A to Z sounds review', 'eiQ3wUZu0z4', 185),
          quiz('Sound check (with a grown-up)', [one('Which sound does "b" make, as in ball?', ['/b/', '/s/', '/m/'], 0), one('Which word starts with the /s/ sound?', ['Dog', 'Sun', 'Apple'], 1), tf('"Cat" starts with the /k/ sound.', true)], 60),
        ],
      },
    ],
  },
  {
    key: 'numbers',
    instructor: 'meron',
    title: 'Numbers, Counting and Shapes',
    subtitle: 'Count to 20 and name everyday shapes through songs',
    description:
      'Early numeracy for young children: counting objects to 20, recognising written numbers and naming the basic shapes they see every day. Songs and repetition make the ideas stick, and simple activities help parents continue the learning at home with beans, bottle tops or injera pieces.',
    outcomes: ['Count objects from 1 to 20', 'Recognise written numbers to 20', 'Name circles, squares, triangles and rectangles'],
    requirements: ['A parent, guardian or teacher watching together'],
    audience: 'Children aged 3 to 6 with a parent, guardian or kindergarten teacher.',
    difficulty: 'BEGINNER',
    category: 'kids-and-kindergarten',
    subject: 'Early numeracy',
    level: 'Early years (ages 3–6)',
    priceMinor: 0,
    introVideoId: 'D0Ajq682yrA',
    state: 'PUBLISHED',
    popularity: 0.12,
    publishedDaysAgo: 120,
    sections: [
      {
        title: 'Counting',
        lessons: [
          v('Number song 1 to 20', 'D0Ajq682yrA', 116, { preview: true }),
          v('Counting to 20', 'Be4j6lJpFTQ', 190),
          read('Counting at home', 'Collect 20 small objects such as beans or bottle tops. Ask your child to count them into groups of five, then count all of them together. Move each object as it is counted so every number matches one object. Repeat with fewer objects if 20 is too many at first.'),
        ],
      },
      {
        title: 'Shapes',
        lessons: [v('The shapes song', 'OEbRDtCAFdU', 227), quiz('Count and name', [one('How many sides does a triangle have?', ['2', '3', '4'], 1), one('What number comes after 12?', ['11', '13', '14'], 1), tf('A circle has four corners.', false)], 60)],
      },
    ],
  },

  // ── Primary & Middle School ──
  {
    key: 'fractions',
    instructor: 'selam',
    title: 'Fractions Made Simple',
    subtitle: 'Understand, compare and add fractions with confidence',
    description:
      'Fractions are where many learners first lose confidence in mathematics. This course builds the idea from the ground up: what a fraction means, why different fractions can be equal, and how to add fractions with the same and different denominators. Every idea is shown visually before any rules are given.',
    outcomes: ['Explain what the numerator and denominator mean', 'Find equivalent fractions', 'Add fractions with like and unlike denominators'],
    requirements: ['Times tables up to 10'],
    audience: 'Grade 4 to 6 learners, and parents who want to help with homework.',
    difficulty: 'BEGINNER',
    category: 'primary-and-middle-school',
    subject: 'Mathematics',
    level: 'Grade 5',
    priceMinor: 0,
    introVideoId: 'kZzoVCmUyKg',
    state: 'PUBLISHED',
    popularity: 0.22,
    publishedDaysAgo: 110,
    sections: [
      {
        title: 'What fractions mean',
        lessons: [
          v('Introduction to fractions', 'kZzoVCmUyKg', 341, { preview: true }),
          v('Equivalent fractions', 'U2ovEuEUxXQ', 350, {
            pdf: {
              fileName: 'fractions-practice-sheet.pdf',
              title: 'Fractions practice sheet',
              heading: 'Multiply or divide the top and bottom by the same number to get an equal fraction.',
              rows: [
                ['1/2', '= 2/4 = 3/6 = 4/8'],
                ['2/3', '= 4/6 = 6/9'],
                ['3/4', '= 6/8 = 9/12'],
                ['1/4 + 2/4', '= 3/4 (same denominator: add the tops)'],
                ['1/2 + 1/3', '= 3/6 + 2/6 = 5/6'],
              ],
            },
          }),
        ],
      },
      {
        title: 'Adding fractions',
        lessons: [
          v('Adding fractions with like denominators', 'EJjnEau6aeI', 197),
          v('Adding fractions with unlike denominators', 'bcCLKACsYJ0', 443),
          quiz('Fractions check', [one('Which fraction is equal to 1/2?', ['2/3', '3/6', '1/4'], 1), one('2/7 + 3/7 = ?', ['5/14', '5/7', '6/7'], 1), short('1/2 + 1/4 = ? (write it as a fraction, e.g. 3/8)', ['3/4']), tf('In 3/5, the denominator is 5.', true)]),
        ],
      },
    ],
  },
  {
    key: 'living-planet',
    instructor: 'yared',
    title: 'Our Living Planet: Plants and the Water Cycle',
    subtitle: 'Environmental science for curious young learners',
    description:
      'An environmental science course that connects what learners see every day, from teff fields to the rainy season, to the science behind it. Learners discover the parts of a plant and what each part does, then follow water as it evaporates, forms clouds and returns as rain.',
    outcomes: ['Name the parts of a plant and what each does', 'Describe the stages of the water cycle', 'Explain why the rainy season matters for farming'],
    requirements: ['None'],
    audience: 'Grade 3 to 5 learners and their teachers.',
    difficulty: 'BEGINNER',
    category: 'primary-and-middle-school',
    subject: 'Environmental Science',
    level: 'Grade 4',
    priceMinor: 0,
    introVideoId: 'ncORPosDrjI',
    state: 'PUBLISHED',
    popularity: 0.14,
    publishedDaysAgo: 75,
    sections: [
      {
        title: 'Plants',
        lessons: [v('Parts of a plant and their functions', 'v6YhghG7mzQ', 293, { preview: true }), read('Look around you', 'Find a plant near your home or school. Draw it and label the roots, stem, leaves and, if it has them, flowers and fruit. Write one sentence about what each part does for the plant. Teff, maize and coffee plants all have the same main parts.')],
      },
      {
        title: 'The water cycle',
        lessons: [v('The water cycle with Dr. Binocs', 'ncORPosDrjI', 188), v('The water cycle in detail', 'TD3XSIE4ymo', 432), quiz('Science check', [one('Which part of the plant takes in water from the soil?', ['Leaves', 'Roots', 'Flowers'], 1), one('When water turns into vapour because of the sun’s heat, it is called…', ['Condensation', 'Evaporation', 'Precipitation'], 1), tf('Rain, hail and snow are all forms of precipitation.', true)])],
      },
    ],
  },

  // ── Secondary Education ──
  {
    key: 'algebra',
    instructor: 'selam',
    title: 'Algebra Foundations: Linear Equations',
    subtitle: 'Solve one-variable equations with confidence, step by step',
    description:
      'A short, practical course for Grade 9 learners and anyone revising algebra. You will learn what a linear equation is, how to keep an equation balanced, how to solve equations with variables on both sides and how to read the slope of a line from its graph. Every section ends with practice, and the final task asks you to explain your own working.',
    outcomes: ['Explain what makes an equation linear', 'Solve one-step and two-step linear equations', 'Solve equations with the variable on both sides', 'Find the slope of a line from its graph'],
    requirements: ['Basic arithmetic with negative numbers', 'A notebook and pen'],
    audience: 'Grade 9 students, learners preparing for national examinations and adults refreshing their algebra.',
    difficulty: 'BEGINNER',
    category: 'secondary-education',
    subject: 'Mathematics',
    level: 'Grade 9',
    priceMinor: 0,
    introVideoId: 'bAerID24QJ0',
    state: 'PUBLISHED',
    featured: true,
    popularity: 0.32,
    publishedDaysAgo: 170,
    sections: [
      {
        title: 'Getting started',
        lessons: [
          v('What is a linear equation?', 'bAerID24QJ0', 448, { preview: true }),
          read('How this course works', HOW_IT_WORKS, 3, {
            pdf: {
              fileName: 'linear-equations-worked-examples.pdf',
              title: 'Linear equations: worked examples',
              heading: 'Keep the equation balanced: do the same to both sides.',
              rows: [
                ['x + 7 = 12', 'Subtract 7 from both sides: x = 5'],
                ['3x = 21', 'Divide both sides by 3: x = 7'],
                ['2x – 5 = 9', 'Add 5 to both sides: 2x = 14, so x = 7'],
                ['5x + 2 = 3x + 10', 'Subtract 3x: 2x + 2 = 10, so x = 4'],
                ['x / 4 = 6', 'Multiply both sides by 4: x = 24'],
                ['Check your answer', 'Put the value back into the original equation'],
              ],
            },
          }),
          v('One-step equations', 'DopnmxeMt-s', 366),
        ],
      },
      {
        title: 'Solving equations',
        lessons: [
          v('Two-step equations', 'Zn-GbH2S0Dk', 404),
          v('Variables on both sides', 'f15zA0PhSek', 533, { link: { title: 'Extra practice on Khan Academy', url: 'https://www.khanacademy.org/math/algebra/x2f8bb11595b61c86:solve-equations-inequalities' } }),
          quiz('Check your understanding', [
            one('Solve: x + 7 = 12', ['x = 5', 'x = 19', 'x = −5'], 0, 'Subtract 7 from both sides.'),
            one('Solve: 2x − 5 = 9', ['x = 2', 'x = 7', 'x = 14'], 1, 'Add 5 to get 2x = 14, then divide by 2.'),
            tf('In 5x + 2 = 3x + 10, the solution is x = 4.', true, '5(4) + 2 = 22 and 3(4) + 10 = 22.'),
            many('Which of these are linear equations? Select all that apply.', [['3x + 1 = 10', true], ['x² = 9', false], ['y = 2x − 4', true]], 'A linear equation has no variable raised to a power other than 1.'),
            short('Solve: x / 4 = 6. Type the number only.', ['24', 'x = 24', 'x=24'], 'Multiply both sides by 4.'),
          ]),
        ],
      },
      {
        title: 'Slope and final task',
        lessons: [
          v('Finding the slope from a graph', 'R948Tsyq4vA', 279),
          task(
            'Final task: explain your working',
            'Solve the three equations below. For each one, write every step and say in one sentence what you did to both sides.\n\n1. 4x + 3 = 19\n2. 7x − 2 = 3x + 14\n3. (x / 3) + 5 = 9\n\nYou may type your answer or upload a clear photo of your notebook (PDF, JPG or PNG).',
            'Correct answers: 40 points. Every step shown: 40 points. Clear explanation of the balancing rule: 20 points.',
            '1. x = 4 (subtract 3, divide by 4)\n2. x = 4 (subtract 3x, add 2, divide by 4)\n3. x = 12 (subtract 5, multiply by 3)\nI kept the equation balanced by doing the same operation on both sides each time.',
          ),
        ],
      },
    ],
  },
  {
    key: 'biology',
    instructor: 'yared',
    title: 'Biology: Cells, Membranes and Mitosis',
    subtitle: 'The cell topics that appear in every national exam',
    description:
      'A focused revision course on cell biology for Grade 10 to 12 learners. It covers cell organelles and their jobs, the difference between prokaryotic and eukaryotic cells, how substances cross the cell membrane and how cells divide by mitosis. Each video is followed by exam-style questions with explanations.',
    outcomes: ['Identify the main organelles and their functions', 'Compare prokaryotic and eukaryotic cells', 'Explain diffusion, osmosis and active transport', 'Describe the stages of mitosis'],
    requirements: ['Grade 9 general science'],
    audience: 'Grade 10 to 12 students preparing for the national examination.',
    difficulty: 'INTERMEDIATE',
    category: 'secondary-education',
    subject: 'Biology',
    level: 'Grade 10',
    priceMinor: 25000,
    introVideoId: '6mgkoqcm6Sg',
    state: 'PUBLISHED',
    popularity: 0.18,
    publishedDaysAgo: 95,
    sections: [
      {
        title: 'Inside the cell',
        lessons: [v('Cell organelles and structures', '6mgkoqcm6Sg', 496, { preview: true }), v('Prokaryotic vs. eukaryotic cells', 'Pxujitlv8wc', 328)],
      },
      {
        title: 'Transport and division',
        lessons: [
          v('Cell transport', 'Ptmlvtei8hw', 470),
          v('Mitosis', 'f-ldPgEfAHI', 507),
          quiz(
            'Exam practice: cells',
            [
              one('Which organelle releases energy through respiration?', ['Ribosome', 'Mitochondrion', 'Golgi body'], 1),
              one('Which cells have no nucleus?', ['Prokaryotic cells', 'Plant cells', 'Animal cells'], 0),
              one('Movement of water across a membrane from dilute to concentrated solution is…', ['Active transport', 'Osmosis', 'Endocytosis'], 1),
              tf('Mitosis produces two genetically identical daughter cells.', true),
            ],
            75,
            3,
          ),
        ],
      },
    ],
  },

  // ── Technical & Vocational ──
  {
    key: 'electrical',
    instructor: 'kebede',
    title: 'Electrical Installation Basics',
    subtitle: 'Safety, circuits and switch wiring for TVET Level I',
    description:
      'The practical foundation every electrical installation trainee needs. Start with safety on site, understand how series and parallel circuits behave, then follow step-by-step wiring of one-way and two-way light switches. Includes a printable safety checklist used in workshops and a short assessment before practical work.',
    outcomes: ['Apply basic electrical safety rules on site', 'Explain the difference between series and parallel circuits', 'Wire a one-way and a two-way lighting circuit'],
    requirements: ['Basic arithmetic', 'Access to a supervised workshop for practice'],
    audience: 'TVET Level I trainees, apprentices and anyone starting electrical installation work.',
    difficulty: 'BEGINNER',
    progression: 'SEQUENTIAL',
    category: 'technical-and-vocational',
    subject: 'Electrical Installation',
    level: 'Level I',
    priceMinor: 60000,
    introVideoId: 'ggJo6m8NZtA',
    state: 'PUBLISHED',
    featured: true,
    popularity: 0.16,
    publishedDaysAgo: 130,
    sections: [
      {
        title: 'Safety first',
        lessons: [
          v('Electrical safety basics', 'ggJo6m8NZtA', 561, {
            preview: true,
            pdf: {
              fileName: 'workshop-safety-checklist.pdf',
              title: 'Workshop safety checklist',
              heading: 'Complete every check before you touch a circuit.',
              rows: [
                ['Isolate', 'Switch off and lock the breaker; keep the key with you'],
                ['Test', 'Prove the circuit is dead with an approved tester'],
                ['Tools', 'Insulated tools only, in good condition'],
                ['PPE', 'Safety shoes, dry gloves and eye protection'],
                ['Area', 'Dry floor, no loose cables, fire extinguisher nearby'],
                ['Supervisor', 'Confirm the job with your supervisor before starting'],
              ],
            },
          }),
        ],
      },
      {
        title: 'Circuits and wiring',
        lessons: [v('Series vs. parallel circuits', '1-AjoWUWxeA', 142), v('Wiring a one-way light switch', 'IqptsH7X4RI', 320), v('Two-way switching explained', 'opoEswRp_jg', 424), quiz('Before practical work', [one('What must you do before working on a circuit?', ['Wear gloves only', 'Isolate and prove it dead', 'Ask a colleague to watch'], 1), tf('In a parallel circuit, if one lamp fails the others stay on.', true), one('Two-way switching lets you…', ['Dim a lamp', 'Control one lamp from two places', 'Use two lamps on one switch'], 1)], 80, 3)],
      },
    ],
  },
  {
    key: 'it-support',
    instructor: 'kebede',
    title: 'IT Support Fundamentals',
    subtitle: 'Hardware, troubleshooting and networks for help-desk work',
    description:
      'Start a career in IT support. Learn what every component inside a computer does, a reliable step-by-step method for troubleshooting problems, and the networking basics you need to get an office online. Built around the questions help-desk technicians in Ethiopian offices and schools answer every day.',
    outcomes: ['Identify the main computer components', 'Follow a structured troubleshooting process', 'Explain IP addresses, routers and switches'],
    requirements: ['Basic computer use'],
    audience: 'TVET IT Support learners, school ICT staff and anyone aiming for a help-desk role.',
    difficulty: 'BEGINNER',
    category: 'technical-and-vocational',
    subject: 'Information Technology Support',
    level: 'Level II',
    priceMinor: 0,
    introVideoId: 'YxcTBB6_bws',
    state: 'PUBLISHED',
    popularity: 0.24,
    publishedDaysAgo: 85,
    sections: [
      {
        title: 'Hardware',
        lessons: [v('Every computer component explained', 'YxcTBB6_bws', 271, { preview: true }), v('Top 5 troubleshooting steps', 'sJGVaJIledM', 286)],
      },
      {
        title: 'Networks',
        lessons: [
          v('Basics of networking', 'oHQvWa6J8dU', 736),
          read('The troubleshooting checklist', 'Use the same order every time: 1) Identify the problem by asking what changed. 2) Form a theory of the likely cause. 3) Test the theory. 4) Make a plan and fix it. 5) Verify the whole system works. 6) Write down what you did. Most problems are cables, power or a recent change.'),
          quiz('Help-desk check', [one('Which component stores data permanently?', ['RAM', 'SSD', 'CPU'], 1), one('A router mainly…', ['Connects different networks', 'Stores files', 'Prints documents'], 0), tf('The first troubleshooting step is to identify the problem.', true)]),
        ],
      },
    ],
  },

  // ── University ──
  {
    key: 'python',
    instructor: 'samuel',
    title: 'Programming with Python: First Steps',
    subtitle: 'Variables, decisions and loops for first-year students',
    description:
      'Your first programming course. You will write real Python from the first lesson: store values in variables, make decisions with if statements and repeat work with loops. The final task asks you to write a small program that calculates a student’s grade, the same kind of exercise used in first-year exams.',
    outcomes: ['Store and use values with variables', 'Write if, elif and else decisions', 'Repeat work with for loops', 'Write a small program from a description'],
    requirements: ['A computer, or a phone with a free online Python editor'],
    audience: 'First-year university students in computer science, engineering and any field that uses data.',
    difficulty: 'BEGINNER',
    category: 'university',
    subject: 'Computer Science',
    level: 'Year 1',
    priceMinor: 0,
    introVideoId: 'Z1Yd7upQsXY',
    state: 'PUBLISHED',
    featured: true,
    popularity: 0.36,
    publishedDaysAgo: 160,
    sections: [
      {
        title: 'Getting started',
        lessons: [
          v('What are variables?', 'Z1Yd7upQsXY', 1478, { preview: true, link: { title: 'Free online Python editor', url: 'https://www.online-python.com/' } }),
          v('Booleans and conditionals', '3wkrYGmUqMk', 550),
        ],
      },
      {
        title: 'Loops and practice',
        lessons: [
          v('For loops', 'cAkKalfEPtg', 488),
          quiz('Python check', [one('What does print(3 * "ab") show?', ['ababab', '3ab', 'Error'], 0), one('Which keyword starts a decision?', ['for', 'if', 'def'], 1), short('How many times does this loop run? for i in range(4):', ['4', 'four']), tf('Python uses indentation to group lines of code.', true)]),
          task(
            'Final task: grade calculator',
            'Write a Python program that asks for a mark between 0 and 100 and prints the grade: 85 and above "A", 70–84 "B", 50–69 "C", below 50 "F". Paste your code and the output for the marks 92, 75 and 40.',
            'Program runs: 40 points. Correct grades for all three marks: 40 points. Clear, readable code: 20 points.',
            'mark = int(input("Mark: "))\nif mark >= 85:\n    print("A")\nelif mark >= 70:\n    print("B")\nelif mark >= 50:\n    print("C")\nelse:\n    print("F")\n\nOutput: 92 → A, 75 → B, 40 → F',
          ),
        ],
      },
    ],
  },
  {
    key: 'microeconomics',
    instructor: 'tewodros',
    title: 'Principles of Microeconomics',
    subtitle: 'Opportunity cost, supply and demand, explained with local examples',
    description:
      'The core ideas of microeconomics for first-year students of economics, business and accounting. Understand opportunity cost, how supply and demand set prices and what happens when governments set price limits. Examples come from markets learners know, such as teff, coffee and fuel.',
    outcomes: ['Explain opportunity cost with examples', 'Draw and read supply and demand curves', 'Predict how prices change when supply or demand shifts'],
    requirements: ['Secondary school mathematics'],
    audience: 'First-year university students in economics, business, accounting and management.',
    difficulty: 'BEGINNER',
    category: 'university',
    subject: 'Economics',
    level: 'Year 1',
    priceMinor: 35000,
    introVideoId: 'g9aDizJpd_s',
    state: 'PUBLISHED',
    popularity: 0.17,
    publishedDaysAgo: 100,
    sections: [
      {
        title: 'Thinking like an economist',
        lessons: [v('What is opportunity cost?', 'x-hYzRncxTc', 165, { preview: true }), v('Opportunity cost in depth', 'pkEiHZAtoro', 348)],
      },
      {
        title: 'Markets',
        lessons: [
          v('Supply and demand', 'g9aDizJpd_s', 622),
          read('A local example: the price of teff', 'When rains are poor, less teff is harvested: supply falls. At the old price buyers want more than sellers have, so the price rises until the amount people want to buy matches what is available. A price ceiling set below that level would leave shelves empty instead.'),
          quiz('Markets check', [one('If supply falls and demand stays the same, the price usually…', ['Falls', 'Rises', 'Stays the same'], 1), one('Opportunity cost is…', ['The money price of a good', 'The value of the next best alternative given up', 'The total cost of production'], 1), tf('A demand curve usually slopes downwards.', true)]),
        ],
      },
    ],
  },

  // ── Graduate & Postgraduate ──
  {
    key: 'research-methods',
    instructor: 'tewodros',
    title: 'Research Methods for Your Thesis',
    subtitle: 'From a research question to a literature review',
    description:
      'A practical guide for master’s students starting a thesis. Turn a broad interest into a focused research question, choose between qualitative and quantitative approaches and write a literature review that supports your study. The graded task gives you written feedback on your own draft research question.',
    outcomes: ['Write a focused, researchable question', 'Choose an appropriate research approach', 'Structure a literature review'],
    requirements: ['Enrolled in, or preparing for, a postgraduate programme'],
    audience: 'Master’s and postgraduate diploma students preparing a thesis or research project.',
    difficulty: 'INTERMEDIATE',
    category: 'graduate-and-postgraduate',
    subject: 'Research Methods',
    level: "Master's",
    priceMinor: 50000,
    introVideoId: '71-GucBaM8U',
    state: 'PUBLISHED',
    popularity: 0.1,
    publishedDaysAgo: 140,
    sections: [
      {
        title: 'Designing your study',
        lessons: [
          v('Developing a strong research question', '71-GucBaM8U', 258, {
            preview: true,
            pdf: {
              fileName: 'research-question-checklist.pdf',
              title: 'Research question checklist',
              heading: 'A good research question passes every check below.',
              rows: [
                ['Focused', 'One clear problem, population and setting'],
                ['Researchable', 'Answerable with data you can realistically collect'],
                ['Relevant', 'Matters to your field or to practice in Ethiopia'],
                ['Original', 'Adds something to what is already known'],
                ['Feasible', 'Fits your time, budget and ethics approval'],
              ],
            },
          }),
          v('Qualitative vs. quantitative research', 'N-NQws-_t_U', 418),
        ],
      },
      {
        title: 'Writing',
        lessons: [
          v('Writing the literature review', 'o2v94gxeCMY', 751),
          task(
            'Draft your research question',
            'Write a draft research question for your thesis (or a topic you are considering). Then explain in 150–250 words: the problem it addresses, who or what you will study, whether your approach will be qualitative, quantitative or mixed, and why.',
            'Focus and clarity of the question: 40 points. Justification of the approach: 40 points. Feasibility: 20 points.',
            'Question: How does access to mobile money affect savings among smallholder farmers in the Sidama region? I will use a quantitative survey of 300 households, comparing users and non-users, because the outcome (savings) can be measured and compared statistically.',
          ),
        ],
      },
    ],
  },
  {
    key: 'statistics',
    instructor: 'tewodros',
    title: 'Statistics for Researchers: Hypothesis Testing',
    subtitle: 'P-values and confidence intervals without the fear',
    description:
      'A clear, intuitive introduction to statistical inference for postgraduate researchers. Understand the logic of hypothesis testing, what a p-value does and does not tell you, and how to read and report a confidence interval. No heavy algebra: the focus is on interpreting results correctly in your thesis.',
    outcomes: ['Explain the logic of a hypothesis test', 'Interpret p-values correctly', 'Read and report confidence intervals'],
    requirements: ['Basic descriptive statistics (mean, standard deviation)'],
    audience: 'Postgraduate students and early-career researchers who analyse data.',
    difficulty: 'INTERMEDIATE',
    category: 'graduate-and-postgraduate',
    subject: 'Statistics',
    level: "Master's",
    priceMinor: 0,
    introVideoId: 'cn4S3QqEBRg',
    state: 'PUBLISHED',
    popularity: 0.13,
    publishedDaysAgo: 60,
    sections: [
      {
        title: 'Testing ideas',
        lessons: [v('The idea behind hypothesis testing', 'cn4S3QqEBRg', 598, { preview: true }), v('P-values and significance tests', 'KS6KEWaoOOE', 478)],
      },
      {
        title: 'Estimating',
        lessons: [v('Confidence intervals, simply explained', 'ENnlSlvQHO0', 334), quiz('Inference check', [one('A p-value of 0.03 with α = 0.05 means you…', ['Accept the null hypothesis', 'Reject the null hypothesis', 'Need a bigger sample'], 1), tf('A 95% confidence interval means there is a 95% chance the sample mean is inside it.', false, 'It describes the method: 95% of such intervals contain the true population value.'), one('The null hypothesis usually states…', ['There is an effect', 'There is no effect or difference', 'The sample is biased'], 1)])],
      },
    ],
  },

  // ── Professional & Career Skills ──
  {
    key: 'excel',
    instructor: 'selam',
    title: 'Excel for Everyday Work',
    subtitle: 'Formulas, lookups and tidy sheets you can use at the office tomorrow',
    description:
      'A focused course for job seekers and office staff. You will build clean spreadsheets, write the formulas that cover most daily work (SUM, AVERAGE, IF, COUNTIF) and use VLOOKUP to combine lists. The course includes a shortcut sheet you can print and a quiz to confirm you are ready to use Excel at work.',
    outcomes: ['Set up a clean, readable spreadsheet', 'Write SUM, AVERAGE, IF and COUNTIF formulas', 'Combine two lists with VLOOKUP'],
    requirements: ['A computer with Microsoft Excel or Google Sheets'],
    audience: 'Graduates, job seekers and office staff who use spreadsheets at work.',
    difficulty: 'BEGINNER',
    category: 'professional-and-career-skills',
    subject: 'Office Productivity',
    level: 'Entry level',
    priceMinor: 45000,
    introVideoId: 'LgXzzu68j7M',
    state: 'PUBLISHED',
    featured: true,
    popularity: 0.3,
    publishedDaysAgo: 180,
    sections: [
      {
        title: 'Excel basics',
        lessons: [
          v('A tour of Excel', 'LgXzzu68j7M', 976, {
            preview: true,
            pdf: {
              fileName: 'excel-shortcut-sheet.pdf',
              title: 'Excel shortcut sheet',
              heading: 'The shortcuts and formulas used throughout this course.',
              rows: [
                ['Ctrl + Arrow', 'Jump to the edge of the data'],
                ['Ctrl + Shift + L', 'Turn filters on or off'],
                ['Alt + =', 'Insert a SUM for the cells above'],
                ['F4', 'Lock a cell reference ($A$1)'],
                ['=IF(B2>=50,"Pass","Fail")', 'Return one of two values'],
                ['=COUNTIF(C:C,"Paid")', 'Count cells that match'],
                ['=VLOOKUP(A2,Prices!A:B,2,FALSE)', 'Find a value in another list'],
              ],
            },
          }),
          v('Formulas and functions', 'Jl0Qk63z2ZY', 748),
        ],
      },
      {
        title: 'Working with lists',
        lessons: [
          v('VLOOKUP in practice', 'd3BYVQ6xIE4', 1310),
          quiz(
            'Are you ready for work?',
            [
              one('Which formula adds the values in B2 to B10?', ['=SUM(B2:B10)', '=ADD(B2:B10)', '=TOTAL(B2,B10)'], 0),
              tf('Pressing F4 while editing a reference makes it absolute ($A$1).', true),
              one('What does FALSE mean at the end of a VLOOKUP?', ['Find an exact match', 'Ignore errors', 'Search from the bottom'], 0),
              one('Which function counts cells that meet one condition?', ['COUNTIF', 'SUMIF', 'LOOKUP'], 0),
            ],
            75,
            3,
          ),
        ],
      },
    ],
  },
  {
    key: 'get-hired',
    instructor: 'samuel',
    title: 'Get Hired: CV and Interview Skills',
    subtitle: 'Write a CV that gets read and answer interview questions with confidence',
    description:
      'Practical job-search skills for graduates and career changers. Learn what employers look for in a CV, how to structure yours so it is read in seconds, and how to answer the questions every interview starts with. Includes a CV checklist to use before every application.',
    outcomes: ['Structure a clear, one-to-two page CV', 'Answer "Tell me about yourself" confidently', 'Prepare for common interview questions'],
    requirements: ['None'],
    audience: 'Final-year students, recent graduates and anyone applying for jobs.',
    difficulty: 'BEGINNER',
    category: 'professional-and-career-skills',
    subject: 'Communication',
    level: 'Entry level',
    priceMinor: 0,
    introVideoId: '_fP43gcBywU',
    state: 'PUBLISHED',
    popularity: 0.34,
    publishedDaysAgo: 90,
    sections: [
      {
        title: 'Your CV',
        lessons: [
          v('How to write a CV', '_fP43gcBywU', 638, {
            preview: true,
            pdf: {
              fileName: 'cv-checklist.pdf',
              title: 'CV checklist',
              heading: 'Check every item before you send an application.',
              rows: [
                ['Length', 'One page for graduates, two at most for experienced staff'],
                ['Top third', 'Name, phone, email and a 3-line profile'],
                ['Experience', 'Newest first, with results, not only duties'],
                ['Education', 'Degree, institution, year and CGPA if strong'],
                ['Tailoring', 'Match the words used in the job advert'],
                ['File', 'PDF named Firstname-Lastname-CV.pdf'],
              ],
            },
          }),
        ],
      },
      {
        title: 'The interview',
        lessons: [v('Tell me about yourself', 'kayOhGRcNt4', 426), v('Five tips to ace an interview', 'DHDrj0_bMQ0', 312), quiz('Interview check', [one('A good answer to "Tell me about yourself" focuses on…', ['Your family background', 'Your relevant experience and why you fit the role', 'Your hobbies'], 1), tf('You should send the same CV to every employer.', false), one('Which file format is safest for sending a CV?', ['PDF', 'Photo of a printed page', 'Text message'], 0)])],
      },
    ],
  },

  // ── Business & Entrepreneurship ──
  {
    key: 'small-business',
    instructor: 'rahel',
    title: 'Start Your Small Business',
    subtitle: 'Test your idea and plan your business on one page',
    description:
      'For anyone with a business idea and limited money. Learn how to test whether customers really want your product before investing, and how to describe your whole business on one page with the Business Model Canvas. The graded task gives you feedback on your own canvas.',
    outcomes: ['Test a business idea with real customers cheaply', 'Complete a Business Model Canvas', 'Identify your first customers and costs'],
    requirements: ['A business idea, even a rough one'],
    audience: 'New entrepreneurs, students with a business idea and anyone planning a side business.',
    difficulty: 'BEGINNER',
    category: 'business-and-entrepreneurship',
    subject: 'Entrepreneurship',
    level: 'Idea stage',
    priceMinor: 0,
    introVideoId: 'Gj5isSWEPB8',
    state: 'PUBLISHED',
    popularity: 0.22,
    publishedDaysAgo: 115,
    sections: [
      {
        title: 'Test your idea',
        lessons: [v('Starting a business from scratch', 'Gj5isSWEPB8', 810, { preview: true }), v('Validate your business idea', 'QaoVWtLX038', 528)],
      },
      {
        title: 'Plan on one page',
        lessons: [
          v('The Business Model Canvas explained', 'QoAOzMTLP5s', 140),
          v('Nine steps to a complete canvas', 'IP0cUBWTgpY', 581),
          task(
            'Your Business Model Canvas',
            'Complete a Business Model Canvas for your idea. For each of the nine blocks write two or three short points. Then write one paragraph: what is the riskiest assumption in your canvas, and how will you test it this month for less than 1,000 ETB?',
            'All nine blocks completed: 40 points. Clear customer segment and value proposition: 30 points. Realistic test of the riskiest assumption: 30 points.',
            'Customer segment: university students in Hawassa. Value proposition: affordable printed lecture notes delivered to the dorm… Riskiest assumption: students will pay 50 ETB per set. Test: pre-sell 20 sets through a Telegram group before printing.',
          ),
        ],
      },
    ],
  },
  {
    key: 'bookkeeping',
    instructor: 'rahel',
    title: 'Bookkeeping and Cash Flow for Small Businesses',
    subtitle: 'Know where your money goes and stay in business',
    description:
      'Many profitable small businesses close because they run out of cash. This course teaches simple bookkeeping you can keep in an exercise book or a spreadsheet, how to read a profit and loss statement, and how to manage cash flow so you can always pay suppliers, rent and staff.',
    outcomes: ['Keep simple daily records of income and expenses', 'Read a profit and loss statement', 'Plan cash flow for the next three months'],
    requirements: ['Running, or about to start, a small business'],
    audience: 'Shop owners, traders, cooperatives and small business managers.',
    difficulty: 'BEGINNER',
    category: 'business-and-entrepreneurship',
    subject: 'Financial Management',
    level: 'Early-stage business',
    priceMinor: 30000,
    introVideoId: 'pKpdibyljR4',
    state: 'PUBLISHED',
    popularity: 0.14,
    publishedDaysAgo: 70,
    sections: [
      {
        title: 'Records',
        lessons: [v('Bookkeeping basics', 'pKpdibyljR4', 836, { preview: true }), v('The income statement in two minutes', 'wcvyJhRUpno', 441)],
      },
      {
        title: 'Cash flow',
        lessons: [
          v('Managing cash flow', 'hJrhsNr38nc', 482),
          read('A daily habit', 'At the end of every day write three numbers: cash at the start, money in, money out. Keep receipts in one envelope per month. Once a week, add up the totals. This 10-minute habit is enough to see which products make money and when cash will be tight.'),
          quiz('Money check', [one('Profit is…', ['All money received', 'Income minus expenses', 'Cash in the bank'], 1), tf('A business can be profitable and still run out of cash.', true), one('Which record helps you see when cash will be tight?', ['A cash flow forecast', 'A customer list', 'A price list'], 0)]),
        ],
      },
    ],
  },
  {
    key: 'marketing',
    instructor: 'rahel',
    title: 'Digital Marketing Basics for Small Businesses',
    subtitle: 'Reach customers online on a small budget',
    description:
      'An introduction for small business owners in Ethiopia: what digital marketing is, which channels matter for a local business, and how to plan your first month of posts on Telegram, Facebook and TikTok without spending much money.',
    outcomes: ['Explain the main digital marketing channels', 'Choose the right channel for a local business', 'Plan a simple one-month content calendar'],
    requirements: ['A smartphone'],
    audience: 'Small business owners, shop managers and new entrepreneurs.',
    difficulty: 'BEGINNER',
    category: 'business-and-entrepreneurship',
    subject: 'Marketing and Sales',
    level: 'Early-stage business',
    priceMinor: 0,
    introVideoId: 'vR2OP8B0JbQ',
    state: 'PENDING',
    popularity: 0,
    publishedDaysAgo: 0,
    sections: [
      {
        title: 'Foundations',
        lessons: [
          v('Digital marketing in five minutes', 'vR2OP8B0JbQ', 323, { preview: true }),
          v('Digital marketing 101', 'CBUF5V4iNgU', 1165),
          read('Choosing your first channel', 'Start where your customers already are. For most local businesses in Ethiopia that means a Telegram channel for announcements and offers, and a Facebook page so people can find your location and opening hours. Post three times a week, answer every message the same day, and track which posts bring people to your shop.', 4),
        ],
      },
    ],
  },

  // ── Lifelong Learning ──
  {
    key: 'personal-finance',
    instructor: 'mekdes',
    title: 'Personal Finance: Budget, Save and Plan',
    subtitle: 'Take control of your monthly income, whatever its size',
    description:
      'Simple, practical money skills for everyone. Build a monthly budget that works on any income, start an emergency fund, and make saving automatic using equb, a savings account or mobile money. Includes a printable budget planner.',
    outcomes: ['Build a monthly budget', 'Start and grow an emergency fund', 'Choose a saving method that suits you'],
    requirements: ['None'],
    audience: 'Students, young professionals and families who want to manage money better.',
    difficulty: 'BEGINNER',
    category: 'lifelong-learning',
    subject: 'Personal Finance',
    level: null,
    priceMinor: 0,
    introVideoId: 'OdYxJBuglhs',
    state: 'PUBLISHED',
    popularity: 0.26,
    publishedDaysAgo: 80,
    sections: [
      {
        title: 'Budgeting',
        lessons: [
          v('How to save and budget as a beginner', 'OdYxJBuglhs', 977, {
            preview: true,
            pdf: {
              fileName: 'monthly-budget-planner.pdf',
              title: 'Monthly budget planner',
              heading: 'Write your plan at the start of the month and compare it at the end.',
              rows: [
                ['Income', 'Salary, business income, support from family'],
                ['Needs (about 50%)', 'Rent, food, transport, school fees, utilities'],
                ['Savings (at least 20%)', 'Emergency fund first, then goals'],
                ['Wants (about 30%)', 'Eating out, clothes, entertainment'],
                ['Equb or savings account', 'Pay yourself first on payday'],
              ],
            },
          }),
        ],
      },
      {
        title: 'Saving',
        lessons: [v('Why you need an emergency fund', 'RR6Omyqw8Og', 202), v('Emergency funds for beginners', '-B51IXRO_Jk', 299), quiz('Money habits check', [one('An emergency fund is for…', ['Holidays', 'Unexpected costs such as medical bills', 'Buying shares'], 1), tf('It is best to save whatever is left at the end of the month.', false, 'Pay yourself first: save on payday.'), one('A common first target for an emergency fund is…', ['One week of expenses', 'Three months of expenses', 'Ten years of income'], 1)])],
      },
    ],
  },
  {
    key: 'english',
    instructor: 'mekdes',
    title: 'Everyday English Conversation',
    subtitle: 'Introduce yourself and keep a conversation going',
    description:
      'Speak English with more confidence in everyday situations. Learn how to introduce yourself naturally, the phrases fluent speakers use to keep a conversation moving and fifty common expressions for daily life. Ideal practice before interviews, university or travel.',
    outcomes: ['Introduce yourself naturally', 'Use phrases that keep a conversation going', 'Recognise and use common everyday expressions'],
    requirements: ['Basic English reading'],
    audience: 'Learners at a basic or intermediate level who want to speak more confidently.',
    difficulty: 'ALL_LEVELS',
    category: 'lifelong-learning',
    subject: 'Languages',
    level: null,
    priceMinor: 0,
    introVideoId: 'QgjkjsqAzvo',
    state: 'PUBLISHED',
    popularity: 0.3,
    publishedDaysAgo: 145,
    sections: [
      {
        title: 'Meeting people',
        lessons: [v('How to introduce yourself', 'QgjkjsqAzvo', 996, { preview: true }), read('Practise out loud', 'Record yourself on your phone introducing yourself in 30 seconds: your name, where you are from, what you do or study and one thing you enjoy. Listen back, then record it again more slowly and clearly. Repeat every day this week.')],
      },
      {
        title: 'Conversation',
        lessons: [v('Phrases to keep a conversation going', 'Wwv4IgL0aJY', 841), v('50 common English phrases', 'bj5btO2nvt8', 621), quiz('Conversation check', [one('Which phrase asks someone to repeat something politely?', ['What?', 'Sorry, could you say that again?', 'Speak!'], 1), one('"What do you do?" usually asks about your…', ['Hobbies', 'Job or studies', 'Daily routine'], 1), tf('"Nice to meet you" is used when you meet someone for the first time.', true)])],
      },
    ],
  },

  // ── Instructor work in progress ──
  {
    key: 'sql-draft',
    instructor: 'samuel',
    title: 'SQL for Data Analysis',
    subtitle: 'Query real data with SELECT, WHERE and GROUP BY',
    description: 'Draft course: work in progress.',
    outcomes: [],
    requirements: [],
    audience: '',
    difficulty: 'BEGINNER',
    category: 'professional-and-career-skills',
    subject: 'Data Analysis',
    level: 'Entry level',
    priceMinor: 0,
    introVideoId: 'Z1Yd7upQsXY',
    state: 'DRAFT',
    popularity: 0,
    publishedDaysAgo: 0,
    sections: [{ title: 'Getting started', lessons: [read('What is SQL?', 'SQL is the language used to ask questions of databases. In this course you will query a sample sales database.')] }],
  },
];

/** Learning paths, created and published by the administrator. */
export const PATHS = [
  { title: 'Job-Ready Office Skills', summary: 'Write a strong CV, use Excel confidently and speak English at work: the three skills employers ask for most.', category: 'professional-and-career-skills', level: 'Entry level', courses: ['get-hired', 'excel', 'english'] },
  { title: 'Start and Run a Small Business', summary: 'Test your idea, plan it on one page and keep your money in order from the first day of trading.', category: 'business-and-entrepreneurship', level: 'Idea stage', courses: ['small-business', 'bookkeeping', 'personal-finance'] },
  { title: 'First-Year University Foundations', summary: 'The programming, economics and statistics foundations that first-year students in most faculties need.', category: 'university', level: 'Year 1', courses: ['python', 'microeconomics', 'statistics'] },
];
