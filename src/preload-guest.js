// Preload sandboxe injecte dans les pages web visitees.
// Empeche la soumission de formulaires de connexion / mot de passe
// et affiche un message bienveillant a l'enfant.

const isFrench = (navigator.language || '').toLowerCase().startsWith('fr');
const PW_WARNING_TEXT = isFrench
  ? 'Ce navigateur est configure pour naviguer sans compte ni mot de passe. Tu peux continuer a lire librement sans te connecter !'
  : 'This browser is set up for account-free browsing. You can keep reading freely without signing in!';
const PW_PLACEHOLDER = isFrench
  ? 'Desactive (pas de compte)'
  : 'Disabled (no account)';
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
  banner.textContent = PW_WARNING_TEXT;

  document.documentElement.appendChild(banner);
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
    input.placeholder = PW_PLACEHOLDER;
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

window.addEventListener('DOMContentLoaded', () => {
  guardPasswordForms();

  // Observe les formulaires injectes dynamiquement (React, SPA, modales...)
  const observer = new MutationObserver(() => {
    guardPasswordForms();
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
});
