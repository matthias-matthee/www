import { handleEnquiry, json } from '../api/src/intake.mjs';
import { testInbox } from './inbox.mjs';
import { routes, bodies } from 'virtual:atelier-assets';
const blocked = ['/api/', '/.'];
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === '/api/enquiries')
      return handleEnquiry(request, {
        enabled: !!env.DB,
        origin: url.origin,
        syntheticOnly: true,
        store: testInbox(env.DB),
      });
    if (!['GET', 'HEAD'].includes(request.method))
      return new Response(null, {
        status: 405,
        headers: { Allow: 'GET, HEAD' },
      });
    if (blocked.some((prefix) => path.startsWith(prefix)))
      return json(404, { error: 'Unknown route.' });
    if (!path.endsWith('/') && routes[path + '/'])
      return Response.redirect(url.origin + path + '/' + url.search, 308);
    const asset = routes[path] || routes['/404.html'];
    const [type, encoded] = bodies[asset];
    const bytes =
      request.method === 'HEAD'
        ? null
        : Uint8Array.from(atob(encoded), (item) => item.charCodeAt(0));
    const headers = {
      'Content-Type': type,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    };
    return new Response(bytes, {
      status: Object.hasOwn(routes, path) ? 200 : 404,
      headers,
    });
  },
};
