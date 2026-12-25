// Validate both the saved state and imported JSON before it can affect a balance.
const positive = value => Number.isSafeInteger(value) && value > 0;
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value;
const record = (entry, index) => entry?.id === index + 1;

export function validLedger(data) {
  if (data?.version !== 1 || typeof data.ledgerId !== 'string'
      || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(data.ledgerId)) return false;
  const { profiles, transactions, codes } = data;
  if (![profiles, transactions, codes].every(list => Array.isArray(list) && list.every(record))) return false;

  const balances = new Map();
  for (const p of profiles) {
    if (typeof p.firstName !== 'string' || !p.firstName.trim() || typeof p.lastName !== 'string'
        || !(p.balance === 0 || positive(p.balance))
        || !(p.passwordHash === null || (typeof p.passwordHash === 'string'
          && /^[a-f0-9]{32}:[a-f0-9]{64}$/.test(p.passwordHash)))) return false;
    balances.set(p.id, 0);
  }

  // A key redemption corresponds to exactly one deposit, even for identical amounts.
  const keys = new Set();
  const deposits = new Map();
  for (const key of codes) {
    if (!positive(key.amount) || !timestamp(key.createdAt) || typeof key.code !== 'string'
        || !/^[a-z0-9]{4}$/.test(key.code) || keys.has(key.code)) return false;
    keys.add(key.code);
    if (key.usedAt === null && key.usedById === null) continue;
    if (!timestamp(key.usedAt) || !balances.has(key.usedById)) return false;
    const id = [key.usedById, key.amount, key.usedAt].join('/');
    deposits.set(id, (deposits.get(id) ?? 0) + 1);
  }

  let outgoing = null;
  for (const tx of transactions) {
    if (!balances.has(tx.profileId) || !timestamp(tx.createdAt) || typeof tx.description !== 'string'
        || !Number.isSafeInteger(tx.amount) || !tx.amount) return false;
    const balance = balances.get(tx.profileId) + tx.amount;
    if (!Number.isSafeInteger(balance) || balance < 0) return false;
    balances.set(tx.profileId, balance);

    if (outgoing) {
      if (tx.kind !== 'transfer' || tx.amount !== -outgoing.amount
          || tx.profileId === outgoing.profileId || tx.createdAt !== outgoing.createdAt) return false;
      outgoing = null;
    } else if (tx.kind === 'transfer' && tx.amount < 0) {
      outgoing = tx;
    } else if (tx.kind === 'deposit') {
      const id = [tx.profileId, tx.amount, tx.createdAt].join('/');
      const count = deposits.get(id);
      if (!count) return false;
      if (count === 1) deposits.delete(id);
      else deposits.set(id, count - 1);
    } else if (tx.kind !== 'credit' || tx.amount < 0) return false;
  }
  return !outgoing && !deposits.size && profiles.every(p => p.balance === balances.get(p.id));
}
