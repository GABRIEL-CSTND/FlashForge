import { FILE_ACCEPT, FILE_TYPES_TEXT, MAX_UPLOAD_BYTES } from '@/lib/sources';

export const CLASS_FILE_MAX_MB = MAX_UPLOAD_BYTES / 1024 / 1024;
export const CLASS_FILE_ROOM_MB = 50;
export const CLASS_FILE_INVALID = `Choose a non-empty ${FILE_TYPES_TEXT} up to ${CLASS_FILE_MAX_MB} MB, with a file name up to 200 characters.`;

export function classFileName(file: File): string | null {
  const name = file.name.trim();
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES || Array.from(name).length > 200 || /[\\/\u0000-\u001f\u007f]/.test(name)) return null;
  return FILE_ACCEPT.split(',').some((extension) => name.toLowerCase().endsWith(extension)) ? name : null;
}
