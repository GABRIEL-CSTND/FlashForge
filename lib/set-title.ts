const MAX_SET_TITLE_CHARS = 256;

export function validateSetTitle(value: unknown): { title: string } | { error: string } {
  const title = typeof value === 'string' ? value.trim() : '';
  if (!title) {
    return { error: 'Name cannot be empty.' };
  }
  if (title.includes('\0')) {
    return { error: 'Enter a valid study guide name.' };
  }
  // Count Unicode code points, as PostgreSQL char_length does.
  if (Array.from(title).length > MAX_SET_TITLE_CHARS) {
    return { error: `Name must be ${MAX_SET_TITLE_CHARS} characters or fewer.` };
  }
  return { title };
}
