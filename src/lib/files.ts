import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { serverEnv } from "@/lib/env";

const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export interface StoredFile {
  buffer: Buffer;
  contentType: string;
}

function baseDir(): string {
  return path.resolve(serverEnv.filesDir);
}

function safeResolve(relativePath: string): string | null {
  if (!relativePath || relativePath.includes("\0")) return null;
  const base = baseDir();
  const resolved = path.resolve(base, relativePath);
  if (resolved !== base && !resolved.startsWith(`${base}${path.sep}`)) return null;
  return resolved;
}

/** Validate and store an uploaded image under FILES_DIR/<folder>. Returns its relative path. */
export async function saveUploadedImage(file: File, folder: string): Promise<string> {
  const ext = ALLOWED_TYPES[file.type];
  if (!ext) {
    throw new Error("Upload a JPG, PNG or WebP image.");
  }
  if (file.size <= 0) {
    throw new Error("The uploaded image is empty.");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Image must be 5 MB or smaller.");
  }
  const folderSegments = folder.split("/");
  if (
    folderSegments.length === 0 ||
    folderSegments.some((segment) => !/^[a-z0-9-]+$/i.test(segment))
  ) {
    throw new Error("Invalid upload folder.");
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const filename = `${randomUUID()}.${ext}`;
  const relativePath = `${folder}/${filename}`;
  const target = safeResolve(relativePath);
  if (!target) throw new Error("Invalid upload path.");
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(/*turbopackIgnore: true*/ target, buffer);
  return relativePath;
}

/** Remove a stored file (used to clean up when the DB transaction fails). */
export async function deleteStoredFile(relativePath: string): Promise<void> {
  const target = safeResolve(relativePath);
  if (!target) return;
  try {
    await unlink(/*turbopackIgnore: true*/ target);
  } catch {
    // Best-effort cleanup.
  }
}

/** Read a stored file safely (path-traversal protected). */
export async function readStoredFile(relativePath: string): Promise<StoredFile | null> {
  const target = safeResolve(relativePath);
  if (!target) return null;
  try {
    const buffer = await readFile(/*turbopackIgnore: true*/ target);
    const ext = path.extname(target).slice(1).toLowerCase();
    return { buffer, contentType: CONTENT_TYPES[ext] ?? "application/octet-stream" };
  } catch {
    return null;
  }
}
