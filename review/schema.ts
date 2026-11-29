import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';
export const inbox = sqliteTable(
  'review_inbox',
  {
    submissionKey: text('submission_key').primaryKey(),
    digest: text('digest').notNull(),
    reference: text('reference').notNull(),
    kind: text('kind').notNull(),
    project: text('project').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('review_created_at').on(table.createdAt)],
);
