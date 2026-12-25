import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { validLedger } from '../src/ledger.js';
import { ADMIN_KEY, localApi, STORAGE_KEY } from '../src/local-api.js';

// Node 22 lacks Web Locks. The app uses one exclusive lock for every write.
if (!navigator.locks) {
  let tail = Promise.resolve();
  navigator.locks = {
    request(name, operation) {
      assert.equal(name, STORAGE_KEY);
      const result = tail.then(operation);
      tail = result.catch(() => {});
      return result;
    },
  };
}

class MemoryStorage {
  entries = new Map();
  getItem(key) { return this.entries.get(key) ?? null; }
  setItem(key, value) { this.entries.set(key, String(value)); }
  removeItem(key) { this.entries.delete(key); }
}

function freshStorage(key) {
  Object.defineProperty(globalThis, key, { value: new MemoryStorage(), configurable: true });
}

beforeEach(() => {
  freshStorage('localStorage');
  freshStorage('sessionStorage');
});

const api = (path, body) => localApi(path, body, 'en');
const snapshot = () => localStorage.getItem(STORAGE_KEY);
const credentials = { username: 'admin', password: 'unique-parent-pass' };
const admin = async () => api((await api('/bootstrap')).needsAdminSetup ? '/admin/setup' : '/admin/login', credentials);
const password = 'a test password';
const addProfile = (firstName) => api('/admin/profiles', { firstName });
const activate = (profileId) => api('/activate', { profileId, password });
const credit = (profileId, amount) => api('/admin/credit', { profileId, amount });

test('roles, profile activation, password checks and tab sessions', async () => {
  assert.deepEqual(await api('/bootstrap'), { profiles: [], session: null, needsAdminSetup: true });
  await assert.rejects(api('/admin'), { status: 401 });
  await assert.rejects(api('/admin/login', { username: 'admin', password: 'wrong' }), { status: 401 });
  await admin();
  await assert.rejects(api('/account'), { status: 403 });
  await assert.rejects(addProfile('  '), { status: 400 });
  const { id, name } = await api('/admin/profiles', { firstName: ' Léa ', lastName: ' Roy ' });
  assert.equal(name, 'Léa Roy');
  await api('/logout', {});
  const credentials = { profileId: id, password };
  await assert.rejects(api('/login', credentials), { status: 409 });
  await assert.rejects(api('/activate', { ...credentials, password: '' }), { status: 400 });
  const { session } = await activate(id);
  assert.equal(session.role, 'user');
  assert.equal(session.id, id);
  await assert.rejects(activate(id), { status: 409 });
  await assert.rejects(credit(id, 100), { status: 403 });
  assert.ok(!snapshot().includes(password));
  assert.match(JSON.parse(snapshot()).profiles[0].passwordHash, /^[0-9a-f]{32}:[0-9a-f]{64}$/);
  const { localApi: reloaded } = await import('../src/local-api.js?reload');
  assert.deepEqual((await reloaded('/bootstrap', undefined, 'en')).session, session);
  freshStorage('sessionStorage');
  const guest = await api('/bootstrap');
  assert.equal(guest.session, null);
  assert.deepEqual(guest.profiles, [{ id, firstName: 'Léa', lastName: 'Roy', name, activated: true }]);
  await assert.rejects(api('/login', { ...credentials, password: 'incorrect' }), { status: 401 });
  assert.deepEqual((await api('/login', credentials)).session, session);
});

