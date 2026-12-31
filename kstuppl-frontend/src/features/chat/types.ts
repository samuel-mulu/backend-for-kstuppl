export type ChatKind = 'CLASS' | 'BRANCH' | 'DIRECT';
export type ChatRole = 'OFFICE' | 'TEACHER' | 'STUDENT';

export interface ChatItem {
  id: string;
  kind: ChatKind;
  title: string;
  /** Program and branch of a class chat. */
  subtitle: string | null;
  /** The other person's role in a direct chat. */
  role: ChatRole | null;
  classId: string | null;
  branchId: string | null;
  lastMessageAt: string | null;
  lastMessage: { text: string; file: string | null; removed: boolean; mine: boolean; sender: string; at: string } | null;
  unread: number;
}

export interface ChatInfo {
  id: string;
  kind: ChatKind;
  title: string;
  subtitle: string | null;
  role: ChatRole | null;
  classId: string | null;
  branchId: string | null;
  canModerate: boolean;
  watching: boolean;
  people: { id: string; name: string; role: ChatRole }[];
}

export interface ChatMessage {
  id: string;
  sender: { id: string; name: string };
  mine: boolean;
  body: string;
  createdAt: string;
  removed: boolean;
  removedBy: string | null;
  file: { name: string; type: string; size: number; url: string } | null;
  canRemove: boolean;
}

export interface Contact {
  id: string;
  name: string;
  role: ChatRole;
}

/** Cached data that shows chats, refreshed when a chat changes. */
export const CHAT_KEYS = ['chat-list', 'chat-messages', 'chat-unread', 'chat-info'];

/** Where the chat page lives in each part of the site. */
export const CHAT_PATH = { admin: '/admin/chat', instructor: '/instructor/chat', learner: '/learning/chat' } as const;
export type ChatArea = keyof typeof CHAT_PATH;
