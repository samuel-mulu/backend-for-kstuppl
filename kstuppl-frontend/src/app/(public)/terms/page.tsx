import type { Metadata } from 'next';
import Link from 'next/link';
import { EditorialPage } from '@/components/shared/editorial-page';
import { Notice } from '@/components/ui/display';

export const metadata: Metadata = { title: 'Terms of use' };

export default function TermsPage() {
  return (
    <EditorialPage
      eyebrow="Legal"
      title="Terms of use"
      lead={<p>These terms explain how PERFECT KSTUPPL, an education initiative by PERFECT HUB, may be used by learners, instructors and visitors.</p>}
      aside={
        <Notice tone="gold" title="Pre-launch version">
          These terms are pending review by legal counsel and may change before public launch. Material changes will be announced to account holders.
        </Notice>
      }
    >
      <h2>1. Accounts</h2>
      <p>You must be at least 18 years old to create an account. You are responsible for the accuracy of your account information and for keeping your password confidential. Tell us promptly if you believe your account has been used without your permission.</p>
      <p>Parents, guardians and teachers may use early-learning content together with children. Children may not hold their own accounts.</p>
      <h2>2. Learning and course access</h2>
      <p>Enrolling in a free course, or purchasing a paid course, gives you a personal, non-transferable right to access that course for your own learning while your account is in good standing and the course remains available. You may not share, resell or redistribute course materials.</p>
      <h2>3. Payments and refunds</h2>
      <p>Prices are shown in Ethiopian birr. Payments are processed by our payment provider, and access is granted only once the provider confirms the payment. Refunds may be requested within the refund period displayed on the <Link href="/pricing">pricing page</Link>. When a refund is approved, access to the course ends.</p>
      <h2>4. Assessments and academic integrity</h2>
      <p>Quizzes, assignments and projects must be your own work. Submitting work that is not your own, or attempting to interfere with assessments, may lead to the removal of results, certificates or account access.</p>
      <h2>5. Certificates</h2>
      <p>Certificates confirm completion of a PERFECT KSTUPPL course. They are not accredited academic qualifications unless a course explicitly states an existing accreditation. Certificates obtained through misconduct, or issued in error, may be revoked; the verification page will then show them as revoked.</p>
      <h2>6. Instructors</h2>
      <p>Instructors must hold the rights to all material they publish, including videos, images and documents, and must ensure their content is accurate and appropriate for its stated audience. PERFECT KSTUPPL reviews courses before publication and may decline, unpublish or archive courses that do not meet its standards.</p>
      <h2>7. Reviews and communications</h2>
      <p>Reviews must be honest, relevant and respectful. We may hide reviews or messages that are abusive, misleading or unrelated to the course.</p>
      <h2>8. Acceptable use</h2>
      <p>Do not attempt to gain unauthorised access to the platform or other accounts, disrupt the service, scrape content at scale, or use the platform for unlawful purposes.</p>
      <h2>9. Changes and availability</h2>
      <p>We work to keep the platform available and accurate but cannot guarantee uninterrupted service. We may update these terms; continued use after an update means you accept the revised terms.</p>
      <h2>10. Contact</h2>
      <p>
        Questions about these terms can be sent through our <Link href="/contact">contact page</Link>.
      </p>
    </EditorialPage>
  );
}
