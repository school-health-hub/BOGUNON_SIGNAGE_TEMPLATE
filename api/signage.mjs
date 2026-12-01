import { createRuntime } from '../server/runtime.mjs';

let api;

export default function handler(request, response) {
  try {
    api ||= createRuntime();
  } catch {
    // Vercel build and cold-start diagnostics must not expose credential contents.
    response.writeHead(503, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    }).end(JSON.stringify({ error: 'Signage runtime is not configured' }));
    return;
  }
  // A Vercel rewrite may pass the internal function URL to its Node handler.
  // Restore the API path from the rewrite, preserving the caller's query parameters.
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/api/signage') {
    const namespaces = url.searchParams.getAll('_signage_namespace');
    const paths = url.searchParams.getAll('_signage_path');
    if (namespaces.length !== 1 || !/^(admin|player)$/.test(namespaces[0]) ||
        paths.length !== 1 || !/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(paths[0])) {
      response.writeHead(404, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    url.pathname = '/api/' + namespaces[0] + '/' + paths[0];
  }
  url.searchParams.delete('_signage_namespace');
  url.searchParams.delete('_signage_path');
  request.url = url.pathname + url.search;
  return api(request, response);
}
