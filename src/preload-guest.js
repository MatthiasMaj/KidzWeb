// Preload sandboxe injecte dans les pages web visitees.
// 1. Empeche la soumission de formulaires de connexion / mot de passe.
// 2. PII Guard : alerte gentiment si l'enfant tape une info personnelle
//    (email, numero de telephone, adresse postale) sans jamais la stocker.

const isFrench = (navigator.language || '').toLowerCase().startsWith('fr');

const TEXT = isFrench
  ? {
      pwWarning:
        'Ce navigateur est configure pour naviguer sans compte ni mot de passe. Tu peux continuer a lire librement sans te connecter !',
      pwPlaceholder: 'Desactive (pas de compte)',
      piiPrefix: 'Attention : ne partage pas ',
      piiSuffix:
        ' en ligne sans l\'accord d\'un adulte de confiance.',
      piiEmail: 'ton adresse email',
      piiPhone: 'ton numero de telephone',
      piiAddress: 'ton adresse postale',
      dismiss: 'Compris',
    }
  : {
      pwWarning:
        'This browser is set up for account-free browsing. You can keep reading freely without signing in!',
      pwPlaceholder: 'Disabled (no account)',
      piiPrefix: 'Heads up: avoid sharing ',
      piiSuffix: ' online without asking a trusted adult.',
      piiEmail: 'your email address',
      piiPhone: 'your phone number',
      piiAddress: 'your home address',
      dismiss: 'Got it',
    };

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const PHONE_RE =
  /(?:(?:\+|00)\d{1,3}[\s.-]?)?(?:\(0\)|0)[1-9](?:[\s.-]?\d{2}){4}|(?:\+1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/;
const ADDRESS_RE =
  /\b\d{1,4}\s+(?:rue|avenue|av\.?|boulevard|bd\.?|impasse|allee|allée|chemin|place|route|street|st\.?|road|rd\.?|lane|ln\.?|drive|dr\.?|ave\.?)\s+[a-z0-9àâçéèêëîïôûùüÿñæœ'-]{2,}/i;

function detectPiiType(value) {
  if (!value || typeof value !== 'string' || value.length < 6) return null;
  if (EMAIL_RE.test(value)) return 'email';
  if (PHONE_RE.test(value)) return 'phone';
  if (ADDRESS_RE.test(value)) return 'address';
  return null;
}

function showPasswordWarning() {
  if (document.getElementById('__kid_safe_pw_banner')) return;

  const banner = document.createElement('div');
  banner.id = '__kid_safe_pw_banner';
  banner.style.cssText = [
    'position:fixed',
    'top:0',
    'left:0',
    'right:0',
    'z-index:2147483647',
    'background:#fff7ed',
    'color:#9a3412',
    'border-bottom:2px solid #fb923c',
    'padding:10px 16px',
    'font-family:system-ui,-apple-system,sans-serif',
    'font-size:14px',
    'font-weight:600',
    'text-align:center',
    'box-shadow:0 2px 10px rgba(0,0,0,0.08)',
  ].join(';');
  banner.textContent = TEXT.pwWarning;

  document.documentElement.appendChild(banner);
}

let piiTimer = null;

function showPiiWarning(kind) {
  const label =
    kind === 'email'
      ? TEXT.piiEmail
      : kind === 'phone'
        ? TEXT.piiPhone
        : TEXT.piiAddress;

  let banner = document.getElementById('__kid_safe_pii_banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = '__kid_safe_pii_banner';
    banner.style.cssText = [
      'position:fixed',
      'bottom:54px',
      'left:50%',
      'transform:translateX(-50%)',
      'max-width:92vw',
      'z-index:2147483647',
      'background:#fef3c7',
      'color:#78350f',
      'border:2px solid #f59e0b',
      'border-radius:14px',
      'padding:10px 14px',
      'display:flex',
      'align-items:center',
      'gap:10px',
      'font-family:system-ui,-apple-system,sans-serif',
      'font-size:13.5px',
      'font-weight:600',
      'box-shadow:0 8px 24px rgba(120,53,15,0.18)',
    ].join(';');

    const msg = document.createElement('span');
    msg.id = '__kid_safe_pii_msg';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = TEXT.dismiss;
    close.style.cssText = [
      'border:none',
      'border-radius:999px',
      'background:#d97706',
      'color:#ffffff',
      'font-size:12px',
      'font-weight:700',
      'padding:5px 10px',
      'cursor:pointer',
      'white-space:nowrap',
    ].join(';');
    close.addEventListener('click', () => banner.remove());

    banner.appendChild(msg);
    banner.appendChild(close);
    document.documentElement.appendChild(banner);
  }

  const msgEl = document.getElementById('__kid_safe_pii_msg');
  if (msgEl) {
    msgEl.textContent = `${TEXT.piiPrefix}${label}${TEXT.piiSuffix}`;
  }

  if (piiTimer) clearTimeout(piiTimer);
  piiTimer = setTimeout(() => {
    const el = document.getElementById('__kid_safe_pii_banner');
    if (el) el.remove();
  }, 8000);
}

function getElementText(el) {
  if (!el) return '';
  if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
    if (el.type === 'password' || el.type === 'hidden') return '';
    return el.value || '';
  }
  if (el.isContentEditable) {
    return el.innerText || el.textContent || '';
  }
  return '';
}

function guardPasswordForms() {
  const pwInputs = document.querySelectorAll('input[type="password"]');
  if (pwInputs.length === 0) return;

  showPasswordWarning();

  pwInputs.forEach((input) => {
    if (input.dataset.kidSafeGuarded) return;
    input.dataset.kidSafeGuarded = '1';
    input.value = '';
    input.disabled = true;
    input.placeholder = TEXT.pwPlaceholder;
    if (input.form) {
      input.form.addEventListener(
        'submit',
        (event) => {
          event.preventDefault();
          event.stopPropagation();
          showPasswordWarning();
        },
        true
      );
    }
  });
}

function setupPiiGuard() {
  document.addEventListener(
    'input',
    (event) => {
      const value = getElementText(event.target);
      const detected = detectPiiType(value);
      if (detected) {
        showPiiWarning(detected);
      }
    },
    true
  );

  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target;
      if (!form || !form.querySelectorAll) return;
      const fields = form.querySelectorAll(
        'input:not([type="password"]):not([type="hidden"]), textarea'
      );
      for (const field of fields) {
        const detected = detectPiiType(getElementText(field));
        if (detected) {
          showPiiWarning(detected);
          break;
        }
      }
    },
    true
  );
}

window.addEventListener('DOMContentLoaded', () => {
  guardPasswordForms();
  setupPiiGuard();

  const observer = new MutationObserver(() => {
    guardPasswordForms();
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
});
