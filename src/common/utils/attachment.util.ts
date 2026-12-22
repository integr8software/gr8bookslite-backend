import type { Prisma } from '#gr8neo/prisma/books';

/** For list responses: keeps attachment names and sizes only. The files themselves load with the single record. */
export function withoutAttachmentFileData(attachments: Prisma.JsonValue): Prisma.JsonValue {
  if (!Array.isArray(attachments)) return attachments;
  return attachments.map((attachment) => {
    if (typeof attachment !== 'object' || attachment === null || Array.isArray(attachment)) return attachment;
    const details = { ...attachment };
    delete details.dataUrl;
    return details;
  });
}
