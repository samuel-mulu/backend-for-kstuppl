import Image, { type StaticImageData } from 'next/image';
import { cn } from '@/lib/utils/format';
import hero from '../../../public/images/home/hero.jpg';
import graduate from '../../../public/images/categories/graduate-and-postgraduate.jpg';
import kids from '../../../public/images/categories/kids-and-kindergarten.jpg';
import secondary from '../../../public/images/categories/secondary-education.jpg';
import technical from '../../../public/images/categories/technical-and-vocational.jpg';
import university from '../../../public/images/categories/university.jpg';

/**
 * Photographs for the scenes that have one. Statically imported so Next.js sizes them, serves
 * modern formats and shows a blurred preview while they load. Scenes without a photo yet keep the
 * drawn SVG below. To add one, drop `public/images/categories/<slug>.jpg` and register it here.
 */
const PHOTOS: Partial<Record<SceneSlug, StaticImageData>> = {
  hero,
  'kids-and-kindergarten': kids,
  'secondary-education': secondary,
  'technical-and-vocational': technical,
  university,
  'graduate-and-postgraduate': graduate,
};

/** Editorial scenes for the public homepage and education-level pages. Decorative; the nearby heading names the place. */
export type SceneSlug =
  | 'hero'
  | 'kids-and-kindergarten'
  | 'primary-and-middle-school'
  | 'secondary-education'
  | 'technical-and-vocational'
  | 'university'
  | 'graduate-and-postgraduate'
  | 'professional-and-career-skills'
  | 'business-and-entrepreneurship'
  | 'lifelong-learning';

const SKIN = ['#C4845A', '#A86B42', '#8C5436', '#D7A06A'] as const;

export function CategoryScene({
  slug,
  className,
  sizes = '(min-width: 1024px) 33vw, (min-width: 768px) 50vw, 100vw',
  preload = false,
}: {
  slug: string;
  className?: string;
  /** How wide the image is shown, so the browser downloads a fitting size. */
  sizes?: string;
  /** Load immediately (only for the image at the top of the page). */
  preload?: boolean;
}) {
  const photo = PHOTOS[slug as SceneSlug];
  if (photo) {
    return (
      <div className={cn('relative overflow-hidden bg-[#e7f0ec]', className)}>
        <Image src={photo} alt="" fill sizes={sizes} placeholder="blur" preload={preload} fetchPriority={preload ? 'high' : undefined} className="object-cover" />
      </div>
    );
  }
  return (
    <svg viewBox="0 0 320 200" className={cn('block h-auto w-full bg-[#e7f0ec]', className)} aria-hidden>
      <Sky />
      <SceneBody slug={slug} />
    </svg>
  );
}

function Sky() {
  return (
    <>
      <rect width="320" height="200" fill="#E7F0EC" />
      <rect y="132" width="320" height="68" fill="#D5E3DC" />
      <circle cx="268" cy="36" r="18" fill="#F4E2B8" />
    </>
  );
}

