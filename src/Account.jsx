import { useEffect, useId, useState } from 'react';
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Download, List, Sparkles, Wallet } from 'lucide-react';
import { amountFrom, api, dateLabel, money, profileLabel } from './api.js';
import { useLocale } from './i18n.js';
import { Button, Empty, FormError, Modal, MoneyInput, Pager, Panel } from './ui.jsx';

const pageSize = 4;

function Balance({ profile }) {
  const { t } = useLocale();
  const balance = money(profile.balance);
  return (
    <div className="balance-card">
      <p>{t('Solde disponible', 'Available balance')}</p>
      <strong className={balance.length > 9 ? 'balance-compact' : undefined}>{balance}</strong>
      <span>{profile.name}</span>
    </div>
  );
}

function activityIcon(transaction) {
  if (transaction.kind === 'deposit') return Download;
  if (transaction.kind === 'credit') return Sparkles;
  return transaction.amount < 0 ? ArrowUpRight : ArrowDownLeft;
}

function activityLabel(transaction, t) {
  if (transaction.kind === 'deposit') return t('Dépôt reçu', 'Deposit received');
  if (transaction.kind === 'credit') return t('Crédit au compte', 'Account credit');
  return transaction.description.replace(/^To /, t('Envoyé à ', 'Sent to '))
    .replace(/^From (.+)/, (_, sender) => {
      const startsWithVowel = /^[aeiouyæœ]/i.test(sender.normalize('NFD'));
      return t(startsWithVowel ? `Reçu d’${sender}` : `Reçu de ${sender}`, `Received from ${sender}`);
    });
}

