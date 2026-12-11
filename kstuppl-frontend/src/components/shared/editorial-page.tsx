import type { ReactNode } from 'react';
import { TiletBand } from '@/components/brand/tilet';

/** Long-form page frame for about, legal and help content. */
export function EditorialPage({ eyebrow, title, lead, children, aside }: { eyebrow: string; title: string; lead?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <>
      <section className="border-b border-line bg-white">
        <div className="container-page py-12 lg:py-16">
          <p className="eyebrow">{eyebrow}</p>
          <h1 className="mt-3 max-w-4xl text-[34px] font-extrabold leading-tight sm:text-[44px]">{title}</h1>
          {lead && <div className="mt-4 max-w-3xl font-serif text-[19px] leading-relaxed text-ink">{lead}</div>}
        </div>
        <TiletBand />
      </section>
      <div className={aside ? 'container-page grid gap-12 py-12 lg:grid-cols-[1fr_300px]' : 'container-page py-12'}>
        <div className="prose-academic max-w-3xl">{children}</div>
        {aside && <aside className="space-y-4">{aside}</aside>}
      </div>
    </>
  );
}
