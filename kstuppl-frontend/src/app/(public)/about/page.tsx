import type { Metadata } from 'next';
import Link from 'next/link';
import { EditorialPage } from '@/components/shared/editorial-page';

export const metadata: Metadata = { title: 'About', description: 'PERFECT KSTUPPL is an education initiative by PERFECT HUB: one hub for every level, every skill and every opportunity.' };

export default function AboutPage() {
  return (
    <EditorialPage
      eyebrow="About PERFECT KSTUPPL"
      title="One hub. Every level. Every skill. Every opportunity."
      lead={<p>PERFECT KSTUPPL is an education initiative by PERFECT HUB. Our aim is simple to state and demanding to deliver: knowledge without boundaries for learners in Ethiopia and beyond.</p>}
    >
      <h2>Why we are building it</h2>
      <p>
        A learner’s education rarely happens in one place. Early literacy, school subjects, national examinations, technical and vocational training, university study, professional skills and entrepreneurship are usually spread across
        separate providers, each with its own account and records. PERFECT KSTUPPL brings these stages into one connected learning experience, with one learner identity and one record of achievement.
      </p>
      <h2>What the platform offers today</h2>
      <ul>
        <li>Courses organised by education level, grade, subject and language, from early learning to lifelong learning.</li>
        <li>Video lessons, readings and downloadable resources, with progress saved so learners can resume where they stopped.</li>
        <li>Quizzes, assignments and projects graded by instructors, with written feedback.</li>
        <li>Learning paths that sequence courses towards a goal.</li>
        <li>Certificates of completion with a public verification code.</li>
        <li>Free courses, and one-time course purchases in Ethiopian birr.</li>
      </ul>
      <h2>How we maintain quality</h2>
      <p>
        Instructors apply before they can teach. Every course is reviewed by the PERFECT KSTUPPL team before it is published, and reviewed again when significant changes are made. Learners can rate and review the courses they
        take, and the team moderates reviews to keep them honest and respectful.
      </p>
      <h2>What our certificates mean</h2>
      <p>
        PERFECT KSTUPPL certificates confirm that a learner completed every requirement of a course. They are not accredited degrees or diplomas unless a course explicitly states an accreditation that exists.
      </p>
      <h2>Children and young learners</h2>
      <p>
        Early-learning content is designed for use with a parent, guardian or teacher. Accounts are held by adults; we do not offer child-directed accounts until guardian consent, privacy and safeguarding measures are in place.
      </p>
      <h2>Get in touch</h2>
      <p>
        We welcome questions from learners, teachers, schools and partners. <Link href="/contact">Contact the team</Link>, or <Link href="/teach">find out how to teach</Link>.
      </p>
    </EditorialPage>
  );
}
