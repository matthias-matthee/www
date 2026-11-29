import { app } from '@azure/functions';
import { ManagedIdentityCredential } from '@azure/identity';
import { TableClient } from '@azure/data-tables';
import { handleEnquiry } from './intake.mjs';
import { azureLedger, notifyPending, expireRecords } from './ledger.mjs';

const env = process.env;
function storage() {
  if (
    !/^https:\/\/[a-z0-9]{3,24}\.table\.core\.windows\.net\/?$/.test(
      env.INTAKE_TABLE_URL || '',
    )
  )
    return null;
  const identity = new ManagedIdentityCredential();
  return {
    identity,
    table: new TableClient(env.INTAKE_TABLE_URL, 'StudioEnquiries', identity),
  };
}
function settings() {
  const store = storage();
  const days = Number(env.INTAKE_RETENTION_DAYS);
  if (
    !store ||
    env.INTAKE_ENABLED !== 'true' ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > 365 ||
    !env.INTAKE_ORIGIN?.startsWith('https://') ||
    !env.INTAKE_SENDER ||
    !env.INTAKE_RECIPIENT ||
    env.INTAKE_NOTICE_APPROVED !== 'true' ||
    env.INTAKE_NOTIFICATIONS_ENABLED !== 'true'
  )
    return null;
  return { ...store, days, origin: env.INTAKE_ORIGIN };
}
app.http('atelierEnquiries', {
  route: 'enquiries',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: async (request) => {
    const config = settings();
    const result = await handleEnquiry(request, {
      enabled: !!config,
      origin: config?.origin,
      syntheticOnly: false,
      store: config ? azureLedger(config.table, config.days) : undefined,
    });
    return {
      status: result.status,
      headers: Object.fromEntries(result.headers),
      body: await result.text(),
    };
  },
});
app.timer('atelierNotifications', {
  schedule: '0 */2 * * * *',
  handler: async (_timer, context) => {
    const target = storage();
    if (
      !target ||
      !env.INTAKE_SENDER ||
      !env.INTAKE_RECIPIENT ||
      env.INTAKE_NOTIFICATIONS_ENABLED !== 'true'
    )
      return;
    await notifyPending(
      target.table,
      async (item) => {
        const token = await target.identity.getToken(
          'https://graph.microsoft.com/.default',
        );
        const response = await fetch(
          'https://graph.microsoft.com/v1.0/users/' +
            encodeURIComponent(env.INTAKE_SENDER) +
            '/sendMail',
          {
            method: 'POST',
            signal: AbortSignal.timeout(15000),
            headers: {
              Authorization: 'Bearer ' + token.token,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                subject: 'Studio enquiry ' + item.reference,
                body: {
                  contentType: 'Text',
                  content:
                    'Open the private studio intake register for ' +
                    item.reference +
                    '.',
                },
                toRecipients: [
                  { emailAddress: { address: env.INTAKE_RECIPIENT } },
                ],
              },
              saveToSentItems: false,
            }),
          },
        );
        if (response.status !== 202)
          throw new Error('Mail service did not accept notification.');
      },
      context,
    );
  },
});
app.timer('atelierExpiry', {
  schedule: '0 12 * * * *',
  handler: async () => {
    const target = storage();
    if (target) await expireRecords(target.table);
  },
});
