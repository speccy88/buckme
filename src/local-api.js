import { errorMessage, RequestError } from '../server/errors.mjs';
import { validLedger } from './ledger.js';

export const STORAGE_KEY = 'buckme:local:v1';
// Keep this browser's admin password independent of imported family records.
export const ADMIN_KEY = 'buckme:admin:v1';
const sessionKey = 'buckme:session:v1';
const messages = {
  configured: ['Le mot de passe admin existe déjà. Connectez-vous.', 'An admin password already exists. Please sign in.'],
  blocked: ['Autorisez le stockage dans ce navigateur pour utiliser BuckMe.', 'Allow browser storage to use BuckMe.'],
  full: ['Le stockage du navigateur est plein. Libérez de l’espace, puis réessayez.', 'Browser storage is full. Free up space and try again.'],
  invalid: ['Impossible de lire les données locales de BuckMe. Elles sont conservées sans modification.', 'BuckMe could not read the local data. It has been left unchanged.'],
  unsupported: ['Ouvrez BuckMe en HTTPS dans un navigateur récent.', 'Open BuckMe over HTTPS in a current browser.'],
};

function storage(operation) {
  try {
    return operation();
  } catch (error) {
    if (error.name === 'QuotaExceededError') throw new RequestError(507, 'full');
    throw new RequestError(503, 'blocked');
  }
}

// A restore and every read-modify-write operation use the same cross-tab lock.
export function withLocalLock(operation) {
  if (!globalThis.navigator?.locks) throw new RequestError(503, 'unsupported');
  return navigator.locks.request(STORAGE_KEY, operation);
}

export function readLedger() {
  const raw = storage(() => localStorage.getItem(STORAGE_KEY));
  if (raw === null) {
    if (!globalThis.crypto?.randomUUID) throw new RequestError(503, 'unsupported');
    return { version: 1, ledgerId: crypto.randomUUID(), profiles: [], transactions: [], codes: [] };
  }
  try {
    const ledger = JSON.parse(raw);
    if (validLedger(ledger)) return ledger;
  } catch {
    // Never replace unreadable data with a fresh account list.
  }
  throw new RequestError(500, 'invalid');
}

function publicProfile({ id, firstName, lastName }) {
  return { id, firstName, lastName, name: [firstName, lastName].filter(Boolean).join(' ') };
}

function profileStatus(profile) {
  return { ...publicProfile(profile), activated: Boolean(profile.passwordHash) };
}

const collator = new Intl.Collator('fr-CA', { sensitivity: 'base' });
function sortedProfiles(ledger) {
  return [...ledger.profiles].sort((a, b) =>
    collator.compare(a.firstName, b.firstName) || collator.compare(a.lastName, b.lastName) || a.id - b.id);
}

function findProfile(ledger, value) {
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(id) || id < 1) throw new RequestError(400, 'chooseProfile');
  const profile = ledger.profiles[id - 1];
  if (!profile) throw new RequestError(404, 'profileMissing');
  return profile;
}

function adminHash() {
  return storage(() => localStorage.getItem(ADMIN_KEY));
}

function adminSession(hash) {
  // Bind this tab to the current setup and invalidate legacy 'admin' sessions.
  return 'admin:' + hash.slice(0, 32);
}

function readSession(ledger) {
  const saved = storage(() => sessionStorage.getItem(sessionKey));
  const hash = adminHash();
  if (hash && saved === adminSession(hash)) return { role: 'admin' };
  if (!saved) return null;
  const profile = ledger.profiles.find((p) => saved === `${ledger.ledgerId}:${p.id}`);
  return profile?.passwordHash ? { role: 'user', ...publicProfile(profile) } : null;
}

function saveSession(value) {
  storage(() => value === null ? sessionStorage.removeItem(sessionKey) : sessionStorage.setItem(sessionKey, value));
}

function requireRole(session, role) {
  if (!session) throw new RequestError(401, 'signIn');
  if (session.role !== role) throw new RequestError(403, 'switchAccount');
}

