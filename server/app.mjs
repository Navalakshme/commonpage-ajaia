import { api } from './api.mjs';

const securityHeaders = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff'
};

export function makeApp(assets) {
  return {
    async fetch(request, { DB }) {
      const route = new URL(request.url).pathname;
      if (route.startsWith('/api/')) return api(request, DB);
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not supported', { status: 405, headers: { Allow: 'GET, HEAD', ...securityHeaders } });
      }
      const asset = assets[route];
      if (!asset) return new Response('Not found', { status: 404, headers: securityHeaders });
      const body = request.method === 'HEAD' ? null
        : asset.base64 ? Uint8Array.from(atob(asset.base64), character => character.charCodeAt(0)) : asset.content;
      return new Response(body, {
        headers: { ...securityHeaders, 'Content-Type': asset.type, 'Cache-Control': 'no-cache' }
      });
    }
  };
}
