// Sign-up rules, used by both the page and the server. Change them here.
const EMAIL_DOMAIN = 'e.ntu.edu.sg',
  MIN_PASSWORD = 6;
const PASSWORD_RULES = [
  [`At least ${MIN_PASSWORD} characters`, (p) => p.length >= MIN_PASSWORD],
  ['An upper case letter', (p) => /[A-Z]/.test(p)],
  ['A lower case letter', (p) => /[a-z]/.test(p)],
  ['A number', (p) => /[0-9]/.test(p)],
  ['A special character, such as ! or #', (p) => /[^A-Za-z0-9\s]/.test(p)],
];
const checkPassword = (p) =>
  p.length > 200
    ? 'Use 200 characters or fewer.'
    : PASSWORD_RULES.every((r) => r[1](p))
      ? ''
      : 'Your password is missing: ' +
        PASSWORD_RULES.filter((r) => !r[1](p))
          .map((r) => r[0].toLowerCase())
          .join(', ') +
        '.';
const checkEmail = (e) =>
  /^[a-z0-9._%+-]{1,64}@/i.test(e) && e.toLowerCase().split('@').slice(1).join('@') === EMAIL_DOMAIN
    ? ''
    : `Use your NTU student email, ending in @${EMAIL_DOMAIN}.`;
if (typeof module !== 'undefined')
  module.exports = { EMAIL_DOMAIN, PASSWORD_RULES, checkPassword, checkEmail };