function hex(bytes) {
  return Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password, storedHash) {
  if (typeof password !== 'string' || !password.trim()) throw new RequestError(400, 'enterPassword');
  if (!globalThis.crypto?.subtle) throw new RequestError(503, 'unsupported');
  const salt = storedHash
    ? Uint8Array.from(storedHash.slice(0, 32).match(/../g), (pair) => parseInt(pair, 16))
    : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const hash = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, key, 256);
  return `${hex(salt)}:${hex(new Uint8Array(hash))}`;
}

function positiveAmount(amount) {
  if (!Number.isSafeInteger(amount) || amount < 1) throw new RequestError(400, 'positiveAmount');
  return amount;
}

function moveBalance(ledger, profile, kind, amount, description, createdAt) {
  const balance = profile.balance + amount;
  if (balance < 0) throw new RequestError(409, 'insufficientFunds');
  if (!Number.isSafeInteger(balance)) throw new RequestError(400, 'balanceLimit');
  profile.balance = balance;
  ledger.transactions.push({ id: ledger.transactions.length + 1, profileId: profile.id, kind, amount, description, createdAt });
  return { amount, balance };
}

function newCode(ledger, amount, createdAt) {
  const taken = new Set(ledger.codes.map((entry) => entry.code));
  for (let attempt = 0; attempt < 128; attempt++) {
    const code = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => (n % 36).toString(36)).join('');
    if (!/\d/.test(code) || !/[a-z]/.test(code) || taken.has(code)) continue;
    const entry = { id: ledger.codes.length + 1, code, amount, createdAt, usedAt: null };
    ledger.codes.push({ ...entry, usedById: null });
    return { ...entry, usedBy: null };
  }
  throw new RequestError(503, 'keyUnavailable');
}

function account(ledger, id, params) {
  const profile = findProfile(ledger, id);
  const recipients = sortedProfiles(ledger).filter((p) => p.id !== id).map(publicProfile);
  const history = ledger.transactions.filter((tx) => tx.profileId === id).reverse();
  const total = history.length;
  const size = Number(params.get('limit'));
  const limit = Number.isSafeInteger(size) && size > 0 ? Math.min(size, 50) : 6;
  const requested = Number(params.get('page'));
  const page = Number.isSafeInteger(requested) && requested > 0
    ? Math.min(requested, Math.max(1, Math.ceil(total / limit))) : 1;
  const transactions = history.slice((page - 1) * limit, page * limit).map(({ profileId, ...tx }) => tx);
  return { profile: { ...publicProfile(profile), balance: profile.balance }, recipients, transactions, total, page, limit };
}

