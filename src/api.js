import { getLocale } from './i18n.js';

const dollars = {
  fr: new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' }),
  en: new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }),
};
const dateOptions = { month: 'short', day: 'numeric', year: 'numeric' };
const shortDate = {
  fr: new Intl.DateTimeFormat('fr-CA', dateOptions),
  en: new Intl.DateTimeFormat('en-CA', dateOptions),
};

export async function api(path, body) {
  const french = getLocale() === 'fr';
  const headers = { 'Accept-Language': getLocale() };
  let response;
  try {
    response = await fetch('/api' + path, body === undefined ? { headers } : {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(french ? 'Connexion à BuckMe impossible. Réessayez.' : 'Could not connect to BuckMe. Please try again.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || (french ? 'Une erreur est survenue. Réessayez.' : 'Something went wrong. Please try again.'));
    error.status = response.status;
    throw error;
  }
  return result;
}

export function money(cents, locale = getLocale()) {
  return dollars[locale].format(cents / 100);
}

export function amountFrom(input) {
  const french = getLocale() === 'fr';
  const amount = String(input).trim().replace(',', '.');
  if (!/^\d{0,14}(?:\.\d{1,2})?$/.test(amount) || !amount) {
    throw new Error(french ? 'Saisissez un montant avec au maximum deux décimales.' : 'Enter a dollar amount with up to two decimal places.');
  }
  const [whole, fraction = ''] = amount.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) throw new Error(french ? 'Saisissez un montant plus petit.' : 'Enter a smaller amount.');
  if (cents < 1) throw new Error(french ? 'Saisissez un montant supérieur à zéro.' : 'Enter an amount greater than zero.');
  return cents;
}

export function dateLabel(value, locale = getLocale()) {
  return shortDate[locale].format(new Date(value));
}

export function profileLabel(profile, profiles) {
  const duplicate = profiles.some((other) => other.id !== profile.id && other.name === profile.name);
  return duplicate ? `${profile.name} (#${profile.id})` : profile.name;
}
