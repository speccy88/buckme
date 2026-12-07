import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CircleDollarSign, Copy, KeyRound, Plus, UserRoundPlus, UsersRound } from 'lucide-react';
import { amountFrom, api, money, profileLabel } from './api.js';
import { useLocale } from './i18n.js';
import { Avatar, Button, Empty, FormError, Modal, MoneyInput, Pager } from './ui.jsx';
import './admin.css';

const pageSize = 5;

function pageItems(items, page) {
  return items.slice((page - 1) * pageSize, page * pageSize);
}

async function copyKey(code) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(code);
      return;
    } catch {
      // Fall back to the selection clipboard, which also works on local HTTP.
    }
  }

  const previousFocus = document.activeElement;
  const field = document.createElement('textarea');
  field.value = code;
  field.readOnly = true;
  field.className = 'admin-clipboard-field';
  const container = previousFocus?.closest('dialog') || document.body;
  container.append(field);
  field.select();
  field.setSelectionRange(0, code.length);

  try {
    if (!document.execCommand('copy')) throw new Error('Clipboard unavailable.');
  } finally {
    field.remove();
    previousFocus?.focus();
  }
}

function CopyKeyButton({ code, expanded = false }) {
  const { t } = useLocale();
  const [copyStatus, setCopyStatus] = useState('');
  const copied = copyStatus === 'copied';
  const copyLabel = t('Copier la clé', 'Copy key');
  const message = copied ? t('Clé copiée.', 'Key copied.')
    : copyStatus === 'unavailable' ? t('Sélectionnez la clé pour la copier.', 'Select the key to copy it.') : '';

  async function handleCopy() {
    try {
      await copyKey(code);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('unavailable');
    }
  }

  const Icon = copied ? Check : Copy;

  return (
    <div className="admin-copy">
      <Button
        type="button"
        variant={expanded ? 'secondary' : 'quiet'}
        className={expanded ? 'admin-copy-expanded' : 'admin-copy-icon'}
        aria-label={expanded ? undefined : `${copyLabel} ${code}`}
        title={expanded ? undefined : copyLabel}
        onClick={handleCopy}
        autoFocus={expanded}
      >
        <Icon size={18} aria-hidden="true" />
        {expanded ? (copied ? t('Copiée', 'Copied') : copyLabel) : null}
      </Button>
      <span role="status" className={copied ? 'admin-sr-only' : 'admin-copy-message'}>{message}</span>
    </div>
  );
}

function ProfileList({ profiles, page, pages, onPage, onCredit }) {
  const { locale, t } = useLocale();
  if (!profiles.length) return (
    <Empty icon={UsersRound} title={t('Aucun profil', 'No profiles yet')}
      description={t('Ajoutez un profil pour ouvrir un compte.', 'Add a profile to open an account.')} />
  );

  return (
    <>
      <ul className="admin-list">
        {pageItems(profiles, page).map((profile) => (
          <li className="admin-row admin-profile-row" key={profile.id}>
            <Avatar name={profile.name} />
            <div className="admin-row-detail">
              <span className="admin-row-title" title={profile.name}>{profileLabel(profile, profiles)}</span>
              <span className="admin-row-subtitle">
                {profile.activated ? t('Actif', 'Active') : t('À activer', 'Awaiting first sign-in')}
              </span>
            </div>
            <span className="admin-row-amount">{money(profile.balance, locale)}</span>
            <Button type="button" variant="secondary" className="admin-row-action" onClick={() => onCredit(profile)}>
              {t('Créditer', 'Add funds')}
            </Button>
          </li>
        ))}
      </ul>
      {pages > 1 ? <div className="admin-pager" aria-label={t('Pages de profils', 'Profile pages')}><Pager page={page} pages={pages} onPage={onPage} /></div> : null}
    </>
  );
}

