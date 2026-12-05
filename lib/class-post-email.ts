import { createHash } from 'node:crypto';
import { after } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ClassContentCategory } from '@/lib/classes-shared';
import { supabaseAdmin } from '@/lib/supabase-admin';

export type ClassEmailPost = { classId: string; postId: string; category: ClassContentCategory | 'file' };
type EmailConfig = { apiKey: string; from: string; classesUrl: string };

const LABELS = {
  assignment: 'assignment', quiz: 'quiz', material: 'learning material', file: 'class file',
} as const;

function emailConfig(): EmailConfig | null {
  const { RESEND_API_KEY: apiKey, CLASS_NOTIFICATIONS_FROM: from, CLASS_NOTIFICATIONS_SITE_URL: site } = process.env;
  if (!apiKey || !from || !site) return null;
  try {
    const url = new URL(site);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return { apiKey, from, classesUrl: new URL('/classes', url).href };
  } catch {
    return null;
  }
}

async function sendBatch(config: EmailConfig, post: ClassEmailPost, emails: string[]): Promise<boolean> {
  const label = LABELS[post.category];
  const body = JSON.stringify(emails.map((email) => ({
    from: config.from,
    to: [email],
    subject: `New ${label} on FlashForge`,
    text: `Your teacher posted a new ${label}. Sign in to FlashForge to view it in My Classes.\n\n${config.classesUrl}`,
  })));
  const key = createHash('sha256').update(body).digest('hex');
  for (let attempt = 0; attempt < 2; attempt++) {
    let wait = 500;
    try {
      const response = await fetch('https://api.resend.com/emails/batch', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `class-post/${post.postId}/${key}`,
        },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      });
      await response.body?.cancel();
      if (response.ok) return true;
      if (response.status !== 429 && response.status < 500) return false;
      // Honor a short Retry-After without holding a serverless request open indefinitely.
      const retryAfter = Number(response.headers.get('retry-after')) * 1000;
      if (retryAfter > 2000) return false;
      wait = Math.max(wait, retryAfter || 0);
    } catch {
      // Repeat the same batch with the same key after an ambiguous network failure.
    }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, wait));
  }
  return false;
}

export async function deliverClassPostEmails(
  teacherId: string,
  posts: ClassEmailPost[],
  config: EmailConfig,
  client: SupabaseClient = supabaseAdmin,
) {
  for (const post of posts) {
    try {
      let afterEmail = '';
      for (;;) {
        const { data, error } = await client.rpc('class_post_email_recipients', {
          p_teacher_id: teacherId, p_class_id: post.classId, p_post_id: post.postId,
          p_kind: post.category === 'file' ? 'file' : 'assignment', p_after_email: afterEmail,
        });
        if (error || !data) throw new Error('Recipient lookup failed');
        const emails = (data as { email: string }[]).map(({ email }) => email);
        if (emails.length === 0) break;
        if (!(await sendBatch(config, post, emails))) console.error('[class-post-email] Batch delivery failed.');
        if (emails.length < 100) break;
        const last = emails[emails.length - 1];
        if (last === afterEmail) throw new Error('Recipient cursor did not advance');
        afterEmail = last;
      }
    } catch {
      console.error('[class-post-email] Could not send notifications for a class post.');
    }
  }
}

export function scheduleClassPostEmails(teacherId: string, posts: ClassEmailPost[]) {
  if (posts.length === 0) return;
  const config = emailConfig();
  if (!config) return;
  try {
    after(() => deliverClassPostEmails(teacherId, posts, config));
  } catch {
    console.error('[class-post-email] Could not schedule delivery for a saved class post.');
  }
}
