import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowRight, ChevronRight, Eye, EyeOff, KeyRound, LogOut, ShieldCheck, UsersRound,
} from 'lucide-react';
import '@fontsource-variable/manrope/wght.css';
import './styles.css';
import Account from './Account.jsx';
import Admin from './Admin.jsx';
import { api, localMode, profileLabel } from './api.js';
import { LocalData } from './LocalData.jsx';
import { ADMIN_KEY, STORAGE_KEY } from './local-api.js';
import { getLocale, LocaleContext, saveLocale, useLocale } from './i18n.js';
import { Avatar, Brand, Button, Empty, FormError, Modal, Panel } from './ui.jsx';

function PasswordInput({ name = 'password', label, autoComplete = 'current-password' }) {
  const { t } = useLocale();
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="field">
      <label htmlFor={name}>{label ?? t('Mot de passe', 'Password')}</label>
      <div className="password-input">
        <input id={name} name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete}
          autoCapitalize="none" spellCheck={false} />
        <button type="button" className="icon-btn" aria-label={visible ? t('Masquer le mot de passe', 'Hide password') : t('Afficher le mot de passe', 'Show password')}
          aria-pressed={visible} onClick={() => setVisible(!visible)}>
          <Icon size={19} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function SignInDialog({ target, onClose, onSignIn, needsAdminSetup }) {
  const { t } = useLocale();
  const administrator = target === 'admin';
  const setup = administrator ? localMode && needsAdminSetup : !target.activated;
  const signIn = t('Se connecter', 'Sign in');
  const setupPassword = t('Choisir un mot de passe', 'Set your password');
  const title = administrator
    ? setup ? t('Créer le mot de passe admin', 'Set admin password') : t('Connexion admin', 'Admin sign in')
    : setup ? setupPassword : signIn;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const username = values.get('username');
    const password = values.get('password');
    if (administrator && !username.trim()) {
      setError(t('Saisissez votre nom d’utilisateur.', 'Enter your username.'));
      return;
    }
    if (setup && password !== values.get('confirm-password')) {
      setError(t('Les mots de passe ne correspondent pas.', 'The passwords don’t match.'));
      return;
    }

    setBusy(true);
    setError('');
    try {
      const { session } = administrator
        ? await api(setup ? '/admin/setup' : '/admin/login', { username, password })
        : await api(setup ? '/activate' : '/login', { profileId: target.id, password });
      onSignIn(session);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={title} icon={administrator ? ShieldCheck : KeyRound} onClose={onClose} busy={busy}>
      {!administrator && (
        <p className="selected-profile"><Avatar name={target.name} /><strong>{target.name}</strong></p>
      )}
      <form className="stack-form" onSubmit={submit} noValidate>
        {localMode && setup && <p className="modal-copy">{t('Choisissez un mot de passe réservé à BuckMe.', 'Choose a password you only use for BuckMe.')}</p>}
        {administrator ? (
          <label className="field">
            <span>{t('Nom d’utilisateur', 'Username')}</span>
            <input name="username" defaultValue={localMode ? 'admin' : undefined} readOnly={localMode} required autoComplete="username" autoCapitalize="none" spellCheck={false} />
          </label>
        ) : <input type="hidden" name="username" value={target.name} autoComplete="username" />}
        <PasswordInput autoComplete={setup ? 'new-password' : 'current-password'} />
        {setup && <PasswordInput name="confirm-password" label={t('Confirmer le mot de passe', 'Confirm password')} autoComplete="new-password" />}
        <FormError message={error} />
        <div className="form-actions">
          <Button variant="quiet" onClick={onClose} disabled={busy}>{t('Annuler', 'Cancel')}</Button>
          <Button type="submit" disabled={busy}>
            {busy ? t('Un instant…', 'Please wait…') : setup ? t('Créer le mot de passe', 'Set password and sign in') : signIn}
            {!busy && <ArrowRight size={18} aria-hidden="true" />}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Welcome({ profiles, onChoose }) {
  const { t } = useLocale();
  const firstRun = localMode && !profiles.length;
  return (
    <div className="welcome-grid">
      <div className="welcome-art" aria-hidden="true"><img src={import.meta.env.BASE_URL + 'buckme-lockup.svg'} className="welcome-logo" alt="" /></div>
      <Panel className="welcome-panel" aria-labelledby="welcome-title">
        <h1 id="welcome-title">{t('Bienvenue sur BuckMe', 'Welcome to BuckMe')}</h1>
        {firstRun ? (
          <div className="local-start">
            <p>{t('Créez un profil par enfant pour suivre son argent de poche, les dépôts et les virements.',
              'Create a profile for each child to track allowance balances, deposits and transfers.')}</p>
            <Button onClick={() => onChoose('admin')}>
              {t('Configurer les profils', 'Set up profiles')} <ArrowRight size={20} aria-hidden="true" />
            </Button>
          </div>
        ) : <h2>{t('Choisissez votre profil', 'Choose your profile')}</h2>}
        {profiles.length ? (
          <ul className="profile-picker">
            {profiles.map((profile) => (
              <li key={profile.id}>
                <button type="button" onClick={() => onChoose(profile)}>
                  <Avatar name={profile.name} />
                  <span>
                    <strong>{profileLabel(profile, profiles)}</strong>
                    {!profile.activated && <small>{t('Choisir un mot de passe', 'Set your password')}</small>}
                  </span>
                  <ChevronRight size={21} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : !firstRun && <Empty icon={UsersRound} title={t('Aucun profil', 'No profiles yet')}
          description={t('Demandez à votre administrateur de créer votre profil.', 'Ask your administrator to create your profile.')} />}
      </Panel>
    </div>
  );
}

function Header({ session, onSignOut, onAdminSignIn, busy }) {
  const { locale, setLocale, t } = useLocale();
  const name = session?.role === 'admin' ? t('Administration', 'Administrator') : session?.name;
  const logout = t('Se déconnecter', 'Sign out');
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Brand />
        <div className="header-controls">
          <button className="language-btn" type="button" aria-label={t('Afficher en anglais', 'Switch to French')}
            onClick={() => setLocale(locale === 'fr' ? 'en' : 'fr')}>
            {locale === 'fr' ? 'EN' : 'FR'}
          </button>
          {session ? (
            <>
              <div className="signed-in-as"><Avatar name={name} /><span>{name}</span></div>
              <button className="logout-btn" type="button" aria-label={logout} onClick={onSignOut} disabled={busy}>
                <LogOut size={23} aria-hidden="true" /><span>{logout}</span>
              </button>
            </>
          ) : (
            <button className="admin-login-btn" type="button" onClick={onAdminSignIn}>
              <ShieldCheck size={20} aria-hidden="true" /><span>{t('Connexion admin', 'Admin sign in')}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

function App() {
  const { t } = useLocale();
  const [data, setData] = useState(null);
  const [target, setTarget] = useState(null);
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [generation, setGeneration] = useState(0);
  const session = data?.session;

  const refreshSession = useCallback(async () => {
    try {
      const result = await api('/bootstrap');
      setData(result);
      setError('');
    } catch (failure) {
      setError(failure.message);
    }
  }, []);

  useEffect(() => {
    refreshSession();
    if (!localMode) return;
    function changed(event) {
      if (event.key === ADMIN_KEY) {
        setTarget(null);
        refreshSession();
        return;
      }
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      // Don't leave a form targeting the old family open after a restore.
      const ledgerId = raw => {
        try { return JSON.parse(raw)?.ledgerId; } catch { return null; }
      };
      if (!event.newValue || (event.oldValue && ledgerId(event.oldValue) !== ledgerId(event.newValue))) {
        setTarget(null);
        setGeneration(value => value + 1);
      }
      refreshSession();
    }
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [refreshSession]);

  function signIn(nextSession) {
    setData((current) => ({ ...current, session: nextSession }));
    setTarget(null);
    setError('');
  }

  async function signOut() {
    setSigningOut(true);
    setError('');
    try {
      await api('/logout', {});
      setData(null);
      await refreshSession();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <>
      <Header session={session} onSignOut={signOut} onAdminSignIn={() => setTarget('admin')} busy={signingOut} />
      <main className={`shell shell--${session?.role ?? 'guest'}`}>
        <FormError message={error} />
        {!data && (error ? <Button variant="secondary" onClick={refreshSession}>{t('Réessayer', 'Try again')}</Button> : (
          <p className="loading-state" role="status">{t('Chargement de BuckMe…', 'Loading BuckMe…')}</p>
        ))}
        {data && !session && <Welcome profiles={data.profiles} onChoose={setTarget} />}
        {session?.role === 'user' && <Account key={session.id} onUnauthorized={refreshSession} />}
        {session?.role === 'admin' && <Admin key={generation} onUnauthorized={refreshSession} />}
        {localMode && data && <LocalData admin={session?.role === 'admin'} onRestore={() => {
          setGeneration(value => value + 1);
          refreshSession();
        }} />}
      </main>
      {target && <SignInDialog target={target} needsAdminSetup={data?.needsAdminSetup}
        onClose={() => { setTarget(null); refreshSession(); }} onSignIn={signIn} />}
    </>
  );
}

function LocalizedApp() {
  const [locale, setLanguage] = useState(getLocale);

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  function setLocale(nextLocale) {
    saveLocale(nextLocale);
    setLanguage(nextLocale);
  }

  return (
    <LocaleContext.Provider value={{ locale, setLocale, t: (french, english) => locale === 'fr' ? french : english }}>
      <App />
    </LocaleContext.Provider>
  );
}

createRoot(document.getElementById('root')).render(<LocalizedApp />);
