/**
 * Format des messages de synchro, commun au front et au serveur.
 * Un seul fichier, sans import relatif : le front refuse un import qui finit par `.ts`.
 */
import { z } from 'zod';

export const SYNC_PROTOCOL = 1;
export const MAX_PUSH_ENTRIES = 100;

/** En-tête de la suppression du compte : l'identifiant du compte que l'app affiche. */
export const EXPECTED_ACCOUNT_HEADER = 'x-expected-account';

const id = z.uuid();
// Avant l'an 100, la date est relue fausse, et PostgreSQL refuse l'année 0.
const date = z.iso.datetime().refine((value) => !value.startsWith('00'));
const version = z.int().nonnegative();
const seq = z.int().positive();

export const listNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  // PostgreSQL ne stocke pas le caractère nul.
  .refine((name) => !name.includes('\u0000'));

export const listCreateSchema = z.strictObject({ name: listNameSchema, createdAt: date });

export const listUpdateSchema = z
  .strictObject({ name: listNameSchema.exactOptional(), deletedAt: date.exactOptional() })
  .refine((fields) => Object.keys(fields).length > 0);

export const listRowSchema = z.object({
  id,
  name: z.string(),
  createdAt: date,
  deletedAt: date.nullable(),
});

// `table` et `fields` restent larges : une entrée fautive est refusée seule, sans bloquer l'envoi.
export const pushEntrySchema = z.object({
  seq,
  // Borné aux noms simples : un refus retient ce texte, et PostgreSQL ne les stocke pas tous.
  table: z.string().regex(/^[a-z_]{1,50}$/),
  rowId: id,
  op: z.enum(['create', 'update']),
  fields: z.record(z.string(), z.unknown()),
});

export const refusalReasonSchema = z.enum(['invalid', 'not-found', 'already-exists']);

export const pushRequestSchema = z.object({
  protocol: z.literal(SYNC_PROTOCOL),
  accountId: id,
  clientId: id,
  entries: z
    .array(pushEntrySchema)
    .min(1)
    .max(MAX_PUSH_ENTRIES)
    .refine((entries) =>
      entries.every((entry, index) => entry.seq > (entries[index - 1]?.seq ?? 0)),
    ),
});

export const pushResponseSchema = z.object({
  lastSeq: version,
  refused: z.array(
    z.object({
      seq,
      table: z.string(),
      rowId: id,
      reason: refusalReasonSchema,
      row: listRowSchema.nullable(),
    }),
  ),
});

export const pullRequestSchema = z.object({
  protocol: z.literal(SYNC_PROTOCOL),
  accountId: id,
  lists: z.record(id, version),
});

export const pullResponseSchema = z.object({
  lists: z.array(z.object({ version, list: listRowSchema })),
  removed: z.array(id),
});

export const announcementSchema = z.object({ id, version });

export type ListCreate = z.infer<typeof listCreateSchema>;
export type ListUpdate = z.infer<typeof listUpdateSchema>;
export type ListRow = z.infer<typeof listRowSchema>;
export type PushEntry = z.infer<typeof pushEntrySchema>;
export type RefusalReason = z.infer<typeof refusalReasonSchema>;
export type PushRequest = z.infer<typeof pushRequestSchema>;
export type PushResponse = z.infer<typeof pushResponseSchema>;
export type PullRequest = z.infer<typeof pullRequestSchema>;
export type PullResponse = z.infer<typeof pullResponseSchema>;
export type Announcement = z.infer<typeof announcementSchema>;
