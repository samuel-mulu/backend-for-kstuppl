import { z } from 'zod';
import { ApiRouter, idParams, params, searchText, uuid } from '../../common/http.js';
import * as chat from './chat.service.js';

const user = { auth: 'user' } as const;

export const chatRoutes = new ApiRouter('Chat')
  .get('/chat/conversations', { summary: 'My chats with their last message and unread count', ...user }, ({ user }) => chat.myConversations(user))
  .get('/chat/unread', { summary: 'Unread messages over all my chats', ...user }, ({ user }) => chat.unreadTotal(user))
  .get('/chat/contacts', { summary: 'People I may start a chat with', ...user, query: z.object({ q: searchText }) }, ({ user, query }) => chat.contacts(user, query.q))
  .post('/chat/classes/:classId', { summary: 'Open the chat of a class', ...user, status: 200, params: params('classId') }, ({ user, params }) => chat.classChat(user, params.classId))
  .post('/chat/branches/:branchId', { summary: 'Open the staff chat of a branch', ...user, status: 200, params: params('branchId') }, ({ user, params }) => chat.branchChat(user, params.branchId))
  .post('/chat/direct', { summary: 'Open a chat with one person', ...user, status: 200, body: z.object({ userId: uuid }) }, ({ user, body }) => chat.directChat(user, body.userId))
  .get('/chat/conversations/:id', { summary: 'A chat and the people in it', ...user, params: idParams }, ({ user, params }) => chat.conversation(user, params.id))
  .get('/chat/conversations/:id/messages', { summary: 'Messages of a chat, a page at a time', ...user, params: idParams, query: z.object({ before: z.string().datetime().optional() }) }, ({ user, params, query }) =>
    chat.messages(user, params.id, query.before),
  )
  .post('/chat/conversations/:id/messages', { summary: 'Send a message', ...user, params: idParams, body: z.object({ body: z.string().max(chat.MAX_BODY).optional(), assetId: uuid.optional() }) }, ({ user, params, body }) =>
    chat.send(user, params.id, body),
  )
  .post('/chat/conversations/:id/read', { summary: 'Mark a chat as read', ...user, params: idParams }, ({ user, params }) => chat.markRead(user, params.id))
  .delete('/chat/messages/:id', { summary: 'Remove a message', ...user, params: idParams }, ({ user, params }) => chat.remove(user, params.id)).router;
