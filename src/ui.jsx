import { useEffect, useId, useRef } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useLocale } from './i18n.js';

export function Brand() {
  return (
    <div className="brand" aria-label="BuckMe">
      <img src={import.meta.env.BASE_URL + 'buckme.svg'} width="46" height="46" alt="" />
      <span aria-hidden="true">buckme</span>
    </div>
  );
}

export function Avatar({ name }) {
  const words = name.trim().split(/\s+/);
  const initials = words.length > 1 ? [words[0], words.at(-1)] : words;
  return <span className="avatar" aria-hidden="true">{initials.map((word) => Array.from(word)[0]).join('').toUpperCase()}</span>;
}

export function Button({ variant = 'primary', className = '', type = 'button', children, ...props }) {
  return <button type={type} className={`btn btn--${variant} ${className}`} {...props}>{children}</button>;
}

export function Panel({ className = '', children, ...props }) {
  return <section className={`panel ${className}`} {...props}>{children}</section>;
}

export function FormError({ message }) {
  return message ? <p className="form-error" role="alert">{message}</p> : null;
}

export function MoneyInput({ label, ...props }) {
  const id = useId();
  const { t } = useLocale();
  return (
    <div className="field">
      <label htmlFor={id}>{label ?? t('Montant', 'Amount')}</label>
      <div className="money-input">
        <span aria-hidden="true">$</span>
        <input id={id} name="amount" inputMode="decimal" placeholder={t('0,00', '0.00')} required {...props} />
      </div>
    </div>
  );
}

export function Empty({ icon: Icon, title, description }) {
  return (
    <div className="empty">
      {Icon && <span className="empty-icon"><Icon size={25} aria-hidden="true" /></span>}
      <p>{title}</p>
      {description && <small>{description}</small>}
    </div>
  );
}

export function Pager({ page, pages, onPage }) {
  const { t } = useLocale();
  if (pages < 2) return null;
  const first = Math.max(1, Math.min(page - 1, pages - 2));
  const visible = Array.from({ length: Math.min(3, pages) }, (_, index) => first + index);
  return (
    <nav className="pager" aria-label="Pagination">
      <button type="button" aria-label={t('Page précédente', 'Previous page')} disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      {visible.map((number) => (
        <button type="button" key={number} aria-label={`Page ${number}`} aria-current={page === number ? 'page' : undefined} onClick={() => onPage(number)}>
          {number}
        </button>
      ))}
      <button type="button" aria-label={t('Page suivante', 'Next page')} disabled={page >= pages} onClick={() => onPage(page + 1)}>
        <ChevronRight size={20} aria-hidden="true" />
      </button>
    </nav>
  );
}

export function Modal({ title, children, onClose, busy, icon: Icon }) {
  const { t } = useLocale();
  const dialog = useRef(null);
  const heading = useId();

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      className="modal"
      ref={dialog}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right ||
              event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
        }
      }}
    >
      <div className="modal-header">
        {Icon && <span className="modal-icon"><Icon size={22} aria-hidden="true" /></span>}
        <h2 id={heading}>{title}</h2>
        <button className="icon-btn close-modal" type="button" aria-label={t('Fermer la fenêtre', 'Close dialog')} disabled={busy} onClick={onClose}>
          <X size={21} aria-hidden="true" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
