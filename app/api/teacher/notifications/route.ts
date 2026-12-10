import { listActivityInbox, markActivityInboxRead } from '@/lib/activity-inbox-route';

export const GET = (req: Request) => listActivityInbox(req, 'teacher');
export const POST = (req: Request) => markActivityInboxRead(req, 'teacher');
