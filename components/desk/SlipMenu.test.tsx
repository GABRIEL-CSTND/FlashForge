// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import SlipMenu from './SlipMenu';

const OPTIONS = [
  { value: 'easy', label: 'Easy', hint: 'Recall and main ideas' },
  { value: 'medium', label: 'Medium', hint: 'Apply what you read' },
  { value: 'hard', label: 'Hard', hint: 'Edge cases and details' },
];

function mockRect(el: HTMLElement, rect: Partial<DOMRect>) {
  el.getBoundingClientRect = () =>
    ({
      x: rect.left ?? 0,
      y: rect.top ?? 0,
      left: rect.left ?? 0,
      top: rect.top ?? 0,
      right: rect.right ?? (rect.left ?? 0) + (rect.width ?? 240),
      bottom: rect.bottom ?? (rect.top ?? 0) + (rect.height ?? 40),
      width: rect.width ?? 240,
      height: rect.height ?? 40,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe('SlipMenu', () => {
  const originalInnerHeight = window.innerHeight;
  const originalInnerWidth = window.innerWidth;

  beforeEach(() => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 800 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: originalInnerHeight });
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalInnerWidth });
  });

  it('fans upward by default and navigates with ArrowUp/ArrowDown', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.tagName === 'BUTTON' && this.classList.contains('slip-word')) {
        return { x: 200, y: 500, left: 200, top: 500, right: 280, bottom: 534, width: 80, height: 34, toJSON: () => ({}) } as DOMRect;
      }
      return { x: 112, y: 300, left: 112, top: 300, right: 368, bottom: 490, width: 256, height: 190, toJSON: () => ({}) } as DOMRect;
    });

    render(<SlipMenu name="How hard" word="easy" options={OPTIONS} value="easy" onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'How hard: easy' }));

    const menu = screen.getByRole('group', { name: 'How hard' });
    expect(menu.className).toContain('flex-col-reverse');
    expect(menu.className).toContain('bottom-[calc(100%+10px)]');
    expect(menu.style.overflowY).toBe('');

    const easy = screen.getByRole('button', { name: /Easy/ });
    const medium = screen.getByRole('button', { name: /Medium/ });
    const hard = screen.getByRole('button', { name: /Hard/ });
    expect(document.activeElement).toBe(easy);

    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(medium);
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(hard);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(medium);
  });

  it('flips downward in natural top-to-bottom order and matches arrow direction when room above is tight', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.tagName === 'BUTTON' && this.classList.contains('slip-word')) {
        return { x: 200, y: 40, left: 200, top: 40, right: 280, bottom: 74, width: 80, height: 34, toJSON: () => ({}) } as DOMRect;
      }
      return { x: 112, y: 84, left: 112, top: 84, right: 368, bottom: 274, width: 256, height: 190, toJSON: () => ({}) } as DOMRect;
    });

    render(<SlipMenu name="How hard" word="easy" options={OPTIONS} value="easy" onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'How hard: easy' }));

    const menu = screen.getByRole('group', { name: 'How hard' });
    expect(menu.className).toContain('flex-col');
    expect(menu.className).not.toContain('flex-col-reverse');
    expect(menu.className).toContain('top-[calc(100%+10px)]');
    expect(menu.className).toContain('slip-menu');
    expect(menu.className).toContain('px-2');

    // DOM order is natural top-to-bottom: Easy -> Medium -> Hard.
    const slips = Array.from(menu.querySelectorAll('button[aria-pressed]'));
    expect(slips.map((el) => el.textContent)).toEqual([
      expect.stringContaining('Easy'),
      expect.stringContaining('Medium'),
      expect.stringContaining('Hard'),
    ]);

    const easy = screen.getByRole('button', { name: /Easy/ });
    const medium = screen.getByRole('button', { name: /Medium/ });
    const hard = screen.getByRole('button', { name: /Hard/ });
    expect(document.activeElement).toBe(easy);

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(medium);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(hard);
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(medium);
  });

  it('caps height with vertical-only scroll on short viewports and resets styles on resize and reopen', () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 220 });
    let triggerTop = 40;
    let triggerBottom = 74;

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.tagName === 'BUTTON' && this.classList.contains('slip-word')) {
        return { x: 200, y: triggerTop, left: 200, top: triggerTop, right: 280, bottom: triggerBottom, width: 80, height: 34, toJSON: () => ({}) } as DOMRect;
      }
      return { x: 112, y: 84, left: 112, top: 84, right: 368, bottom: 284, width: 256, height: 200, toJSON: () => ({}) } as DOMRect;
    });

    render(<SlipMenu name="How hard" word="easy" options={OPTIONS} value="easy" onChange={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'How hard: easy' });
    fireEvent.click(trigger);

    const menu = screen.getByRole('group', { name: 'How hard' });
    // roomBelow = 220 - 74 - 10 - 8 = 128
    expect(menu.style.maxHeight).toBe('128px');
    expect(menu.style.overflowY).toBe('auto');
    expect(menu.style.overflowX).toBe('hidden');

    // Resize to a tall viewport with plenty of room above: flips back up and clears scroll styles.
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 900 });
    triggerTop = 500;
    triggerBottom = 534;
    fireEvent(window, new Event('resize'));

    expect(menu.className).toContain('flex-col-reverse');
    expect(menu.style.maxHeight).toBe('');
    expect(menu.style.overflowY).toBe('');
    expect(menu.style.overflowX).toBe('');

    // Reopening starts fresh with no stale inline styles.
    fireEvent.keyDown(document, { key: 'Escape' });
    mockRect(trigger, { left: 200, top: 500, right: 280, bottom: 534, width: 80, height: 34 });
    fireEvent.click(trigger);
    const reopened = screen.getByRole('group', { name: 'How hard' });
    expect(reopened.style.maxHeight).toBe('');
    expect(reopened.style.overflowY).toBe('');
    expect(reopened.style.overflowX).toBe('');
  });
});