function CodeList({ codes, page, pages, onPage }) {
  const { locale, t } = useLocale();
  if (!codes.length) return (
    <Empty icon={KeyRound} title={t('Aucune clé de dépôt', 'No deposit keys yet')}
      description={t('Créez une clé de dépôt à partager.', 'Create a key to share a deposit.')} />
  );

  return (
    <>
      <ul className="admin-list">
        {pageItems(codes, page).map((entry) => (
          <li className="admin-row admin-key-row" key={entry.id}>
            <code className="admin-key-value admin-key-token">{entry.code}</code>
            <span className="admin-row-amount">{money(entry.amount, locale)}</span>
            <span
              className={entry.usedAt ? 'admin-key-status' : 'admin-key-status admin-key-status--available'}
              title={entry.usedBy ? t(`Utilisée par ${entry.usedBy}`, `Redeemed by ${entry.usedBy}`) : undefined}
            >
              {entry.usedAt ? t('Utilisée', 'Redeemed') : t('Disponible', 'Available')}
            </span>
            {entry.usedAt ? <span className="admin-copy-spacer" /> : <CopyKeyButton code={entry.code} />}
          </li>
        ))}
      </ul>
      {pages > 1 ? <div className="admin-pager" aria-label={t('Pages de clés de dépôt', 'Deposit key pages')}><Pager page={page} pages={pages} onPage={onPage} /></div> : null}
    </>
  );
}

const dialogStyles = {
  profile: { title: ['Ajouter un profil', 'Add profile'], icon: UserRoundPlus, submit: ['Créer le profil', 'Create profile'] },
  credit: { title: ['Créditer le compte', 'Add funds'], icon: CircleDollarSign, submit: ['Créditer', 'Add funds'] },
  key: { title: ['Nouvelle clé de dépôt', 'New deposit key'], icon: KeyRound, submit: ['Créer la clé', 'Create key'] }
};

