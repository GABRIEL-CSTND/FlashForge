'use client';

import { useEffect, useState } from 'react';
import type { GenerationRequest } from '@/lib/generation-request';

type Outcome = Awaited<ReturnType<GenerationRequest['cancel']>>;
const messages: Record<Outcome, string> = {
  prevented: 'Generation cancelled.',
  committed: 'Generation cancelled. It may still count toward today’s limit.',
  finished: 'This generation had already ended.',
  'finished-in-history': 'Your guide had already finished. You’ll find it in History.',
};
const eventName = 'flashforge:generation-outcome';

export function reportGenerationOutcome(outcome: Outcome) {
  window.dispatchEvent(new CustomEvent(eventName, { detail: outcome }));
}

// The desk stays mounted when a confirmed leave navigates to another page.
export default function GenerationOutcome() {
  const [message, setMessage] = useState('');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const receive = (event: Event) => {
      clearTimeout(timer);
      setMessage(messages[(event as CustomEvent<Outcome>).detail]);
      timer = setTimeout(() => setMessage(''), 12_000);
    };
    window.addEventListener(eventName, receive);
    return () => { clearTimeout(timer); window.removeEventListener(eventName, receive); };
  }, []);
  return <div role="status" aria-atomic="true" className={message ? 'sheet mx-auto rounded px-4 py-2 text-sm' : 'sr-only'}>{message}</div>;
}
