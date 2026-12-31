export type LibraryAudience = 'ALL' | 'STAFF' | 'PROGRAM' | 'CLASS';
export type LibraryKind = 'FILE' | 'LINK';

interface Ref {
  id: string;
  name: string;
}

export interface LibraryItem {
  id: string;
  title: string;
  author: string | null;
  description: string;
  kind: LibraryKind;
  file: { name: string; type: string; size: number } | null;
  url: string | null;
  category: Ref | null;
  subject: Ref | null;
  language: Ref | null;
  audience: LibraryAudience;
  program: Ref | null;
  class: Ref | null;
  isPublished: boolean;
  createdAt: string;
  createdBy: string;
  /** Only for the people who may change the item. */
  downloads: number | null;
  canEdit: boolean;
}

export interface LibraryOptions {
  canManage: boolean;
  canAdd: boolean;
  audiences: LibraryAudience[];
  programs: Ref[];
  classes: (Ref & { program: string; branch: string })[];
}

/** Staff-facing words for the add and edit form (pages for students use the translations). */
export const AUDIENCE_LABEL: Record<LibraryAudience, string> = {
  ALL: 'Everyone who is signed in',
  STAFF: 'Staff and teachers only',
  PROGRAM: 'Students of one training program',
  CLASS: 'Students of one class',
};

export const LIBRARY_KEYS = ['library', 'library-options'];
/** Files accepted by the library (same list as the server). */
export const LIBRARY_ACCEPT = '.pdf,.epub,.docx,.xlsx,.pptx,.txt,.csv,.zip,.jpg,.jpeg,.png,.webp';