test('a key credits one deposit even with competing requests and after a reload', async () => {
  await admin();
  const { id } = await addProfile('Sam');
  const { code } = await api('/admin/codes', { amount: 125 });
  assert.match(code, /^(?=.*[a-z])(?=.*\d)[a-z0-9]{4}$/);
  await activate(id);
  const deposit = () => api('/deposit', { code });
  const results = await Promise.allSettled([deposit(), deposit()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const { localApi: reloaded } = await import('../src/local-api.js?deposit');
  await assert.rejects(reloaded('/deposit', { code }, 'fr'), { status: 409, message: /déjà été utilisée/ });
  const account = await api('/account');
  assert.equal(account.profile.balance, 125);
  assert.equal(account.total, 1);
  await admin();
  const [key] = (await api('/admin')).codes;
  assert.equal(key.usedBy, 'Sam');
  assert.ok(key.usedAt);
});

test('transfers debit and credit once, with newest activity first and bounded pages', async () => {
  await admin();
  const sender = await addProfile('Sam');
  const recipient = await addProfile('Kim');
  await credit(sender.id, 200);
  await credit(sender.id, 5);
  await activate(sender.id);
  const result = await api('/transfer', { recipientId: recipient.id, amount: 101 });
  assert.deepEqual(result, { amount: 101, balance: 104 });
  const first = await api('/account?page=1&limit=2');
  assert.equal(first.total, 3);
  assert.deepEqual(first.recipients.map(p => p.id), [recipient.id]);
  assert.deepEqual(first.transactions.map(t => t.amount), [-101, 5]);
  assert.equal(first.transactions[0].description, 'To Kim');
  const last = await api('/account?page=99&limit=2');
  assert.equal(last.page, 2);
  assert.deepEqual(last.transactions.map(t => t.amount), [200]);
  await activate(recipient.id);
  const received = await api('/account');
  assert.equal(received.profile.balance, 101);
  assert.equal(received.transactions[0].description, 'From Sam');
});

test('invalid amounts, overdrafts and recipient overflow leave both accounts intact', async () => {
  await admin();
  const { id } = await addProfile('Sam');
  const { id: recipientId } = await addProfile('Kim');
  await credit(id, 50);
  await credit(recipientId, Number.MAX_SAFE_INTEGER);
  await activate(id);
  const before = snapshot();
  for (const amount of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(api('/transfer', { recipientId, amount }), { status: 400 });
  }
  await assert.rejects(api('/transfer', { recipientId: id, amount: 1 }), { status: 400 });
  await assert.rejects(api('/transfer', { recipientId, amount: 51 }), { status: 409 });
  await assert.rejects(api('/transfer', { recipientId, amount: 1 }), { status: 400 });
  assert.equal(snapshot(), before);
});

test('storage failures never report success or overwrite an unreadable ledger', async () => {
  await admin();
  const { id } = await addProfile('Sam');
  const before = snapshot();
  localStorage.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  await assert.rejects(credit(id, 50), { status: 507 });
  await assert.rejects(activate(id), { status: 507 });
  assert.equal(snapshot(), before);
  assert.equal((await api('/admin')).profiles[0].balance, 0);
  delete localStorage.setItem;
  localStorage.setItem(STORAGE_KEY, '{broken');
  await assert.rejects(api('/bootstrap'));
  await assert.rejects(addProfile('Kim'));
  assert.equal(snapshot(), '{broken');
  localStorage.getItem = () => { throw new DOMException('Blocked', 'SecurityError'); };
  await assert.rejects(api('/bootstrap'), { status: 503 });
});

test('a JSON backup must reconcile balances, transfer pairs and redeemed keys', async () => {
  await admin();
  const sender = await addProfile('Sam');
  const recipient = await addProfile('Kim');
  const { code } = await api('/admin/codes', { amount: 300 });
  await activate(sender.id);
  await api('/deposit', { code });
  await api('/transfer', { recipientId: recipient.id, amount: 100 });
  const saved = snapshot();
  assert.equal(validLedger(JSON.parse(saved)), true);

  const wrongBalance = JSON.parse(saved);
  wrongBalance.profiles[0].balance++;
  assert.equal(validLedger(wrongBalance), false);

  // Preserve the individual balance totals so only the missing pair exposes the error.
  const unmatched = JSON.parse(saved);
  unmatched.transactions.pop();
  unmatched.profiles[1].balance = 0;
  assert.equal(validLedger(unmatched), false);

  const unredeemed = JSON.parse(saved);
  unredeemed.codes[0].usedById = null;
  unredeemed.codes[0].usedAt = null;
  assert.equal(validLedger(unredeemed), false);
});

test('first admin setup is exclusive and preserves existing records', async () => {
  await admin();
  const { id } = await addProfile('Ana');
  await credit(id, 450);
  const records = snapshot();
  localStorage.removeItem(ADMIN_KEY);
  sessionStorage.setItem('buckme:session:v1', 'admin');
  assert.equal((await api('/bootstrap')).session, null);
  await assert.rejects(api('/admin'), { status: 401 });
  await assert.rejects(api('/admin/setup', { ...credentials, password: '  ' }), { status: 400 });
  const attempts = await Promise.allSettled([api('/admin/setup', credentials),
    api('/admin/setup', { ...credentials, password: 'other' })]);
  assert.equal(attempts[0].status, 'fulfilled');
  assert.equal(attempts[1].reason.status, 409);
  assert.equal((await api('/bootstrap')).needsAdminSetup, false);
  assert.equal((await api('/bootstrap')).session.role, 'admin');
  assert.ok(!localStorage.getItem(ADMIN_KEY).includes(credentials.password));
  await api('/logout', {});
  await assert.rejects(api('/admin/login', { username: 'admin', password: 'admin' }), { status: 401 });
  await assert.rejects(api('/admin'), { status: 401 });
  await api('/admin/login', credentials);
  assert.equal((await api('/admin')).profiles[0].balance, 450);
  assert.equal(snapshot(), records);
});

test('a failed admin setup leaves no active admin session', async () => {
  localStorage.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  await assert.rejects(api('/admin/setup', credentials), { status: 507 });
  assert.equal((await api('/bootstrap')).needsAdminSetup, true);
  await assert.rejects(api('/admin'), { status: 401 });
});