function SceneBody({ slug }: { slug: string }) {
  switch (slug) {
    case 'hero':
      return (
        <>
          <Building x={18} />
          <Tree x={250} />
          <Person x={78} y={78} skin={SKIN[0]} shirt="#103D35" />
          <Person x={132} y={86} skin={SKIN[2]} shirt="#F4F1E8" shawl />
          <Person x={186} y={80} skin={SKIN[1]} shirt="#0B7165" scale={0.92} />
          <Person x={228} y={96} skin={SKIN[3]} shirt="#1F6B4A" scale={0.78} book />
        </>
      );
    case 'kids-and-kindergarten':
      return (
        <>
          <Window x={24} />
          <Table x={150} y={128} />
          <Blocks />
          <Person x={96} y={78} skin={SKIN[1]} shirt="#F4F1E8" />
          <Child x={168} skin={SKIN[3]} shirt="#D5AE63" />
          <Child x={214} skin={SKIN[0]} shirt="#0B7165" />
        </>
      );
    case 'primary-and-middle-school':
      return (
        <>
          <Board />
          <Desk x={70} />
          <Desk x={168} />
          <Person x={40} y={70} skin={SKIN[2]} shirt="#F4F1E8" scale={0.9} />
          <Child x={108} skin={SKIN[0]} shirt="#1F6B4A" />
          <Child x={206} skin={SKIN[1]} shirt="#1F6B4A" />
        </>
      );
    case 'secondary-education':
      return (
        <>
          <Tree x={36} scale={1.15} />
          <Tree x={250} />
          <Table x={118} y={136} />
          <Person x={92} y={78} skin={SKIN[0]} shirt="#1F6B4A" book />
          <Person x={154} y={84} skin={SKIN[2]} shirt="#103D35" scale={0.94} />
          <Person x={206} y={80} skin={SKIN[3]} shirt="#F4F1E8" scale={0.9} book />
        </>
      );
    case 'technical-and-vocational':
      return (
        <>
          <Workshop />
          <Person x={86} y={74} skin={SKIN[1]} shirt="#0B7165" />
          <Person x={168} y={78} skin={SKIN[2]} shirt="#D5AE63" scale={0.94} />
        </>
      );
    case 'university':
      return (
        <>
          <Building x={150} />
          <Person x={48} y={82} skin={SKIN[0]} shirt="#103D35" book />
          <Person x={104} y={88} skin={SKIN[3]} shirt="#F4F1E8" scale={0.92} />
          <rect x="78" y="150" width="28" height="16" rx="2" fill="#17251F" />
        </>
      );
    case 'graduate-and-postgraduate':
      return (
        <>
          <Shelves />
          <Table x={90} y={140} />
          <Person x={78} y={76} skin={SKIN[2]} shirt="#103D35" book />
          <Person x={150} y={80} skin={SKIN[0]} shirt="#F4F1E8" shawl scale={0.94} />
        </>
      );
    case 'professional-and-career-skills':
      return (
        <>
          <Window x={200} />
          <Table x={70} y={138} />
          <rect x="108" y="118" width="36" height="22" rx="2" fill="#17251F" />
          <Person x={46} y={72} skin={SKIN[1]} shirt="#0B7165" />
          <Person x={168} y={76} skin={SKIN[3]} shirt="#F4F1E8" scale={0.92} />
        </>
      );
    case 'business-and-entrepreneurship':
      return (
        <>
          <Counter />
          <Jebena x={214} y={108} />
          <Person x={78} y={70} skin={SKIN[0]} shirt="#F4F1E8" shawl />
          <Person x={148} y={82} skin={SKIN[2]} shirt="#103D35" scale={0.88} book />
        </>
      );
    case 'lifelong-learning':
      return (
        <>
          <Window x={18} />
          <Table x={120} y={140} />
          <Jebena x={230} y={112} />
          <Person x={86} y={74} skin={SKIN[1]} shirt="#F4F1E8" shawl scale={1.02} />
          <Person x={156} y={86} skin={SKIN[3]} shirt="#0B7165" scale={0.86} book />
        </>
      );
    default:
      return (
        <>
          <Building x={40} />
          <Person x={150} y={80} skin={SKIN[0]} shirt="#103D35" book />
          <Person x={210} y={86} skin={SKIN[2]} shirt="#F4F1E8" scale={0.9} />
        </>
      );
  }
}

function Person({
  x,
  y,
  skin,
  shirt,
  scale = 1,
  shawl = false,
  book = false,
}: {
  x: number;
  y: number;
  skin: string;
  shirt: string;
  scale?: number;
  shawl?: boolean;
  book?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <ellipse cx="18" cy="78" rx="16" ry="4" fill="#103D35" opacity="0.12" />
      <path d="M6 36 h24 l6 40 h-36 z" fill={shirt} />
      {shawl && <path d="M8 38 L30 36 L34 70 L4 68 Z" fill="#F7F7F2" stroke="#D5AE63" strokeWidth="1.5" />}
      <circle cx="18" cy="22" r="12" fill={skin} />
      <path d="M8 16 Q18 4 30 16 Q26 10 18 10 Q10 10 8 16" fill="#1C1410" />
      {book && <rect x="22" y="48" width="14" height="10" fill="#F7F7F2" stroke="#D5AE63" strokeWidth="1" />}
    </g>
  );
}

function Child({ x, skin, shirt }: { x: number; skin: string; shirt: string }) {
  return <Person x={x} y={108} skin={skin} shirt={shirt} scale={0.62} />;
}

