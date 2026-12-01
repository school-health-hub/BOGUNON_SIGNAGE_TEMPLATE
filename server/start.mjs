import { createServer } from 'node:http';
import config from '../api/config.mjs';
import { createRuntime } from './runtime.mjs';

const api = createRuntime();
createServer((request, response) => {
  if (request.url === '/api/config') return config(request, response);
  return api(request, response);
}).listen(Number(process.env.PORT || 3000));
