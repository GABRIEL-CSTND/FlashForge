// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import StudyHelp from './StudyHelp';

afterEach(cleanup);

const open = () => {
  fireEvent.click(screen.getByRole('button', { name: 'How to study' }));
  return screen.getByRole('region', { name: /How to study/ });
};

describe('StudyHelp, the "?" above the desk', () => {
  it('opens and closes, with Escape returning focus to the button', () => {
    render(<StudyHelp topic={{ desk: 'flashcards', mode: 'flip' }} kind="laptop" allowBack speech />);
    const button = screen.getByRole('button', { name: 'How to study' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region')).toBeNull();

    open();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region')).toBeNull();
    expect(document.activeElement).toBe(button);

    open();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('explains flipping, the piles and the arrow keys for flashcards on a laptop', () => {
    render(<StudyHelp topic={{ desk: 'flashcards', mode: 'type' }} kind="laptop" allowBack speech />);
    const panel = open();
    const text = panel.textContent ?? '';
    expect(text).toContain('How to study flashcards');
    expect(text).toContain('Click the card, or press Enter or Space, to turn it over.');
    expect(text).toContain('Or press → for Got it and ← for Missed it.');
    expect(text).toContain('click the Missed it pile to go through those cards again');
    expect(text).toContain('View on a pile shows every card in it.');
    expect(text).toContain('← Previous goes back');
    expect(text).toContain('Read aloud reads each card');
    // The way in use is marked.
    expect([...panel.querySelectorAll('h3')].find((h) => h.textContent?.includes('(now)'))?.textContent).toBe('Type (now)');
    expect(text).toContain("Close a pile's list, or this help");
  });

  it('says tap on a phone and leaves out what a forward-only deck does not have', () => {
    render(<StudyHelp topic={{ desk: 'flashcards', mode: 'flip' }} kind="phone" allowBack={false} speech={false} />);
    const text = open().textContent ?? '';
    expect(text).toContain('Tap the card');
    expect(text).toContain('tap the Missed it tray');
    expect(text).not.toContain('Previous');
    expect(text).not.toContain('View');
    expect(text).not.toContain('Read aloud');
  });

  it('explains answering for quizzes, and typing only for a mixed quiz', () => {
    const { unmount } = render(<StudyHelp topic={{ desk: 'quiz', studyType: 'multiple_choice' }} kind="laptop" allowBack speech />);
    let text = open().textContent ?? '';
    expect(text).toContain('How to study a quiz');
    expect(text).toContain('Click the answer you think is right.');
    expect(text).toContain('Try the wrong ones again');
    expect(text).not.toContain('Part III');
    expect(text).not.toContain('Got it');
    unmount();

    render(<StudyHelp topic={{ desk: 'quiz', studyType: 'mixed' }} kind="laptop" allowBack speech />);
    text = open().textContent ?? '';
    expect(text).toContain('Part III is typed');
    expect(text).toContain('Check a typed answer');
  });
});
