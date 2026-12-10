// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const nav = vi.hoisted(() => ({ push: vi.fn() }));
const room = vi.hoisted(() => ({ claimRoomCode: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push }) }));
vi.mock('@/components/ProfileProvider', () => ({ useProfile: () => ({ profile: null }) }));
vi.mock('@/lib/live-room', () => ({
  claimRoomCode: room.claimRoomCode,
  realtimeTransport: {},
}));

import PlayPage from '@/app/play/page';

describe('PlayPage', () => {
  beforeEach(() => {
    nav.push.mockReset();
    room.claimRoomCode.mockReset();
    sessionStorage.clear();
  });

  afterEach(cleanup);

  it('re-enables Open a room and shows an alert when claimRoomCode fails (#202)', async () => {
    room.claimRoomCode.mockRejectedValueOnce(new Error('network error'));
    render(<PlayPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Open a room' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Could not open a room right now');
    const button = screen.getByRole('button', { name: 'Open a room' }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('keeps Open a room disabled while navigating after a successful claim (#202)', async () => {
    room.claimRoomCode.mockResolvedValueOnce('K7MQ');
    render(<PlayPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Open a room' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/play/K7MQ'));
    const button = screen.getByRole('button', { name: 'Opening a room…' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});
