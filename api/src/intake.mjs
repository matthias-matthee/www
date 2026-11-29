import definitions from '../shared/intake.json' with { type: 'json' };

const fields = [
  'kind',
  'ref',
  'email',
  'message',
  'noticeAccepted',
  'noticeVersion',
];
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const noticeVersion = '2026-11-29';
export class IntakeError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function fail(status, message) {
  throw new IntakeError(status, message);
}
export function json(status, data) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
async function readBody(request) {
  const limit = 8192;
  if (Number(request.headers.get('content-length')) > limit)
    fail(413, 'Brief is too large.');
  if (!request.body) fail(400, 'Missing brief.');
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0,
    result = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        fail(413, 'Brief is too large.');
      }
      result += decoder.decode(value, { stream: true });
    }
    return JSON.parse(result + decoder.decode());
  } catch (error) {
    if (error instanceof IntakeError) throw error;
    fail(400, 'Invalid JSON.');
  } finally {
    reader.releaseLock();
  }
}
export function validate(input, syntheticOnly) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !fields.includes(key))
  )
    fail(400, 'Invalid brief.');
  if (
    typeof input.kind !== 'string' ||
    typeof input.ref !== 'string' ||
    !Object.hasOwn(definitions.kinds, input.kind) ||
    (input.ref && !Object.hasOwn(definitions.references, input.ref))
  )
    fail(400, 'Unknown enquiry type or reference.');
  if (input.noticeAccepted !== true || input.noticeVersion !== noticeVersion)
    fail(400, 'Review the current enquiry notice.');
  if (typeof input.email !== 'string' || typeof input.message !== 'string')
    fail(400, 'Contact and message are required.');
  const email = input.email.trim().toLowerCase(),
    message = input.message.trim();
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    message.length < 12 ||
    message.length > 2000 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(email + message)
  )
    fail(400, 'Check the reply email and brief.');
  if (
    syntheticOnly &&
    (email !== definitions.sample.email ||
      message !== definitions.sample.message)
  )
    fail(400, 'Use the supplied sample details.');
  return {
    kind: input.kind,
    ref: input.ref,
    email,
    message,
    noticeAccepted: true,
    noticeVersion,
  };
}
export async function handleEnquiry(request, options) {
  try {
    if (request.method !== 'POST')
      return new Response(null, {
        status: 405,
        headers: { Allow: 'POST', 'Cache-Control': 'no-store' },
      });
    if (!options.enabled) return json(503, { error: 'Intake is closed.' });
    if (request.headers.get('origin') !== options.origin)
      fail(403, 'Origin is not allowed.');
    if (
      request.headers.get('content-type')?.split(';')[0].trim() !==
      'application/json'
    )
      fail(415, 'JSON is required.');
    const key = request.headers.get('idempotency-key') || '';
    if (!uuid.test(key)) fail(400, 'Invalid submission key.');
    const data = validate(await readBody(request), options.syntheticOnly);
    const bytes = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(data)),
    );
    const digest = Array.from(new Uint8Array(bytes), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('');
    const reference =
      'MM-' + key.toLowerCase().replaceAll('-', '').slice(0, 20).toUpperCase();
    const saved = await options.store.save({
      key: key.toLowerCase(),
      digest,
      reference,
      data,
    });
    return json(saved.created ? 201 : 200, {
      reference: saved.reference,
      replayed: !saved.created,
    });
  } catch (error) {
    if (error instanceof IntakeError)
      return json(error.status, { error: error.message });
    return json(503, {
      error:
        'Receipt could not be confirmed. Retry with the same submission key.',
    });
  }
}
