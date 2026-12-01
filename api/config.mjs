import { firebaseConfig } from '../server/config.mjs';

export default function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json');
  if (request.method !== 'GET') return response.writeHead(405).end();
  try { response.end(JSON.stringify(firebaseConfig())); }
  catch { response.writeHead(503).end(JSON.stringify({ error: '학교 설정이 필요합니다.' })); }
}
