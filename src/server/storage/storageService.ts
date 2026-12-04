import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getServerConfig } from '../config/env.ts';
import { AppError } from '../errors.ts';

const ALLOWED_IMAGE_MAGIC: Record<string, { ext: string; mime: string }> = {
  png: { ext: '.png', mime: 'image/png' },
  jpg: { ext: '.jpg', mime: 'image/jpeg' },
  webp: { ext: '.webp', mime: 'image/webp' },
};

const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

function detectImageType(buf: Buffer): { ext: string; mime: string } | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return ALLOWED_IMAGE_MAGIC.png;
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return ALLOWED_IMAGE_MAGIC.jpg;
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return ALLOWED_IMAGE_MAGIC.webp;
  }
  return null;
}

export class LocalStorageAdapter {
  private get baseDir(): string {
    return path.resolve(process.cwd(), getServerConfig().storageLocalDir);
  }

  private resolveSafePath(relativeName: string): string {
    const cleanName = path.basename(relativeName);
    const resolved = path.resolve(this.baseDir, cleanName);
    if (!resolved.startsWith(this.baseDir + path.sep)) {
      throw new AppError(400, 'INVALID_PATH', 'Invalid storage path.');
    }
    return resolved;
  }

  async saveUserAvatar(userId: string, base64DataUrl: string): Promise<{ fileKey: string; mime: string }> {
    const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(base64DataUrl.trim());
    if (!match) {
      throw new AppError(400, 'INVALID_IMAGE', 'Avatar must be a PNG, JPEG, or WebP image.');
    }
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_AVATAR_BYTES) {
      throw new AppError(400, 'FILE_TOO_LARGE', 'Avatar must be under 2 MB.');
    }

    // Validate magic bytes rather than trusting file extension or data URL header alone
    const detected = detectImageType(buffer);
    if (!detected) {
      throw new AppError(400, 'UNSUPPORTED_FILE_CONTENT', 'Uploaded file content does not match a valid image.');
    }

    await fs.mkdir(this.baseDir, { recursive: true });
    const fileKey = `avatar_${userId.replace(/[^a-zA-Z0-9-]/g, '')}_${crypto.randomBytes(6).toString('hex')}${detected.ext}`;
    const targetPath = this.resolveSafePath(fileKey);
    await fs.writeFile(targetPath, buffer);
    return { fileKey, mime: detected.mime };
  }

  async readFile(fileKey: string): Promise<{ buffer: Buffer; mime: string } | null> {
    const targetPath = this.resolveSafePath(fileKey);
    try {
      const buffer = await fs.readFile(targetPath);
      const detected = detectImageType(buffer);
      return { buffer, mime: detected?.mime ?? 'application/octet-stream' };
    } catch {
      return null;
    }
  }

  async deleteFile(fileKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(fileKey);
    try {
      await fs.unlink(targetPath);
    } catch {
      // Ignore missing files during cleanup
    }
  }
}

export const storageAdapter = new LocalStorageAdapter();
