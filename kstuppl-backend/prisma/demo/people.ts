import type { InstructorKey } from './catalog.js';

export const INSTRUCTORS: Record<InstructorKey, { name: string; headline: string; bio: string; expertise: string; website?: string }> = {
  selam: {
    name: 'Selam Bekele',
    headline: 'Mathematics teacher and spreadsheet trainer',
    bio: 'Selam has taught secondary mathematics in Addis Ababa for eight years and runs evening Excel classes for office staff. She designs short lessons with plenty of practice and believes every learner can do mathematics with the right explanation.',
    expertise: 'Secondary mathematics, Microsoft Excel',
  },
  meron: {
    name: 'Meron Assefa',
    headline: 'Kindergarten teacher and early literacy specialist',
    bio: 'Meron has led a kindergarten classroom in Bahir Dar for ten years and trains new early-years teachers. Her lessons use songs, movement and everyday objects so that parents can continue the learning at home.',
    expertise: 'Early literacy, early numeracy, play-based learning',
  },
  yared: {
    name: 'Yared Mulugeta',
    headline: 'Biology and environmental science teacher',
    bio: 'Yared teaches biology to Grade 10 to 12 students in Hawassa and has helped prepare learners for the national examination for over a decade. He connects science to farming, health and the environment learners see every day.',
    expertise: 'Biology, environmental science, exam preparation',
  },
  kebede: {
    name: 'Kebede Worku',
    headline: 'TVET trainer in electrical installation and IT support',
    bio: 'Kebede is a certified Level IV electrician and trainer at a polytechnic college in Adama. He has supervised workshop training for hundreds of TVET learners and also runs the college’s IT help desk.',
    expertise: 'Electrical installation, workplace safety, IT support',
  },
  samuel: {
    name: 'Samuel Girma',
    headline: 'Software engineer and career mentor',
    bio: 'Samuel builds software for a fintech company in Addis Ababa and mentors graduates entering the technology sector. He teaches programming the way it is used at work and helps young people prepare for their first job interviews.',
    expertise: 'Python, data analysis, careers in technology',
    website: 'https://example.com/samuel-girma',
  },
  tewodros: {
    name: 'Dr. Tewodros Alemu',
    headline: 'Associate professor of economics and research methods',
    bio: 'Dr. Tewodros teaches economics and research methods at a public university and has supervised more than forty master’s theses. His courses focus on clear thinking, sound methods and writing that examiners enjoy reading.',
    expertise: 'Microeconomics, research methods, applied statistics',
  },
  rahel: {
    name: 'Rahel Tesfaye',
    headline: 'Small business adviser and founder',
    bio: 'Rahel founded a successful catering business in Mekelle and now advises small enterprises and cooperatives on planning, bookkeeping and marketing. She teaches the practical habits that keep small businesses alive.',
    expertise: 'Entrepreneurship, small business finance, marketing',
  },
  mekdes: {
    name: 'Mekdes Haile',
    headline: 'Financial literacy coach and English teacher',
    bio: 'Mekdes taught English for twelve years before becoming a financial literacy coach for women’s savings groups. She makes money skills and spoken English approachable for learners of every age and background.',
    expertise: 'Personal finance, English conversation',
  },
};

export const FIRST_NAMES = ['Bethlehem', 'Natnael', 'Eden', 'Kaleb', 'Ruth', 'Yohannes', 'Tsion', 'Biniam', 'Mahlet', 'Henok', 'Selamawit', 'Robel', 'Hiwot', 'Dagim', 'Saron', 'Michael', 'Meseret', 'Nahom', 'Feven', 'Ermias', 'Kidist', 'Abenezer', 'Rediet', 'Fitsum', 'Lidya', 'Eyob', 'Blen', 'Surafel', 'Tigist', 'Amanuel', 'Hanna', 'Mulugeta', 'Sara', 'Yonatan', 'Helen', 'Bereket'];
export const LAST_NAMES = ['Tadesse', 'Kebede', 'Alemu', 'Getachew', 'Abebe', 'Tesfaye', 'Mengistu', 'Wolde', 'Desta', 'Bekele', 'Negash', 'Ayele', 'Haile', 'Gebre', 'Fikre', 'Lemma', 'Mesfin', 'Tefera'];
export const CITIES = ['Addis Ababa', 'Addis Ababa', 'Addis Ababa', 'Adama', 'Bahir Dar', 'Hawassa', 'Mekelle', 'Gondar', 'Dire Dawa', 'Jimma', 'Dessie', 'Axum', 'Debre Markos', 'Arba Minch'];
export const GOALS = ['Pass the national examination', 'Get my first job', 'Improve at work', 'Start a business', 'Prepare for university', 'Learn something new', 'Help my children learn'];

export const REVIEWS: Record<3 | 4 | 5, string[]> = {
  5: [
    'Clear, short lessons and the quiz helped me check myself. Exactly what I needed.',
    'The best explanation of this topic I have found. I finally understand it.',
    'Practical and well organised. I used what I learned the very next week.',
    'Excellent course. The handout alone was worth it.',
    'I watched on my phone during my commute. Short videos made it easy to keep going.',
    'Very good teacher, very good examples. I recommend it to my friends.',
    'Simple language and real examples from Ethiopia. Thank you!',
    '',
  ],
  4: [
    'Good course overall. I would like a few more practice questions.',
    'Helpful and clear. Some videos are a bit long but the content is good.',
    'Well structured. The certificate is a nice bonus for my CV.',
    'Useful for revision. I hope more sections are added later.',
    '',
  ],
  3: ['Good content, but I needed more examples in Amharic.', 'Okay as an introduction. I expected more depth.'],
};

export const CONTACT_MESSAGES = [
  { name: 'Abebech Tadesse', topic: 'Payments', message: 'I paid with Telebirr for the Biology course but I want to know if I can also pay for my sister from my account. Is there a family option?' },
  { name: 'Girma Woldemariam', topic: 'Partnership', message: 'Our school in Dessie would like to use your courses for Grade 9 and 10 students. Do you offer group access or a school licence?' },
  { name: 'Tsehay Mekonnen', topic: 'Teaching', message: 'I am a nurse educator and would like to publish a course on first aid. What are the steps to become an instructor?' },
];
