'use client';

import { BookOpen, GraduationCap, LayoutDashboard, LogOut, Settings, Shield } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { Me } from '@/lib/api/types';
import { adminHome, hasRole, useSignOut, usesAdmin } from '@/lib/auth/use-session';
import { Avatar } from '@/components/ui/display';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@/components/ui/navigation';
import { contactOf } from '@/lib/utils/format';

export function UserMenu({ me }: { me: Me }) {
  const t = useTranslations('nav');
  const signOut = useSignOut();
  return (
    <Menu>
      <MenuTrigger className="flex items-center gap-2 p-1 hover:bg-jade-50" aria-label="Account menu">
        <Avatar name={me.name} className="size-8" />
      </MenuTrigger>
      <MenuContent>
        <MenuLabel>
          <span className="block truncate normal-case tracking-normal text-ink">{me.name}</span>
          <span className="block truncate text-[12px] font-normal normal-case tracking-normal">{contactOf(me)}</span>
        </MenuLabel>
        <MenuSeparator />
        <MenuItem asChild>
          <Link href="/learning">
            <BookOpen /> {t('myLearning')}
          </Link>
        </MenuItem>
        {hasRole(me, 'INSTRUCTOR') && (
          <MenuItem asChild>
            <Link href="/instructor">
              <GraduationCap /> {t('instructor')}
            </Link>
          </MenuItem>
        )}
        {usesAdmin(me) && (
          <MenuItem asChild>
            <Link href={adminHome(me)}>
              <Shield /> {t('admin')}
            </Link>
          </MenuItem>
        )}
        <MenuItem asChild>
          <Link href="/account">
            <Settings /> {t('account')}
          </Link>
        </MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => signOut.mutate()}>
          <LogOut /> {t('signOut')}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

export function DashboardLink({ me }: { me: Me }) {
  const href = usesAdmin(me) ? adminHome(me) : hasRole(me, 'INSTRUCTOR') ? '/instructor' : '/learning';
  return (
    <Link href={href} className="hidden items-center gap-1.5 text-[14px] font-semibold text-ink hover:text-jade sm:inline-flex">
      <LayoutDashboard className="size-4" aria-hidden /> Dashboard
    </Link>
  );
}
