import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '@/lib/utils/format';

/** `fit`: the columns left on a phone fit its width, so it does not scroll sideways there. */
export function Table({ children, className, fit }: { children: ReactNode; className?: string; fit?: boolean }) {
  return (
    <div className={cn('overflow-x-auto border border-line bg-white', className)}>
      <table className={cn('w-full border-collapse text-left text-[14px]', fit ? 'sm:min-w-[640px]' : 'min-w-[640px]')}>{children}</table>
    </div>
  );
}
export const THead = ({ children }: { children: ReactNode }) => <thead className="border-b border-line bg-paper text-[12px] uppercase tracking-[0.06em] text-muted">{children}</thead>;
export const TBody = ({ children }: { children: ReactNode }) => <tbody className="divide-y divide-line">{children}</tbody>;
export const Tr = ({ className, ...p }: HTMLAttributes<HTMLTableRowElement>) => <tr className={cn('hover:bg-[#fbfbf8]', className)} {...p} />;
export const Th = ({ className, ...p }: ThHTMLAttributes<HTMLTableCellElement>) => <th className={cn('px-4 py-3 font-semibold', className)} {...p} />;
export const Td = ({ className, ...p }: TdHTMLAttributes<HTMLTableCellElement>) => <td className={cn('px-4 py-3 align-middle', className)} {...p} />;

/** For the action column: stays in view while the rest of a wide table scrolls sideways. */
export const PINNED = 'sticky right-0 bg-white shadow-[-1px_0_0_var(--color-line)]';

/** Message row shown in place of table rows. */
export function TableMessage({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-10 text-center text-muted">
        {children}
      </td>
    </tr>
  );
}
