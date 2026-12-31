'use client';

import * as D from '@radix-ui/react-dialog';
import {
  Award,
  BarChart3,
  BookMarked,
  BookOpen,
  Building2,
  ClipboardCheck,
  Compass,
  CreditCard,
  FileSearch,
  FolderTree,
  GraduationCap,
  Home,
  Inbox,
  IdCard,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Library,
  ListChecks,
  Mail,
  Megaphone,
  Menu as MenuIcon,
  MessageSquare,
  MessageSquareText,
  Presentation,
  Receipt,
  RotateCcw,
  ScrollText,
  Server,
  Settings,
  ShieldCheck,
  Star,
  UserCheck,
  UserCircle,
  Users,
  Wallet,
  X,
  type LucideIcon,
  CalendarDays,
  School,
  Clock,
  UserRoundCheck,
  MessagesSquare,
  LibraryBig,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { EmptyState, Spinner } from '@/components/ui/display';
import type { Me, Role } from '@/lib/api/types';
import { adminHome, hasPermission, hasRole, useMe, usesAdmin } from '@/lib/auth/use-session';
import { LiveUpdates } from '@/lib/live/live-updates';
import { cn } from '@/lib/utils/format';
import { ChatBadge } from './chat-badge';
import { NotificationBell } from './notification-bell';
import { UserMenu } from './user-menu';

export type Area = 'learner' | 'instructor' | 'admin' | 'account';
interface NavItem {
  href: string;
  label: string;
  /** Message key in `shell` (learner navigation is translated; staff areas stay in English for now). */
  key?: string;
  icon: LucideIcon;
  /** Shown to accounts holding this permission, or any one of a list. */
  permission?: string | string[];
  exact?: boolean;
}
interface NavGroup {
  title?: string;
  titleKey?: string;
  items: NavItem[];
}

const LEARNER: NavGroup[] = [
  {
    items: [
      { href: '/learning', label: 'Overview', key: 'overview', icon: LayoutDashboard, exact: true },
      { href: '/learning/courses', label: 'My courses', key: 'myCourses', icon: BookOpen },
      { href: '/learning/programs', label: 'Training programs', key: 'programs', icon: Presentation },
      { href: '/learning/attendance', label: 'Attendance', key: 'attendance', icon: ClipboardCheck },
      { href: '/learning/chat', label: 'Chat', key: 'chat', icon: MessagesSquare },
      { href: '/learning/library', label: 'Library', key: 'library', icon: LibraryBig },
      { href: '/learning/paths', label: 'Learning paths', key: 'paths', icon: Compass },
      { href: '/learning/assessments', label: 'Assessments', key: 'assessments', icon: ListChecks },
      { href: '/learning/certificates', label: 'Certificates', key: 'certificates', icon: Award },
      { href: '/learning/orders', label: 'Orders & payments', key: 'orders', icon: Receipt },
    ],
  },
  {
    title: 'Account',
    titleKey: 'account',
    items: [
      { href: '/notifications', label: 'Notifications', key: 'notifications', icon: Inbox },
      { href: '/account', label: 'Profile & security', key: 'profileSecurity', icon: UserCircle },
      { href: '/courses', label: 'Explore courses', key: 'exploreCourses', icon: Library },
    ],
  },
];

const INSTRUCTOR: NavGroup[] = [
  {
    items: [
      { href: '/instructor', label: 'Overview', icon: LayoutDashboard, exact: true },
      { href: '/instructor/classes', label: 'My classes', icon: CalendarDays },
      { href: '/instructor/time-clock', label: 'Time clock', icon: Clock },
      { href: '/instructor/chat', label: 'Chat', icon: MessagesSquare },
      { href: '/instructor/library', label: 'Library', icon: LibraryBig },
      { href: '/instructor/courses', label: 'My courses', icon: BookMarked },
      { href: '/instructor/submissions', label: 'Grading queue', icon: ClipboardCheck },
      { href: '/instructor/analytics', label: 'Analytics', icon: BarChart3 },
    ],
  },
  {
    title: 'Account',
    items: [
      { href: '/instructor/profile', label: 'Teaching profile', icon: GraduationCap },
      { href: '/notifications', label: 'Notifications', icon: Inbox },
      { href: '/account', label: 'Profile & security', icon: UserCircle },
      { href: '/learning', label: 'My learning', icon: BookOpen },
    ],
  },
];

const ADMIN: NavGroup[] = [
  {
    title: 'Overview',
    items: [
      { href: '/admin', label: 'Overview', icon: LayoutDashboard, exact: true, permission: 'reports.view' },
      { href: '/admin/time-clock', label: 'My time clock', icon: Clock },
      { href: '/admin/chat', label: 'Chat', icon: MessagesSquare },
      { href: '/admin/library', label: 'Library', icon: LibraryBig },
    ],
  },
  {
    title: 'Office',
    items: [
      { href: '/admin/students', label: 'Students', icon: IdCard, permission: ['students.manage', 'payments.record', 'sms.send'] },
      { href: '/admin/student-payments', label: 'Student payments', icon: Wallet, permission: ['payments.record', 'payments.void', 'accounting.manage'] },
      { href: '/admin/classes', label: 'Classes', icon: School, permission: ['classes.manage', 'attendance.manage'] },
      { href: '/admin/timetable', label: 'Timetable', icon: CalendarDays, permission: ['classes.manage', 'attendance.manage'] },
      { href: '/admin/attendance', label: 'Student attendance', icon: ClipboardCheck, permission: 'attendance.manage' },
      { href: '/admin/staff-attendance', label: 'Staff attendance', icon: UserRoundCheck, permission: 'attendance.manage' },
      { href: '/admin/sms', label: 'SMS', icon: MessageSquare, permission: ['sms.send', 'sms.manage'] },
      { href: '/admin/programs', label: 'Programs', icon: Presentation, permission: 'office.manage' },
      { href: '/admin/office', label: 'Office setup', icon: Building2, permission: 'office.manage' },
    ],
  },
  {
    title: 'Finance',
    items: [
      { href: '/admin/accounting', label: 'Income & expenses', icon: Landmark, permission: 'accounting.manage' },
      { href: '/admin/finance', label: 'Finance report', icon: BarChart3, permission: ['accounting.manage', 'finance.view'] },
    ],
  },
  {
    title: 'People',
    items: [
      { href: '/admin/users', label: 'Users & invitations', icon: Users, permission: 'users.manage' },
      { href: '/admin/applications', label: 'Instructor applications', icon: UserCheck, permission: 'users.manage' },
    ],
  },
  { title: 'Education', items: [{ href: '/admin/taxonomy', label: 'Education structure', icon: FolderTree, permission: 'taxonomy.manage' }] },
  {
    title: 'Content',
    items: [
      { href: '/admin/courses', label: 'Courses & review', icon: BookMarked, permission: 'courses.review' },
      { href: '/admin/paths', label: 'Learning paths', icon: Compass, permission: 'paths.manage' },
    ],
  },
  {
    title: 'Learning',
    items: [
      { href: '/admin/enrollments', label: 'Enrollments', icon: GraduationCap, permission: 'enrollments.manage' },
      { href: '/admin/reviews', label: 'Course reviews', icon: Star, permission: 'communication.manage' },
    ],
  },
  {
    title: 'Online sales',
    items: [
      { href: '/admin/orders', label: 'Orders & payments', icon: CreditCard, permission: 'finance.view' },
      { href: '/admin/refunds', label: 'Refunds', icon: RotateCcw, permission: 'finance.view' },
    ],
  },
  { title: 'Certification', items: [{ href: '/admin/certificates', label: 'Certificates', icon: Award, permission: 'certificates.manage' }] },
  {
    title: 'Communication',
    items: [
      { href: '/admin/announcements', label: 'Announcements', icon: Megaphone, permission: 'communication.manage' },
      { href: '/admin/messages', label: 'Contact messages', icon: Mail, permission: 'communication.manage' },
    ],
  },
  { title: 'Analytics', items: [{ href: '/admin/reports', label: 'Reports', icon: BarChart3, permission: 'reports.view' }] },
  {
    title: 'System',
    items: [
      { href: '/admin/settings', label: 'Settings', icon: Settings, permission: 'settings.manage' },
      { href: '/admin/permissions', label: 'Admin permissions', icon: KeyRound, permission: 'permissions.manage' },
      { href: '/admin/audit', label: 'Audit log', icon: ScrollText, permission: 'audit.view' },
      { href: '/admin/system', label: 'System status', icon: Server, permission: 'settings.manage' },
    ],
  },
];

const ACCOUNT: NavGroup[] = [
  {
    items: [
      { href: '/account', label: 'Profile', icon: UserCircle, exact: true },
      { href: '/account/security', label: 'Sign-in & security', icon: ShieldCheck },
      { href: '/account/teach', label: 'Teach on KSTUPPL', icon: GraduationCap },
      { href: '/notifications', label: 'Notifications', icon: Inbox },
      { href: '/learning', label: 'My learning', icon: BookOpen },
    ],
  },
];

/** Each part of the site has its own chat page, so the menu around it stays the same. */
function chatHref(area: Area, me: Me) {
  if (area === 'admin') return '/admin/chat';
  if (area === 'instructor') return '/instructor/chat';
  if (area === 'learner') return '/learning/chat';
  return usesAdmin(me) ? '/admin/chat' : hasRole(me, 'INSTRUCTOR') ? '/instructor/chat' : '/learning/chat';
}

const NAV: Record<Area, NavGroup[]> = { learner: LEARNER, instructor: INSTRUCTOR, admin: ADMIN, account: ACCOUNT };
const TITLE: Record<Area, string> = { learner: 'My learning', instructor: 'Instructor studio', admin: 'Administration', account: 'Account' };
const ROLES: Record<Area, Role[] | null> = { learner: null, instructor: ['INSTRUCTOR'], admin: ['ADMIN', 'SUPER_ADMIN', 'REGISTRAR'], account: null };

function visibleGroups(area: Area, me: Me) {
  return NAV[area]
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.permission || [i.permission].flat().some((p) => hasPermission(me, p))) }))
    .filter((g) => g.items.length);
}