function Table({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x} y={y} width="90" height="8" fill="#8C5436" />
      <rect x={x + 8} y={y + 8} width="6" height="22" fill="#6B3F2A" />
      <rect x={x + 76} y={y + 8} width="6" height="22" fill="#6B3F2A" />
    </g>
  );
}

function Window({ x }: { x: number }) {
  return (
    <g>
      <rect x={x} y="28" width="52" height="64" fill="#F7F7F2" stroke="#0B7165" strokeWidth="3" />
      <path d={`M${x + 26} 28 v64 M${x} 60 h52`} stroke="#0B7165" strokeWidth="2" />
    </g>
  );
}

function Building({ x }: { x: number }) {
  return (
    <g>
      <rect x={x} y="48" width="92" height="92" fill="#103D35" />
      <rect x={x + 34} y="28" width="24" height="24" fill="#0B7165" />
      {[0, 1, 2].map((col) =>
        [0, 1, 2].map((row) => <rect key={`${col}-${row}`} x={x + 12 + col * 26} y={62 + row * 22} width="14" height="12" fill="#F4E2B8" />),
      )}
    </g>
  );
}

function Tree({ x, scale = 1 }: { x: number; scale?: number }) {
  return (
    <g transform={`translate(${x} 0) scale(${scale})`}>
      <rect x="16" y="96" width="8" height="44" fill="#6B3F2A" />
      <circle cx="20" cy="78" r="28" fill="#0B7165" />
      <circle cx="36" cy="92" r="16" fill="#103D35" />
    </g>
  );
}

function Board() {
  return (
    <g>
      <rect x="196" y="36" width="96" height="64" fill="#0B7165" />
      <rect x="204" y="48" width="48" height="3" fill="#F4E2B8" />
      <rect x="204" y="58" width="70" height="3" fill="#F7F7F2" opacity="0.7" />
      <rect x="204" y="68" width="36" height="3" fill="#F7F7F2" opacity="0.7" />
    </g>
  );
}

function Desk({ x }: { x: number }) {
  return (
    <g>
      <rect x={x} y="150" width="70" height="8" fill="#8C5436" />
      <rect x={x + 8} y="158" width="5" height="16" fill="#6B3F2A" />
      <rect x={x + 56} y="158" width="5" height="16" fill="#6B3F2A" />
    </g>
  );
}

function Blocks() {
  return (
    <g>
      <rect x="168" y="118" width="14" height="14" fill="#D5AE63" />
      <rect x="184" y="122" width="12" height="10" fill="#0B7165" />
      <rect x="198" y="114" width="16" height="18" fill="#103D35" />
    </g>
  );
}

function Workshop() {
  return (
    <g>
      <rect x="20" y="108" width="280" height="14" fill="#8C5436" />
      <rect x="36" y="122" width="8" height="28" fill="#6B3F2A" />
      <rect x="270" y="122" width="8" height="28" fill="#6B3F2A" />
      <rect x="210" y="78" width="70" height="30" fill="#103D35" />
      <circle cx="228" cy="93" r="6" fill="#D5AE63" />
      <path d="M248 88 h22" stroke="#F4E2B8" strokeWidth="3" />
    </g>
  );
}

function Shelves() {
  return (
    <g>
      <rect x="200" y="24" width="96" height="120" fill="#6B3F2A" />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x="208" y={36 + i * 26} width="80" height="16" fill={i % 2 ? '#103D35' : '#0B7165'} />
      ))}
    </g>
  );
}

function Counter() {
  return (
    <g>
      <rect x="24" y="118" width="180" height="46" fill="#103D35" />
      <rect x="24" y="110" width="180" height="10" fill="#8C5436" />
    </g>
  );
}

function Jebena({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M10 8 C10 0 26 0 26 10 L24 28 C30 30 34 36 28 40 L8 40 C2 36 6 30 12 28 Z" fill="#6B3F2A" />
      <path d="M26 16 C36 14 38 22 30 24" fill="none" stroke="#6B3F2A" strokeWidth="3" />
      <rect x="14" y="40" width="8" height="6" fill="#103D35" />
    </g>
  );
}
