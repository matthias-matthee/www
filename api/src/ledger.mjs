import { IntakeError } from './intake.mjs';
const partitionKey = 'studio';
const tenMinutes = 600000;
async function optional(table, rowKey) {
  try {
    return await table.getEntity(partitionKey, rowKey);
  } catch (error) {
    if (error.statusCode === 404) return null;
    throw error;
  }
}
function replay(existing, digest) {
  if (existing.digest !== digest)
    throw new IntakeError(
      409,
      'Submission key already belongs to another brief.',
    );
  return { created: false, reference: existing.reference };
}
export function azureLedger(table, retentionDays, clock = () => new Date()) {
  return {
    async save({ key, digest, reference, data }) {
      const now = clock();
      const rowKey = 'lead-' + key;
      const bucketKey = 'quota-' + Math.floor(now.getTime() / tenMinutes);
      for (let attempt = 0; attempt < 5; attempt++) {
        const prior = await optional(table, rowKey);
        if (prior) return replay(prior, digest);
        const quota = await optional(table, bucketKey);
        if (quota && quota.count >= 60)
          throw new IntakeError(429, 'Enquiry limit reached. Try again later.');
        const quotaRecord = {
          partitionKey,
          rowKey: bucketKey,
          count: (quota?.count || 0) + 1,
          expiresAt: new Date(now.getTime() + 2 * tenMinutes).toISOString(),
        };
        const item = {
          partitionKey,
          rowKey,
          digest,
          reference,
          ...data,
          state: 'pending',
          attempts: 0,
          nextAttempt: now.toISOString(),
          createdAt: now.toISOString(),
          expiresAt: new Date(
            now.getTime() + retentionDays * 86400000,
          ).toISOString(),
        };
        try {
          await table.submitTransaction([
            ['create', item],
            quota
              ? ['update', quotaRecord, 'Replace', { etag: quota.etag }]
              : ['create', quotaRecord],
          ]);
          return { created: true, reference };
        } catch (error) {
          if (![409, 412].includes(error.statusCode)) throw error;
        }
      }
      const prior = await optional(table, rowKey);
      if (prior) return replay(prior, digest);
      throw new IntakeError(
        503,
        'The studio is busy. Retry with the same submission key.',
      );
    },
  };
}
export async function notifyPending(table, send, context, now = new Date()) {
  const iso = now.toISOString();
  const filter =
    "PartitionKey eq 'studio' and (state eq 'pending' or state eq 'sending') and nextAttempt le '" +
    iso +
    "' and expiresAt gt '" +
    iso +
    "'";
  let count = 0;
  for await (const item of table.listEntities({ queryOptions: { filter } })) {
    if (++count > 50) break;
    const attempts = item.attempts + 1;
    const claim = {
      partitionKey,
      rowKey: item.rowKey,
      state: 'sending',
      attempts,
      nextAttempt: new Date(now.getTime() + 300000).toISOString(),
    };
    let lock;
    try {
      lock = await table.updateEntity(claim, 'Merge', { etag: item.etag });
    } catch (error) {
      if (error.statusCode === 412 || error.statusCode === 404) continue;
      throw error;
    }
    let state = 'mail-accepted';
    try {
      await send(item);
    } catch {
      state = attempts >= 5 ? 'attention' : 'pending';
      if (state === 'attention')
        context.error('Notification needs attention', item.reference);
    }
    const update = {
      partitionKey,
      rowKey: item.rowKey,
      state,
      nextAttempt: new Date(
        now.getTime() + Math.min(86400000, 60000 * 2 ** Math.min(attempts, 10)),
      ).toISOString(),
    };
    try {
      await table.updateEntity(update, 'Merge', { etag: lock.etag });
    } catch (error) {
      if (error.statusCode !== 412 && error.statusCode !== 404) throw error;
    }
  }
}
export async function expireRecords(table, now = new Date()) {
  let count = 0;
  const filter =
    "PartitionKey eq 'studio' and expiresAt le '" + now.toISOString() + "'";
  for await (const item of table.listEntities({
    queryOptions: { filter, select: ['PartitionKey', 'RowKey'] },
  })) {
    if (++count > 500) break;
    try {
      await table.deleteEntity(partitionKey, item.rowKey, { etag: item.etag });
    } catch (error) {
      if (error.statusCode !== 412 && error.statusCode !== 404) throw error;
    }
  }
}
