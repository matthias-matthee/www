import { IntakeError } from '../api/src/intake.mjs';
export function testInbox(db) {
  return {
    async save({ key, digest, reference, data }) {
      const now = Math.floor(Date.now() / 1000);
      const results = await db.batch([
        db
          .prepare('DELETE FROM review_inbox WHERE created_at < ?')
          .bind(now - 7 * 86400),
        db
          .prepare(
            'INSERT INTO review_inbox (submission_key,digest,reference,kind,project,created_at) SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM review_inbox WHERE created_at >= ?) < 120 ON CONFLICT(submission_key) DO NOTHING',
          )
          .bind(key, digest, reference, data.kind, data.ref, now, now - 600),
        db
          .prepare(
            'SELECT digest,reference FROM review_inbox WHERE submission_key=?',
          )
          .bind(key),
      ]);
      const existing = results[2].results[0];
      if (!existing) throw new IntakeError(429, 'Please retry later.');
      if (existing.digest !== digest)
        throw new IntakeError(409, 'This key belongs to another sample.');
      return {
        created: results[1].meta.changes === 1,
        reference: existing.reference,
      };
    },
  };
}
