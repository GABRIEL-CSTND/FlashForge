// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import NotesSheet from './NotesSheet';

afterEach(cleanup);

describe('NotesSheet (#209)', () => {
  it('keeps is-dragging active when dragging over child elements and clears it when leaving the sheet', () => {
    render(
      <NotesSheet
        text=""
        onText={vi.fn()}
        file={null}
        onFile={vi.fn()}
        onRemoveFile={vi.fn()}
        detected={null}
        asNotes={false}
        onAsNotes={vi.fn()}
        disabled={false}
      />
    );

    const sheet = screen.getByRole('region', { name: 'Your notes' });
    const textarea = screen.getByLabelText('Your notes, a link or a topic');

    fireEvent.dragOver(sheet);
    expect(sheet.className).toContain('is-dragging');

    // Moving onto a child inside the sheet must not clear is-dragging.
    const leaveToChild = createEvent.dragLeave(sheet);
    Object.defineProperty(leaveToChild, 'relatedTarget', { value: textarea });
    fireEvent(sheet, leaveToChild);
    expect(sheet.className).toContain('is-dragging');

    // Leaving the sheet completely clears is-dragging.
    const leaveOutside = createEvent.dragLeave(sheet);
    Object.defineProperty(leaveOutside, 'relatedTarget', { value: document.body });
    fireEvent(sheet, leaveOutside);
    expect(sheet.className).not.toContain('is-dragging');
  });
});