function SideNav({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  const t = useTranslations('shell');
  const pathname = usePathname();
  const isActive = (i: NavItem) => (i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(`${i.href}/`));
  return (
    <nav className="space-y-6" aria-label="Section">
      {groups.map((g, gi) => (
        <div key={gi}>
          {g.title && <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">{g.titleKey ? t(g.titleKey) : g.title}</p>}
          <ul className="space-y-0.5">
            {g.items.map((i) => {
              const active = isActive(i);
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-3 border-l-2 px-3 py-2 text-[14.5px] font-medium no-underline transition-colors',
                      active ? 'border-gold bg-white/8 text-white' : 'border-transparent text-white/75 hover:bg-white/5 hover:text-white',
                    )}
                  >
                    <i.icon className="size-[18px] shrink-0" aria-hidden />
                    {i.key ? t(i.key) : i.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

const BOTTOM_NAV = [
  { href: '/learning', key: 'home', icon: Home, exact: true },
  { href: '/courses', key: 'explore', icon: Compass },
  { href: '/learning/courses', key: 'myLearning', icon: BookOpen },
  { href: '/account', key: 'profile', icon: UserCircle },
];

/** Authenticated workspace: guards access by role, renders grouped navigation and the top bar. */
export function AppShell({ area, children }: { area: Area; children: ReactNode }) {
  const t = useTranslations('shell');
  const { data: me, isLoading, isError, refetch } = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!isLoading && !isError && me === null) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [isLoading, isError, me, router, pathname]);

  if (isLoading || (!isError && !me)) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (isError || !me) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState title="We could not load your account" description="Check your connection and try again." action={<Button onClick={() => refetch()}>Try again</Button>} />
      </div>
    );
  }
  const required = ROLES[area];
  if (required && !hasRole(me, ...required)) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState
          title="You do not have access to this area"
          description={area === 'instructor' ? 'The instructor studio is available once your application to teach is approved.' : 'This area is for administrators and office staff.'}
          action={
            <Button asChild>
              <Link href={area === 'instructor' ? '/account/teach' : '/learning'}>{area === 'instructor' ? 'Apply to teach' : 'Go to my learning'}</Link>
            </Button>
          }
        />
      </div>
    );
  }
  const groups = visibleGroups(area, me);
  const title = area === 'learner' ? t('learnerTitle') : TITLE[area];

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[264px_1fr]">
      <LiveUpdates />
      <aside className="sticky top-0 hidden h-dvh flex-col overflow-y-auto bg-evergreen px-4 py-5 lg:flex">
        <Logo inverted href="/" />
        <p className="mb-6 mt-6 px-3 font-sans text-[11px] font-semibold uppercase tracking-[0.16em] text-gold">{title}</p>
        <SideNav groups={groups} />
        <AreaSwitcher me={me} area={area} />
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-paper/95 px-4 sm:px-6">
          <D.Root open={open} onOpenChange={setOpen}>
            <D.Trigger className="inline-flex size-10 items-center justify-center hover:bg-jade-50 lg:hidden" aria-label="Open navigation">
              <MenuIcon className="size-5" />
            </D.Trigger>
            <D.Portal>
              <D.Overlay className="fixed inset-0 z-50 bg-ink/40 lg:hidden" />
              <D.Content className="fixed inset-y-0 left-0 z-50 flex w-[86vw] max-w-xs flex-col overflow-y-auto bg-evergreen px-4 py-5 focus:outline-none lg:hidden">
                <div className="flex items-center justify-between">
                  <Logo inverted />
                  <D.Close className="p-2 text-white" aria-label="Close navigation">
                    <X className="size-5" />
                  </D.Close>
                </div>
                <D.Title className="mb-5 mt-6 px-3 font-sans text-[11px] font-semibold uppercase tracking-[0.16em] text-gold">{title}</D.Title>
                <D.Description className="sr-only">Section navigation</D.Description>
                <SideNav groups={groups} onNavigate={() => setOpen(false)} />
                <AreaSwitcher me={me} area={area} />
              </D.Content>
            </D.Portal>
          </D.Root>
          <div className="lg:hidden">
            <Logo />
          </div>
          <div className="ml-auto flex items-center gap-1">
            <ChatBadge href={chatHref(area, me)} />
            <NotificationBell />
            <UserMenu me={me} />
          </div>
        </header>
        {me.email && !me.verified && <VerifyEmailBanner />}
        <main id="main" className={cn('flex-1 px-4 py-8 sm:px-6 lg:px-10', area === 'learner' && 'pb-28 lg:pb-8')}>
          <div className={cn('mx-auto w-full', area === 'admin' ? 'max-w-[1400px]' : 'max-w-[1200px]')}>{children}</div>
        </main>
      </div>
      {area === 'learner' && (
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-white lg:hidden" aria-label="Learner">
          {BOTTOM_NAV.map((i) => {
            const active = i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(`${i.href}/`);
            return (
              <Link key={i.href} href={i.href} className={cn('flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold no-underline', active ? 'text-jade' : 'text-muted')} aria-current={active ? 'page' : undefined}>
                <i.icon className="size-5" aria-hidden />
                {t(i.key)}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}

function AreaSwitcher({ me, area }: { me: Me; area: Area }) {
  const links = [
    area !== 'learner' && { href: '/learning', label: 'Learner view' },
    area !== 'instructor' && hasRole(me, 'INSTRUCTOR') && { href: '/instructor', label: 'Instructor studio' },
    area !== 'admin' && usesAdmin(me) && { href: adminHome(me), label: 'Administration' },
  ].filter(Boolean) as { href: string; label: string }[];
  if (!links.length) return null;
  return (
    <div className="mt-auto border-t border-white/12 pt-4">
      <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">Switch to</p>
      {links.map((l) => (
        <Link key={l.href} href={l.href} className="flex items-center gap-2 px-3 py-1.5 text-[14px] text-white/80 no-underline hover:text-white">
          <FileSearch className="size-4" aria-hidden /> {l.label}
        </Link>
      ))}
    </div>
  );
}

function VerifyEmailBanner() {
  const t = useTranslations('shell');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  async function resend() {
    setState('sending');
    try {
      const { api } = await import('@/lib/api/client');
      await api.post('auth/verify-email/resend');
      setState('sent');
    } catch {
      setState('error');
    }
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ead7ae] bg-gold-50 px-4 py-2.5 text-[14px] sm:px-6">
      <p className="flex items-center gap-2 text-[#5c4415]">
        <MessageSquareText className="size-4" aria-hidden />
        {t('confirmEmail')}
      </p>
      <button type="button" onClick={resend} disabled={state === 'sending' || state === 'sent'} className="font-semibold text-evergreen underline-offset-4 hover:underline disabled:opacity-70">
        {state === 'sent' ? t('linkSent') : state === 'error' ? t('sendFailed') : state === 'sending' ? t('sending') : t('resend')}
      </button>
    </div>
  );
}
