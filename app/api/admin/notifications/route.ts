import { listActivityInbox, markActivityInboxRead } from '@/lib/activity-inbox-route';

export const GET = (req: Request) => listActivityInbox(req, 'admin');
export const POST = (req: Request) => markActivityInboxRead(req, 'admin');