async function dispatch(route, params, body) {
  if (route === 'GET /health') return { status: 'ok' };
  if (route === 'POST /logout') {
    saveSession(null);
    return { session: null };
  }
  if (route === 'POST /admin/setup' || route === 'POST /admin/login') {
    const stored = adminHash();
    if (body.username !== 'admin') throw new RequestError(401, 'adminCredentials');
    if (route === 'POST /admin/setup') {
      if (stored !== null) throw new RequestError(409, 'configured');
      const hash = await hashPassword(body.password);
      const previous = storage(() => sessionStorage.getItem(sessionKey));
      saveSession(adminSession(hash));
      try {
        storage(() => localStorage.setItem(ADMIN_KEY, hash));
      } catch (error) {
        saveSession(previous);
        throw error;
      }
    } else {
      if (!stored || await hashPassword(body.password, stored) !== stored) {
        throw new RequestError(401, 'adminCredentials');
      }
      saveSession(adminSession(stored));
    }
    return { session: { role: 'admin' } };
  }

  const ledger = readLedger();
  const session = readSession(ledger);
  const now = new Date().toISOString();

  // All edits are made to a private snapshot, including both halves of a
  // transfer. One atomic setItem commits the whole operation or none of it.
  function commit(result) {
    storage(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(ledger)));
    return result;
  }

  switch (route) {
    case 'GET /bootstrap':
      return { session, needsAdminSetup: adminHash() === null, profiles: sortedProfiles(ledger).map(profileStatus) };
    case 'POST /activate':
    case 'POST /login': {
      const profile = findProfile(ledger, body.profileId);
      const activate = route === 'POST /activate';
      if (activate && profile.passwordHash) throw new RequestError(409, 'profileActivated');
      if (!activate && !profile.passwordHash) throw new RequestError(409, 'profilePending');
      const hash = await hashPassword(body.password, profile.passwordHash);
      if (!activate && hash !== profile.passwordHash) throw new RequestError(401, 'wrongPassword');
      const previous = storage(() => sessionStorage.getItem(sessionKey));
      saveSession(`${ledger.ledgerId}:${profile.id}`);
      if (activate) {
        profile.passwordHash = hash;
        try {
          commit();
        } catch (error) {
          // A failed activation must not become a login if another tab activates this profile.
          saveSession(previous);
          throw error;
        }
      }
      return { session: { role: 'user', ...publicProfile(profile) } };
    }
    case 'GET /admin': {
      requireRole(session, 'admin');
      const profiles = sortedProfiles(ledger).map((p) => ({ ...profileStatus(p), balance: p.balance }));
      const codes = ledger.codes.reverse().map(({ usedById, ...entry }) => ({
        ...entry, usedBy: usedById ? publicProfile(findProfile(ledger, usedById)).name : null,
      }));
      return { profiles, codes };
    }
    case 'POST /admin/profiles': {
      requireRole(session, 'admin');
      const { firstName, lastName = '' } = body;
      if (typeof firstName !== 'string' || !firstName.trim()) throw new RequestError(400, 'firstName');
      if (typeof lastName !== 'string') throw new RequestError(400, 'lastName');
      const profile = {
        id: ledger.profiles.length + 1, firstName: firstName.trim(), lastName: lastName.trim(), passwordHash: null, balance: 0,
      };
      ledger.profiles.push(profile);
      return commit({ ...profileStatus(profile), balance: 0 });
    }
    case 'POST /admin/credit': {
      requireRole(session, 'admin');
      const profile = findProfile(ledger, body.profileId);
      return commit(moveBalance(ledger, profile, 'credit', positiveAmount(body.amount), 'Account credit', now));
    }
    case 'POST /admin/codes':
      requireRole(session, 'admin');
      return commit(newCode(ledger, positiveAmount(body.amount), now));
    case 'GET /account':
      requireRole(session, 'user');
      return account(ledger, session.id, params);
    case 'POST /transfer': {
      requireRole(session, 'user');
      const sender = findProfile(ledger, session.id);
      const recipient = findProfile(ledger, body.recipientId);
      if (sender.id === recipient.id) throw new RequestError(400, 'differentProfile');
      const amount = positiveAmount(body.amount);
      moveBalance(ledger, sender, 'transfer', -amount, `To ${publicProfile(recipient).name}`, now);
      moveBalance(ledger, recipient, 'transfer', amount, `From ${session.name}`, now);
      return commit({ amount, balance: sender.balance });
    }
    case 'POST /deposit': {
      requireRole(session, 'user');
      if (typeof body.code !== 'string' || !/^[a-z0-9]{4}$/.test(body.code)) throw new RequestError(400, 'enterKey');
      const key = ledger.codes.find((entry) => entry.code === body.code);
      if (!key) throw new RequestError(404, 'keyMissing');
      if (key.usedAt) throw new RequestError(409, 'keyUsed');
      key.usedAt = now;
      key.usedById = session.id;
      return commit(moveBalance(ledger, findProfile(ledger, session.id), 'deposit', key.amount, 'Key deposit', now));
    }
    default:
      throw new RequestError(404, 'pageUnavailable');
  }
}

export async function localApi(path, body, locale = 'fr') {
  try {
    const [pathname, query] = path.split('?');
    const params = new URLSearchParams(query);
    if (body === undefined) return await dispatch('GET ' + pathname, params);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RequestError(400, 'jsonObjectRequired');
    return await withLocalLock(() => dispatch('POST ' + pathname, params, body));
  } catch (error) {
    const key = error instanceof RequestError ? error.messageKey
      : error.name === 'SecurityError' ? 'blocked' : 'unavailable';
    const message = messages[key]?.[locale === 'en' ? 1 : 0] ?? errorMessage(key, locale);
    throw Object.assign(new Error(message), { status: error.status ?? 500 });
  }
}
