import type { Metadata } from 'next';
import Link from 'next/link';
import { EditorialPage } from '@/components/shared/editorial-page';
import { Notice } from '@/components/ui/display';

export const metadata: Metadata = { title: 'Privacy notice' };

export default function PrivacyPage() {
  return (
    <EditorialPage
      eyebrow="Legal"
      title="Privacy notice"
      lead={<p>This notice explains what personal information PERFECT KSTUPPL collects, why, and the choices you have.</p>}
      aside={
        <Notice tone="gold" title="Pre-launch version">
          This notice is pending review by legal counsel and may change before public launch.
        </Notice>
      }
    >
      <h2>Information we collect</h2>
      <ul>
        <li>
          <strong>Account information:</strong> your name, email address, phone number, nearest branch, password (stored only as a secure one-way hash), preferred language and the learning interests you choose during onboarding.
        </li>
        <li>
          <strong>Learning records:</strong> enrollments, lesson progress, quiz attempts, assignment submissions, grades, feedback, reviews and certificates.
        </li>
        <li>
          <strong>Training records:</strong> if you study at a branch, your student ID, programs, payments and progress, and the details you give the office, such as date of birth, address, education, experience and an emergency contact.
        </li>
        <li>
          <strong>Payment records:</strong> orders, amounts, payment status and the provider’s transaction reference. Card and mobile-money details are handled by the payment provider and are not stored by us.
        </li>
        <li>
          <strong>Technical information:</strong> sign-in sessions (device type and IP address) for security, and server logs used to keep the service reliable.
        </li>
      </ul>
      <h2>How we use it</h2>
      <p>We use this information to provide your courses, track progress, grade assessments, issue and verify certificates, process payments and refunds, send service emails and text messages (registration, receipts and payment reminders), keep accounts secure and improve the platform. We do not sell personal information.</p>
      <h2>Who can see it</h2>
      <ul>
        <li>Instructors can see the names, progress and submissions of learners in their own courses.</li>
        <li>Authorised PERFECT KSTUPPL staff can access records needed for support, review, finance and safety, and their actions are logged.</li>
        <li>Anyone with a certificate’s verification code can see the course, issue date and either your name or your initials — you choose which.</li>
        <li>Service providers process data on our behalf: video hosting (YouTube), payments (Chapa), email delivery, text messages (Geez SMS) and file storage.</li>
      </ul>
      <h2>Embedded videos</h2>
      <p>Lesson videos are embedded from YouTube in privacy-enhanced mode. YouTube may process information about your viewing according to its own policies.</p>
      <h2>Children</h2>
      <p>Anyone who creates an account online must be 18 or older. Early-learning content is intended for use by parents, guardians and teachers with children.</p>
      <p>Our branches also register younger students for training, together with a parent or guardian. For them we keep the same training record as for adults, and a parent or guardian may ask the branch to see, correct or delete it.</p>
      <h2>Your choices</h2>
      <p>
        You can update your profile, change your password, sign out other devices and choose how your name appears on certificates from your account. To request a copy or deletion of your data, <Link href="/contact">contact us</Link> using the
        Privacy topic. Some records, such as payment records, must be retained for legal and accounting purposes.
      </p>
      <h2>Security and retention</h2>
      <p>We use encrypted connections, hashed passwords, short-lived sign-in tokens, access controls and audit logs. We keep information for as long as your account is active and as required by law.</p>
    </EditorialPage>
  );
}