function AdminDialog({ action, onClose, onSubmit, busy, error }) {
  const { locale, t } = useLocale();
  if (action.type === 'created') {
    return (
      <Modal title={t('Clé de dépôt créée', 'Deposit key created')} icon={KeyRound} onClose={onClose}>
        <div className="admin-issued-key">
          <output className="admin-key-value">{action.entry.code}</output>
          <span>{money(action.entry.amount, locale)}</span>
        </div>
        <div className="admin-dialog-actions">
          <CopyKeyButton code={action.entry.code} expanded />
          <Button type="button" onClick={onClose}>{t('Terminé', 'Done')}</Button>
        </div>
      </Modal>
    );
  }

  const style = dialogStyles[action.type];

  return (
    <Modal title={t(...style.title)} icon={style.icon} onClose={onClose} busy={busy}>
      <form className="admin-form" onSubmit={onSubmit} noValidate>
        {action.type === 'profile' ? (
          <>
            <label className="field"><span>{t('Prénom', 'First name')}</span><input name="firstName" autoComplete="off" required autoFocus /></label>
            <label className="field"><span>{t('Nom de famille', 'Last name')} <span className="admin-optional">{t('(facultatif)', '(optional)')}</span></span><input name="lastName" autoComplete="off" /></label>
          </>
        ) : (
          <>
            {action.type === 'credit' ? <p className="admin-credit-target"><Avatar name={action.profile.name} />{action.profile.name}</p> : null}
            <MoneyInput autoFocus />
          </>
        )}
        <FormError message={error} />
        <div className="admin-dialog-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>{t('Annuler', 'Cancel')}</Button>
          <Button type="submit" disabled={busy}>{busy ? t('Enregistrement…', 'Saving…') : t(...style.submit)}</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Admin({ onUnauthorized }) {
  const { locale, t } = useLocale();
  const [data, setData] = useState(null);
  const [profilePage, setProfilePage] = useState(1);
  const [codePage, setCodePage] = useState(1);
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState(null);
  const requestNumber = useRef(0);

  const refresh = useCallback(async () => {
    const currentRequest = ++requestNumber.current;
    try {
      const nextData = await api('/admin');
      if (currentRequest !== requestNumber.current) return;
      setData(nextData);
      setPageError('');
    } catch (error) {
      if (currentRequest !== requestNumber.current) return;
      if (error.status === 401) onUnauthorized();
      else setPageError(error.message);
    }
  }, [onUnauthorized]);

  useEffect(() => {
    refresh();
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 15000);
    return () => {
      requestNumber.current += 1;
      window.removeEventListener('focus', refresh);
      window.clearInterval(timer);
    };
  }, [refresh]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function open(nextAction) {
    setFormError('');
    setNotice(null);
    setAction(nextAction);
  }

  function close() {
    if (!busy) setAction(null);
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setFormError('');
    setBusy(true);

    try {
      if (action.type === 'profile') {
        const profile = await api('/admin/profiles', {
          firstName: form.get('firstName'),
          lastName: form.get('lastName')
        });
        setNotice({ type: 'profile', name: profile.name });
        setAction(null);
      } else if (action.type === 'credit') {
        const result = await api('/admin/credit', {
          profileId: action.profile.id,
          amount: amountFrom(form.get('amount'))
        });
        setNotice({ type: 'credit', name: action.profile.name, amount: result.amount });
        setAction(null);
      } else {
        const entry = await api('/admin/codes', { amount: amountFrom(form.get('amount')) });
        setCodePage(1);
        setAction({ type: 'created', entry });
      }
      refresh();
    } catch (error) {
      if (error.status === 401) onUnauthorized();
      else setFormError(error.message);
    } finally {
      setBusy(false);
    }
  }

  const profilePages = Math.max(1, Math.ceil((data?.profiles.length ?? 0) / pageSize));
  const codePages = Math.max(1, Math.ceil((data?.codes.length ?? 0) / pageSize));
  let noticeText = '';
  if (notice?.type === 'profile') {
    noticeText = t(`Profil créé pour ${notice.name}.`, `${notice.name}’s profile was created.`);
  } else if (notice?.type === 'credit') {
    const amount = money(notice.amount, locale);
    noticeText = t(`Crédit de ${amount} pour ${notice.name}.`, `${amount} added to ${notice.name}’s account.`);
  }

  return (
    <div className="admin">
      <h1>Administration</h1>
      <div className="status-region" role="status">{noticeText ? <span className="toast">{noticeText}</span> : null}</div>
      <FormError message={pageError} />
      {!data ? (
        <div className="admin-loading">
          {pageError ? (
            <Button type="button" variant="secondary" onClick={refresh}>{t('Réessayer', 'Try again')}</Button>
          ) : <p role="status">{t('Chargement de l’administration…', 'Loading administration…')}</p>}
        </div>
      ) : (
        <div className="admin-grid">
          <section className="admin-panel" aria-labelledby="admin-profiles">
            <div className="admin-panel-header">
              <h2 id="admin-profiles">{t('Profils', 'Profiles')}</h2>
              <Button type="button" className="admin-panel-action" onClick={() => open({ type: 'profile' })}>
                <Plus size={18} aria-hidden="true" /> {t('Ajouter un profil', 'Add profile')}
              </Button>
            </div>
            <ProfileList
              profiles={data.profiles}
              page={Math.min(profilePage, profilePages)}
              pages={profilePages}
              onPage={setProfilePage}
              onCredit={(profile) => open({ type: 'credit', profile })}
            />
          </section>
          <section className="admin-panel" aria-labelledby="admin-keys">
            <div className="admin-panel-header">
              <h2 id="admin-keys">{t('Clés de dépôt', 'Deposit keys')}</h2>
              <Button type="button" className="admin-panel-action" onClick={() => open({ type: 'key' })}>
                <Plus size={18} aria-hidden="true" /> {t('Nouvelle clé', 'New key')}
              </Button>
            </div>
            <CodeList codes={data.codes} page={Math.min(codePage, codePages)} pages={codePages} onPage={setCodePage} />
          </section>
        </div>
      )}
      {action ? <AdminDialog key={action.type} action={action} onClose={close} onSubmit={submit} busy={busy} error={formError} /> : null}
    </div>
  );
}
