import test from 'node:test';
import assert from 'node:assert/strict';
import { azureLedger, notifyPending, expireRecords } from '../src/ledger.mjs';
const stamp = new Date('2026-11-29T08:00:00Z');
const item = {
  key: 'sample-key',
  digest: 'A',
  reference: 'MM-SAMPLE',
  data: {
    kind: 'general',
    email: 'test@example.invalid',
    message: 'Synthetic test',
  },
};
const httpError = (statusCode) =>
  Object.assign(new Error('table response'), { statusCode });
function memory() {
  const rows = new Map();
  let version = 0;
  const write = (value) => {
    const entity = { ...value, etag: String(++version) };
    rows.set(value.rowKey, entity);
    return { etag: entity.etag };
  };
  return {
    rows,
    async getEntity(_p, k) {
      if (!rows.has(k)) throw httpError(404);
      return { ...rows.get(k) };
    },
    async submitTransaction(actions) {
      for (const [op, row, , options] of actions) {
        const prior = rows.get(row.rowKey);
        if (op === 'create' && prior) throw httpError(409);
        if (op === 'update' && prior?.etag !== options.etag)
          throw httpError(412);
      }
      for (const [, row] of actions) write(row);
    },
    async updateEntity(change, _mode, { etag }) {
      const row = rows.get(change.rowKey);
      if (!row) throw httpError(404);
      if (row.etag !== etag) throw httpError(412);
      return write({ ...row, ...change });
    },
    async *listEntities({ queryOptions: { filter } }) {
      const cutoff = filter.match(/(?:nextAttempt|expiresAt) le '([^']+)'/)[1];
      for (const value of [...rows.values()]) {
        if (filter.includes('state eq')) {
          if (!['pending', 'sending'].includes(value.state) ||
              value.nextAttempt > cutoff || value.expiresAt <= cutoff) continue;
        } else if (value.expiresAt > cutoff) continue;
        yield { ...value };
      }
    },
    async deleteEntity(_p, k) {
      rows.delete(k);
    },
  };
}
test('lead, pending notification and quota change commit together with replay protection', async () => {
  const store = memory(),
    ledger = azureLedger(store, 7, () => stamp);
  const outcomes = await Promise.all([ledger.save(item), ledger.save(item)]);
  assert.equal(outcomes.filter((o) => o.created).length, 1);
  assert.equal(store.rows.get('lead-sample-key').state, 'pending');
  assert.equal(
    [...store.rows.values()].find((x) => x.rowKey.startsWith('quota-')).count,
    1,
  );
  await assert.rejects(
    ledger.save({ ...item, digest: 'B' }),
    (e) => e.status === 409,
  );
});
test('notification failures retry, service acceptance stops retries, and expiry removes records', async () => {
  const store = memory();
  await azureLedger(store, 7, () => stamp).save(item);
  const ctx = { error() {} };
  await notifyPending(
    store,
    async () => {
      throw new Error('test failure');
    },
    ctx,
    stamp,
  );
  assert.equal(store.rows.get('lead-sample-key').state, 'pending');
  await notifyPending(store, async () => assert.fail('retry attempted early'), ctx, stamp);
  assert.equal(store.rows.get('lead-sample-key').attempts, 1);
  await notifyPending(
    store,
    async () => {},
    ctx,
    new Date(stamp.getTime() + 600000),
  );
  assert.equal(store.rows.get('lead-sample-key').state, 'mail-accepted');
  let sent = 0;
  await notifyPending(
    store,
    async () => {
      sent++;
    },
    ctx,
    stamp,
  );
  assert.equal(sent, 0);
  await expireRecords(store, new Date(stamp.getTime() + 86400000));
  assert.ok(store.rows.has('lead-sample-key'));
  assert.equal(store.rows.size, 1);
  await expireRecords(store, new Date(stamp.getTime() + 8 * 86400000));
  assert.equal(store.rows.size, 0);
});
