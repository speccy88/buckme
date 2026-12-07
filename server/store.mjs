import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { RequestError } from './errors.mjs';

const derivePassword = promisify(scrypt);
const codeAlphabet = '0123456789abcdefghijklmnopqrstuvwxyz';

function profileName(profile) {
  return [profile.firstName, profile.lastName].filter(Boolean).join(' ');
}

function publicProfile({ id, firstName, lastName }) {
  return { id, firstName, lastName, name: profileName({ firstName, lastName }) };
}

function profileStatus(profile) {
  return { ...publicProfile(profile), activated: Boolean(profile.passwordHash) };
}

function userSession(profile) {
  return { role: 'user', ...publicProfile(profile) };
}

function hashSession(token) {
  return createHash('sha256').update(token).digest('hex');
}

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = await derivePassword(password, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}

async function matchesPassword(password, storedHash) {
  const salt = storedHash.split(':', 1)[0];
  const candidate = await hashPassword(password, salt);
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(storedHash));
}

export function openStore(dataDirectory) {
  mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dataDirectory, 'buckme.sqlite'));
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS profiles (
      id INTEGER PRIMARY KEY,
      firstName TEXT NOT NULL,
      lastName TEXT NOT NULL DEFAULT '',
      passwordHash TEXT,
      balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS sessions (
      tokenHash TEXT PRIMARY KEY,
      role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
      profileId INTEGER REFERENCES profiles(id),
      CHECK ((role = 'user') = (profileId IS NOT NULL))
    ) STRICT;

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY,
      profileId INTEGER NOT NULL REFERENCES profiles(id),
      kind TEXT NOT NULL CHECK (kind IN ('transfer', 'deposit', 'credit')),
      amount INTEGER NOT NULL CHECK (amount != 0),
      description TEXT NOT NULL,
      createdAt TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS transactions_by_profile ON transactions(profileId, id DESC);

    CREATE TABLE IF NOT EXISTS codes (
      id INTEGER PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      amount INTEGER NOT NULL CHECK (amount > 0),
      createdAt TEXT NOT NULL,
      usedAt TEXT,
      usedById INTEGER REFERENCES profiles(id),
      CHECK ((usedAt IS NULL) = (usedById IS NULL))
    ) STRICT;
  `);

  const profiles = db.prepare('SELECT * FROM profiles ORDER BY firstName COLLATE NOCASE, lastName COLLATE NOCASE, id');
  const findProfile = db.prepare('SELECT * FROM profiles WHERE id = ?');
  const findSession = db.prepare(`
    SELECT sessions.role, profiles.id, profiles.firstName, profiles.lastName
    FROM sessions LEFT JOIN profiles ON profiles.id = sessions.profileId
    WHERE tokenHash = ?
  `);
  const insertSession = db.prepare('INSERT INTO sessions (tokenHash, role, profileId) VALUES (?, ?, ?)');
  const deleteSession = db.prepare('DELETE FROM sessions WHERE tokenHash = ?');
  const activateProfile = db.prepare('UPDATE profiles SET passwordHash = ? WHERE id = ? AND passwordHash IS NULL');
  const addProfile = db.prepare('INSERT INTO profiles (firstName, lastName) VALUES (?, ?)');
  const setBalance = db.prepare('UPDATE profiles SET balance = ? WHERE id = ?');
  const addTransaction = db.prepare(`
    INSERT INTO transactions (profileId, kind, amount, description, createdAt) VALUES (?, ?, ?, ?, ?)
  `);
  const listTransactions = db.prepare(`
    SELECT id, kind, amount, description, createdAt FROM transactions
    WHERE profileId = ? ORDER BY id DESC LIMIT ? OFFSET ?
  `);
  const countTransactions = db.prepare('SELECT COUNT(*) AS count FROM transactions WHERE profileId = ?');
  const findCode = db.prepare('SELECT * FROM codes WHERE code = ?');
  const addCode = db.prepare('INSERT INTO codes (code, amount, createdAt) VALUES (?, ?, ?)');
  const useCode = db.prepare('UPDATE codes SET usedAt = ?, usedById = ? WHERE id = ?');
  const listCodes = db.prepare(`
    SELECT codes.id, code, amount, createdAt, usedAt,
      CASE WHEN usedById IS NULL THEN NULL ELSE TRIM(firstName || ' ' || lastName) END AS usedBy
    FROM codes LEFT JOIN profiles ON profiles.id = codes.usedById ORDER BY codes.id DESC
  `);

  function transaction(operation, write = true) {
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function requireProfile(id) {
    const profile = findProfile.get(id);
    if (!profile) throw new RequestError(404, 'profileMissing');
    return profile;
  }

  function startSession(session, oldToken) {
    const token = randomBytes(32).toString('base64url');
    insertSession.run(hashSession(token), session.role, session.id ?? null);
    if (oldToken) deleteSession.run(hashSession(oldToken));
    return { token, session };
  }

  function moveBalance(profile, kind, amount, description, createdAt) {
    const balance = profile.balance + amount;
    if (balance < 0) throw new RequestError(409, 'insufficientFunds');
    if (!Number.isSafeInteger(balance)) throw new RequestError(400, 'balanceLimit');

    setBalance.run(balance, profile.id);
    addTransaction.run(profile.id, kind, amount, description, createdAt);
    return balance;
  }

  return {
    bootstrap(token) {
      let session = null;
      if (token) {
        const row = findSession.get(hashSession(token));
        if (row) session = row.role === 'admin' ? { role: 'admin' } : userSession(row);
      }
      return { session, profiles: profiles.all().map(profileStatus) };
    },

    session(token) {
      if (!token) return null;
      return findSession.get(hashSession(token)) ?? null;
    },

    adminLogin(oldToken) {
      return transaction(() => startSession({ role: 'admin' }, oldToken));
    },

    async activate(id, password, oldToken) {
      const profile = requireProfile(id);
      if (profile.passwordHash) throw new RequestError(409, 'profileActivated');
      const passwordHash = await hashPassword(password);
      return transaction(() => {
        if (activateProfile.run(passwordHash, id).changes === 0) {
          throw new RequestError(409, 'profileActivated');
        }
        return startSession(userSession(profile), oldToken);
      });
    },

    async login(id, password, oldToken) {
      const profile = requireProfile(id);
      if (!profile.passwordHash) throw new RequestError(409, 'profilePending');
      if (!await matchesPassword(password, profile.passwordHash)) {
        throw new RequestError(401, 'wrongPassword');
      }
      return transaction(() => startSession(userSession(profile), oldToken));
    },

    logout(token) {
      if (token) deleteSession.run(hashSession(token));
    },

    account(id, page, limit) {
      return transaction(() => {
        const profile = requireProfile(id);
        const recipients = profiles.all().filter((recipient) => recipient.id !== id).map(publicProfile);
        const total = countTransactions.get(id).count;
        const currentPage = Math.min(page, Math.max(1, Math.ceil(total / limit)));
        const transactions = listTransactions.all(id, limit, (currentPage - 1) * limit);
        return { profile: { ...publicProfile(profile), balance: profile.balance }, recipients, transactions, total, page: currentPage, limit };
      }, false);
    },

    admin() {
      return transaction(() => ({
        profiles: profiles.all().map((profile) => ({ ...profileStatus(profile), balance: profile.balance })),
        codes: listCodes.all(),
      }), false);
    },

    createProfile(firstName, lastName) {
      const id = addProfile.run(firstName, lastName).lastInsertRowid;
      return { ...publicProfile({ id, firstName, lastName }), activated: false, balance: 0 };
    },

    credit(id, amount) {
      return transaction(() => {
        const profile = requireProfile(id);
        const balance = moveBalance(profile, 'credit', amount, 'Account credit', new Date().toISOString());
        return { amount, balance };
      });
    },

    createCode(amount) {
      return transaction(() => {
        for (let attempt = 0; attempt < 128; attempt += 1) {
          const code = Array.from({ length: 4 }, () => codeAlphabet[randomInt(codeAlphabet.length)]).join('');
          if (!/\d/.test(code) || !/[a-z]/.test(code) || findCode.get(code)) continue;
          const createdAt = new Date().toISOString();
          const id = addCode.run(code, amount, createdAt).lastInsertRowid;
          return { id, code, amount, createdAt, usedAt: null, usedBy: null };
        }
        throw new RequestError(503, 'keyUnavailable');
      });
    },

    transfer(id, recipientId, amount) {
      if (id === recipientId) throw new RequestError(400, 'differentProfile');
      return transaction(() => {
        const sender = requireProfile(id);
        const recipient = requireProfile(recipientId);
        const createdAt = new Date().toISOString();
        const balance = moveBalance(sender, 'transfer', -amount, `To ${profileName(recipient)}`, createdAt);
        moveBalance(recipient, 'transfer', amount, `From ${profileName(sender)}`, createdAt);
        return { amount, balance };
      });
    },

    deposit(id, code) {
      return transaction(() => {
        const key = findCode.get(code);
        if (!key) throw new RequestError(404, 'keyMissing');
        if (key.usedAt) throw new RequestError(409, 'keyUsed');
        const profile = requireProfile(id);
        const createdAt = new Date().toISOString();
        const balance = moveBalance(profile, 'deposit', key.amount, 'Key deposit', createdAt);
        useCode.run(createdAt, id, key.id);
        return { amount: key.amount, balance };
      });
    },

    close() {
      db.close();
    },
  };
}
