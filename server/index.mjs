import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { errorMessage, RequestError } from './errors.mjs';
import { openStore } from './store.mjs';

const rootDirectory = fileURLToPath(new URL('../', import.meta.url));
const staticDirectory = resolve(rootDirectory, 'dist');
const store = openStore(process.env.DATA_DIR ?? resolve(rootDirectory, 'data'));
const port = Number(process.env.PORT || 8080);
const sessionCookie = 'buckme_session';
const maxBodySize = 32 * 1024;
const contentTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.avif', 'image/avif'],
  ['.ico', 'image/x-icon'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
]);

function sendJson(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(value));
}

function getToken(request) {
  const cookies = (request.headers.cookie ?? '').split(';').map((cookie) => cookie.trim());
  const token = cookies.find((cookie) => cookie.startsWith(`${sessionCookie}=`))?.slice(sessionCookie.length + 1);
  return /^[a-zA-Z0-9_-]{43}$/.test(token ?? '') ? token : null;
}

function setSession(response, token) {
  const maxAge = token ? 60 * 60 * 24 * 400 : 0;
  const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
  response.setHeader('Set-Cookie', `${sessionCookie}=${token ?? ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}

function signedIn(response, { session, token }) {
  setSession(response, token);
  sendJson(response, 200, { session });
}

function requireRole(token, role) {
  const session = store.session(token);
  if (!session) throw new RequestError(401, 'signIn');
  if (session.role !== role) throw new RequestError(403, 'switchAccount');
  return session;
}

function requireSameOrigin(request) {
  if (request.headers['sec-fetch-site'] === 'cross-site') {
    throw new RequestError(403, 'sameOrigin');
  }

  if (request.headers.origin) {
    const origin = URL.parse(request.headers.origin);
    if (!origin || origin.host !== request.headers.host) {
      throw new RequestError(403, 'sameOrigin');
    }
  }
}

async function readObject(request) {
  const contentType = request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    throw new RequestError(415, 'jsonRequired');
  }

  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBodySize) {
      request.resume();
      throw new RequestError(413, 'requestTooLarge');
    }
    chunks.push(chunk);
  }

  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {
    // Invalid JSON and values other than objects use the same response.
  }
  throw new RequestError(400, 'jsonObjectRequired');
}

function profileId(value) {
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(id) || id < 1) throw new RequestError(400, 'chooseProfile');
  return id;
}

function passwordValue(value) {
  if (typeof value !== 'string') throw new RequestError(400, 'enterPassword');
  return value;
}

function currencyAmount(value) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RequestError(400, 'positiveAmount');
  }
  return value;
}

function profileNames(firstName, lastName = '') {
  if (typeof firstName !== 'string' || !firstName.trim()) {
    throw new RequestError(400, 'firstName');
  }
  if (typeof lastName !== 'string') throw new RequestError(400, 'lastName');
  return [firstName.trim(), lastName.trim()];
}

function depositCode(value) {
  if (typeof value !== 'string' || !/^[a-z0-9]{4}$/.test(value)) {
    throw new RequestError(400, 'enterKey');
  }
  return value;
}

function positiveInteger(value, fallback, max) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? Math.min(number, max) : fallback;
}

async function handleApi(request, response, url) {
  const token = getToken(request);
  if (request.method === 'POST') requireSameOrigin(request);

  switch (`${request.method} ${url.pathname}`) {
    case 'GET /api/health':
      return sendJson(response, 200, { status: 'ok' });
    case 'GET /api/bootstrap': {
      const result = store.bootstrap(token);
      if (token) setSession(response, result.session ? token : null);
      return sendJson(response, 200, result);
    }
    case 'POST /api/admin/login': {
      const { username, password } = await readObject(request);
      if (username !== 'admin' || password !== 'admin') {
        throw new RequestError(401, 'adminCredentials');
      }
      return signedIn(response, store.adminLogin(token));
    }
    case 'POST /api/activate': {
      const { profileId: id, password } = await readObject(request);
      return signedIn(response, await store.activate(profileId(id), passwordValue(password), token));
    }
    case 'POST /api/login': {
      const { profileId: id, password } = await readObject(request);
      return signedIn(response, await store.login(profileId(id), passwordValue(password), token));
    }
    case 'POST /api/logout':
      store.logout(token);
      setSession(response, null);
      return sendJson(response, 200, { session: null });
    case 'GET /api/account': {
      const { id } = requireRole(token, 'user');
      const page = positiveInteger(url.searchParams.get('page'), 1, Number.MAX_SAFE_INTEGER);
      const limit = positiveInteger(url.searchParams.get('limit'), 6, 50);
      return sendJson(response, 200, store.account(id, page, limit));
    }
    case 'POST /api/transfer': {
      const { id } = requireRole(token, 'user');
      const { recipientId, amount } = await readObject(request);
      return sendJson(response, 200, store.transfer(id, profileId(recipientId), currencyAmount(amount)));
    }
    case 'POST /api/deposit': {
      const { id } = requireRole(token, 'user');
      const { code } = await readObject(request);
      return sendJson(response, 200, store.deposit(id, depositCode(code)));
    }
    case 'GET /api/admin':
      requireRole(token, 'admin');
      return sendJson(response, 200, store.admin());
    case 'POST /api/admin/profiles': {
      requireRole(token, 'admin');
      const { firstName, lastName } = await readObject(request);
      return sendJson(response, 201, store.createProfile(...profileNames(firstName, lastName)));
    }
    case 'POST /api/admin/credit': {
      requireRole(token, 'admin');
      const { profileId: id, amount } = await readObject(request);
      return sendJson(response, 200, store.credit(profileId(id), currencyAmount(amount)));
    }
    case 'POST /api/admin/codes': {
      requireRole(token, 'admin');
      const { amount } = await readObject(request);
      return sendJson(response, 201, store.createCode(currencyAmount(amount)));
    }
    default:
      throw new RequestError(404, 'pageUnavailable');
  }
}

async function handleStatic(request, response, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    throw new RequestError(405, 'openApp');
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    throw new RequestError(400, 'invalidAddress');
  }
  if (pathname.includes('\0')) throw new RequestError(400, 'invalidAddress');
  const requestedFile = resolve(staticDirectory, `.${pathname}`);
  if (requestedFile !== staticDirectory && !requestedFile.startsWith(`${staticDirectory}${sep}`)) {
    throw new RequestError(404, 'pageUnavailable');
  }

  const file = extname(requestedFile) ? requestedFile : resolve(staticDirectory, 'index.html');
  const info = await stat(file).catch((error) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  });
  if (!info?.isFile()) throw new RequestError(404, 'pageUnavailable');

  response.writeHead(200, {
    'Content-Type': contentTypes.get(extname(file)) ?? 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (request.method === 'HEAD') return response.end();
  await pipeline(createReadStream(file), response);
}

const server = createServer({ requestTimeout: 15_000 }, async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  try {
    const url = new URL(request.url, 'http://buckme.local');
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      await handleApi(request, response, url);
    } else {
      await handleStatic(request, response, url);
    }
  } catch (error) {
    if (response.headersSent || response.destroyed) return;
    const expected = error instanceof RequestError;
    if (!expected) console.error(error);
    const status = expected ? error.status : 500;
    const messageKey = expected ? error.messageKey : 'unavailable';
    sendJson(response, status, { error: errorMessage(messageKey, request.headers['accept-language']) });
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`BuckMe is listening on http://0.0.0.0:${server.address().port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => store.close()));
}
