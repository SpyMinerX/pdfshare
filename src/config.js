require('dotenv').config();
const crypto = require('crypto');
const fs = require('fs');

const port = process.env.PORT || 3000;

// Without SESSION_SECRET, sessions are signed with a random per-process key.
// Logins then do not survive a restart, but nobody can forge a session.
// (The old fallback was a public string that allowed forging logins.)
const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.SESSION_SECRET) {
  console.warn('[config] SESSION_SECRET is not set; using a random secret. Sessions end on restart.');
}

// LDAPS certificate checking. Set LDAP_TLS_CA to the PEM file of the CA that issued the
// domain controller certificate. Without it, the server cannot verify the DC.
const ldapTlsCa = process.env.LDAP_TLS_CA || null;

module.exports = {
  port,
  sessionSecret,
  isProduction: process.env.NODE_ENV === 'production',
  baseUrl: process.env.BASE_URL || `http://localhost:${port}`,

  ldap: {
    url: process.env.LDAP_URL,
    bindDN: process.env.LDAP_BIND_DN,
    bindCredentials: process.env.LDAP_BIND_CREDENTIALS,
    searchBase: process.env.LDAP_SEARCH_BASE,
    searchFilter: process.env.LDAP_SEARCH_FILTER || '(sAMAccountName={{username}})',
    allowedGroup: process.env.LDAP_ALLOWED_GROUP || null,
    tlsCa: ldapTlsCa ? fs.readFileSync(ldapTlsCa, 'utf8') : null,
  },

};
