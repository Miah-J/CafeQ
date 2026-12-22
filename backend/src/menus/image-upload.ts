import { randomUUID } from 'crypto';
import { writeFile } from 'fs/promises';
import { join } from 'path';
import { BadRequestException } from '@nestjs/common';
import { UPLOADS_DIR } from '../app.setup';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Reads the type from the content; names and headers come from the client. */
export function imageExtension(content: Buffer): string | null {
  const ascii = (from: number, to: number) =>
    content.toString('latin1', from, to);
  if (content.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
    return 'jpg';
  }
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  return null;
}

export async function saveImage(content: Buffer): Promise<string> {
  const extension = imageExtension(content);
  if (!extension) {
    throw new BadRequestException('Upload a JPEG, PNG or WebP image');
  }
  const filename = `${randomUUID()}.${extension}`;
  await writeFile(join(UPLOADS_DIR, filename), content);
  return filename;
}
