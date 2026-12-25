import { useRef, useState } from 'react';
import { Database, Download, HardDrive, Upload } from 'lucide-react';
import { useLocale } from './i18n.js';
import { validLedger } from './ledger.js';
import { readLedger, STORAGE_KEY, withLocalLock } from './local-api.js';
import { Button, FormError, Modal } from './ui.jsx';

function BackupDialog({ onClose, onRestore }) {
  const { t } = useLocale();
  const input = useRef(null);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function download() {
    setError('');
    try {
      const contents = JSON.stringify(readLedger());
      const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'buckme-' + new Date().toISOString().slice(0, 10) + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      setError(t('Impossible de créer la sauvegarde.', 'Could not create a backup.'));
    }
  }

  async function choose(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      // Avoid loading arbitrarily large files into memory on mobile devices.
      const data = file.size <= 20 * 1024 * 1024 && JSON.parse(await file.text());
      if (!validLedger(data)) {
        setError(t('Ce fichier ne contient pas de sauvegarde BuckMe valide.', 'This file is not a valid BuckMe backup.'));
        return;
      }
      setPending({ data, name: file.name, previous: localStorage.getItem(STORAGE_KEY) });
    } catch {
      setError(t('Impossible de lire ce fichier JSON.', 'Could not read this JSON file.'));
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    setBusy(true);
    setError('');
    try {
      const saved = await withLocalLock(() => {
        if (localStorage.getItem(STORAGE_KEY) !== pending.previous) return false;
        // Existing profile sessions must not carry over to a different family.
        const restored = { ...pending.data, ledgerId: crypto.randomUUID() };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(restored));
        return true;
      });
      if (saved) onRestore();
      else {
        setPending(null);
        setError(t('Les données locales ont changé. Sélectionnez le fichier de nouveau.',
          'Local data changed. Select the file again to confirm.'));
      }
    } catch {
      setError(t('Échec de la restauration. Vérifiez l’espace disponible dans le navigateur.',
        'Restore failed. Check the available storage in your browser.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t('Sauvegardes', 'Backups')} icon={Database} onClose={onClose} busy={busy}>
      <div className="stack-form">
        {pending ? (
          <>
            <strong className="backup-file">{pending.name}</strong>
            <p className="modal-copy">
              {t('Cette sauvegarde remplacera toutes les données BuckMe de ce navigateur. Cette opération est irréversible.',
                'This backup will replace all BuckMe data in this browser. You cannot undo this action.')}
            </p>
            <div className="form-actions">
              <Button variant="quiet" onClick={onClose} disabled={busy}>{t('Annuler', 'Cancel')}</Button>
              <Button onClick={restore} disabled={busy}>{t('Remplacer les données', 'Replace data')}</Button>
            </div>
          </>
        ) : (
          <>
            <p className="modal-copy">{t('Effacer les données du site supprime vos comptes. Conservez le fichier JSON en lieu sûr. Il contient les profils, les soldes, les opérations, les clés de dépôt et les empreintes des mots de passe.',
              'Clearing site data removes your accounts. Keep the JSON file private. It includes profiles, balances, activity, deposit keys and password hashes.')}</p>
            <Button onClick={download} disabled={busy}><Download size={18} aria-hidden="true" />
              {t('Télécharger la sauvegarde', 'Download backup')}</Button>
            <Button variant="secondary" onClick={() => input.current.click()} disabled={busy}>
              <Upload size={18} aria-hidden="true" />{t('Restaurer une sauvegarde', 'Restore backup')}
            </Button>
            <input type="file" ref={input} hidden accept=".json,application/json" onChange={choose} />
          </>
        )}
        <FormError message={error} />
      </div>
    </Modal>
  );
}

export function LocalData({ admin, onRestore }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [restored, setRestored] = useState(false);
  return (
    <footer className="local-data">
      <p><HardDrive size={17} aria-hidden="true" />
        {t('Données enregistrées dans ce navigateur uniquement.', 'Data is saved in this browser only.')}
      </p>
      {admin && <Button variant="quiet" onClick={() => { setRestored(false); setOpen(true); }}>
        <Database size={17} aria-hidden="true" />{t('Sauvegardes', 'Backups')}
      </Button>}
      {admin && open && <BackupDialog onClose={() => setOpen(false)} onRestore={() => {
        setOpen(false);
        setRestored(true);
        onRestore();
      }} />}
      {admin && restored && <span role="status">{t('Données restaurées.', 'Backup restored.')}</span>}
    </footer>
  );
}
