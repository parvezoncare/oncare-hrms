/** Profile photos: JPEG, PNG or WebP, identified by the file's own first bytes, never by its name or claimed type. */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

const KINDS: { mime: string; ext: string; matches: (b: Buffer) => boolean }[] = [
  { mime: "image/jpeg", ext: "jpg", matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", ext: "png", matches: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/webp", ext: "webp", matches: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
];

export function sniffImage(bytes: Buffer): { mime: string; ext: string } | null {
  const kind = KINDS.find((k) => k.matches(bytes));
  return kind ? { mime: kind.mime, ext: kind.ext } : null;
}