import { ApiRouter } from '../../common/http.js';
import { createTicket } from './realtime.service.js';

export const realtimeRoutes = new ApiRouter('Live updates').post('/me/live-ticket', { summary: 'One-minute ticket for the live update connection', auth: 'user', status: 200 }, ({ user }) => createTicket(user)).router;