function Activity({ account, page, setPage }) {
  const { t } = useLocale();
  return (
    <Panel className="activity-panel" aria-labelledby="activity-title" aria-busy={account.page !== page}>
      <h2 id="activity-title">{t('Activité', 'Activity')}</h2>
      {account.transactions.length ? (
        <ul className="activity-list">
          {account.transactions.map((transaction) => {
            const Icon = activityIcon(transaction);
            const label = activityLabel(transaction, t);
            return (
              <li key={transaction.id}>
                <span className="transaction-icon"><Icon size={23} aria-hidden="true" /></span>
                <div className="transaction-label">
                  <strong title={label}>{label}</strong>
                  <time dateTime={transaction.createdAt}>{dateLabel(transaction.createdAt)}</time>
                </div>
                <strong className={transaction.amount > 0 ? 'positive' : undefined}>
                  {transaction.amount > 0 && '+'}{money(transaction.amount)}
                </strong>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty icon={List} title={t('Aucune activité', 'No activity yet')}
          description={t('Les dépôts et virements s’afficheront ici.', 'Deposits and transfers will appear here.')} />
      )}
      <Pager page={page} pages={Math.ceil(account.total / pageSize)} onPage={setPage} />
    </Panel>
  );
}

function TransactionDialog({ mode, account, onClose, onComplete, onUnauthorized }) {
  const { t } = useLocale();
  const fieldId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const deposit = mode === 'deposit';
  const [code, setCode] = useState('');

  async function submit(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const recipientId = Number(values.get('recipient'));
    if (!deposit && !recipientId) {
      setError(t('Choisissez un destinataire.', 'Choose a recipient.'));
      return;
    }
    setError('');
    setBusy(true);
    try {
      const result = deposit
        ? await api('/deposit', { code })
        : await api('/transfer', {
          recipientId,
          amount: amountFrom(values.get('amount')),
        });
      onComplete(result.amount);
    } catch (failure) {
      if (failure.status === 401) onUnauthorized();
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={deposit ? t('Déposer de l’argent', 'Deposit money') : t('Envoyer de l’argent', 'Send money')}
      icon={deposit ? ArrowDownLeft : ArrowUpRight} onClose={onClose} busy={busy}>
      {!deposit && account.recipients.length === 0 ? (
        <p className="modal-copy">{t('Il n’y a encore aucun autre profil à qui envoyer de l’argent.', 'There are no other profiles to send money to yet.')}</p>
      ) : (
        <form onSubmit={submit} className="stack-form" noValidate>
          {deposit ? (
            <div className="field">
              <label htmlFor={fieldId}>{t('Clé de dépôt', 'Deposit key')}</label>
              <input
                id={fieldId}
                className="key-input"
                name="code"
                placeholder="a7k2"
                aria-describedby={`${fieldId}-help`}
                required
                minLength={4}
                maxLength={4}
                pattern="[0-9a-z]{4}"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={code}
                onChange={(event) => setCode(event.target.value.toLowerCase())}
              />
              <small id={`${fieldId}-help`}>{t('Saisissez la clé de quatre caractères fournie par votre administrateur.', 'Enter the four-character key from your administrator.')}</small>
            </div>
          ) : (
            <>
              <div className="field">
                <label htmlFor={fieldId}>{t('Destinataire', 'Send to')}</label>
                <select id={fieldId} name="recipient" required defaultValue="">
                  <option value="" disabled>{t('Choisir un profil', 'Choose a profile')}</option>
                  {account.recipients.map((recipient) => (
                    <option key={recipient.id} value={recipient.id}>
                      {profileLabel(recipient, account.recipients)}
                    </option>
                  ))}
                </select>
              </div>
              <MoneyInput />
              <small className="field-hint">{t('Solde disponible', 'Available balance')} {money(account.profile.balance)}</small>
            </>
          )}
          <FormError message={error} />
          <div className="form-actions">
            <Button variant="quiet" onClick={onClose} disabled={busy}>{t('Annuler', 'Cancel')}</Button>
            <Button type="submit" disabled={busy}>
              {busy ? t('Un instant…', 'Please wait…') : deposit ? t('Déposer', 'Deposit') : t('Envoyer', 'Send money')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export default function Account({ onUnauthorized }) {
  const { t } = useLocale();
  const [account, setAccount] = useState(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [mode, setMode] = useState(null);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let request = 0;
    async function load() {
      const id = ++request;
      try {
        const result = await api(`/account?page=${page}&limit=${pageSize}`);
        if (active && id === request) {
          setAccount(result);
          setError('');
        }
      } catch (failure) {
        if (active && id === request) {
          if (failure.status === 401) onUnauthorized();
          setError(failure.message);
        }
      }
    }

    load();
    window.addEventListener('focus', load);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 15000);
    return () => {
      active = false;
      window.removeEventListener('focus', load);
      window.clearInterval(timer);
    };
  }, [page, revision, onUnauthorized]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function complete(amount) {
    setNotice({ amount, mode });
    setMode(null);
    setPage(1);
    setRevision((value) => value + 1);
  }

  let noticeText = '';
  if (notice) {
    const amount = money(notice.amount);
    noticeText = notice.mode === 'deposit'
      ? t(`${amount} déposés.`, `${amount} deposited.`)
      : t(`${amount} envoyés.`, `${amount} sent.`);
  }

  return (
    <>
      <div className="page-heading">
        <p className="account-type"><span><Wallet size={25} aria-hidden="true" /></span>{t('Compte courant', 'Checking account')}</p>
        <h1>{t('Votre compte', 'Your account')}</h1>
      </div>
      <FormError message={error} />
      {account ? (
        <div className="account-grid">
          <div className="balance-section">
            <Balance profile={account.profile} />
            <div className="account-actions">
              <Button onClick={() => { setNotice(null); setMode('send'); }}>{t('Envoyer', 'Send money')} <ArrowRight aria-hidden="true" /></Button>
              <Button variant="secondary" onClick={() => { setNotice(null); setMode('deposit'); }}>{t('Déposer', 'Deposit')} <ArrowDownLeft aria-hidden="true" /></Button>
            </div>
          </div>
          <Activity account={account} page={page} setPage={setPage} />
        </div>
      ) : error ? <Button variant="secondary" onClick={() => setRevision((value) => value + 1)}>{t('Réessayer', 'Try again')}</Button> : (
        <p className="loading-state" role="status">{t('Chargement de votre compte…', 'Loading your account…')}</p>
      )}
      {account && mode && (
        <TransactionDialog mode={mode} account={account} onClose={() => setMode(null)} onComplete={complete} onUnauthorized={onUnauthorized} />
      )}
      <div className="status-region" role="status">{noticeText && <span className="toast">{noticeText}</span>}</div>
    </>
  );
}
