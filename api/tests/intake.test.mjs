import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleEnquiry } from '../src/intake.mjs';
import { testInbox } from '../../review/inbox.mjs';
import definitions from '../shared/intake.json' with { type: 'json' };
const origin = 'https://studio.example';
const key = '922a221d-757f-41e8-8b7c-d1c9cb8a1234';
const sample = {
  kind: 'commission',
  ref: 'rowdy-street',
  ...definitions.sample,
  noticeAccepted: true,
  noticeVersion: '2026-11-29',
};
function harness() {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE review_inbox (submission_key TEXT PRIMARY KEY,digest TEXT NOT NULL,reference TEXT NOT NULL,kind TEXT NOT NULL,project TEXT NOT NULL,created_at INTEGER NOT NULL)',
  );
  const binding = {
    prepare(sql) {
      return {
        bind(...args) {
          return { sql, args };
        },
      };
    },
    async batch(entries) {
      db.exec('BEGIN');
      try {
        const out = entries.map(({ sql, args }) => {
          const stmt = db.prepare(sql);
          return sql.startsWith('SELECT')
            ? { results: stmt.all(...args) }
            : { meta: { changes: stmt.run(...args).changes } };
        });
        db.exec('COMMIT');
        return out;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const options = {
    enabled: true,
    origin,
    syntheticOnly: true,
    store: testInbox(binding),
  };
  const send = (data = sample, opts = {}) =>
    handleEnquiry(
      new Request(origin + '/api/enquiries', {
        method: opts.method || 'POST',
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
          ...opts.headers,
        },
        body: opts.raw ?? JSON.stringify(data),
      }),
      { ...options, ...opts.settings },
    );
  return { db, send };
}
test('repeated and concurrent review submissions make one durable test inbox entry', async () => {
  const { db, send } = harness();
  const responses = await Promise.all([send(), send(), send()]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 200, 201]);
  const receipts = await Promise.all(responses.map((r) => r.json()));
  assert.equal(new Set(receipts.map((r) => r.reference)).size, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM review_inbox').get().n, 1);
  assert.equal(
    db.prepare('SELECT project FROM review_inbox').get().project,
    'rowdy-street',
  );
  assert.equal((await send({ ...sample, ref: 'fold-study' })).status, 409);
});
test('preview rejects real details, stale notices, unexpected fields and unknown references', async () => {
  const { db, send } = harness();
  for (const change of [
    { email: 'person@example.org' },
    { message: 'Please call me personally.' },
    { noticeAccepted: false },
    { noticeVersion: 'old' },
    { ref: 'arbitrary' },
    { kind: 'unknown' },
    { extra: true },
  ])
    assert.equal((await send({ ...sample, ...change })).status, 400);
  assert.equal(db.prepare('SELECT count(*) AS n FROM review_inbox').get().n, 0);
});
test('closed, cross-origin, oversized and malformed requests cannot write a brief', async () => {
  const { send } = harness();
  assert.equal(
    (await send(sample, { settings: { enabled: false } })).status,
    503,
  );
  assert.equal(
    (await send(sample, { headers: { Origin: 'https://elsewhere.example' } }))
      .status,
    403,
  );
  assert.equal(
    (await send(sample, { headers: { 'Idempotency-Key': 'bad' } })).status,
    400,
  );
  assert.equal(
    (await send(sample, { headers: { 'Content-Type': 'text/plain' } })).status,
    415,
  );
  assert.equal((await send(sample, { raw: '{' })).status, 400);
  assert.equal((await send(sample, { raw: 'a'.repeat(8200) })).status, 413);
});
test('a storage failure gives a retryable response without a receipt', async () => {
  const { send } = harness();
  const response = await send(sample, {
    settings: {
      store: {
        save() {
          throw new Error('private data');
        },
      },
    },
  });
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /reference|private data/);
});
