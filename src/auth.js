const LdapStrategy = require('passport-ldapauth');
const config = require('./config');

module.exports = function setupPassport(passport) {
  if (!config.ldap.tlsCa && /^ldaps:/i.test(config.ldap.url || '')) {
    console.warn('[LDAP] WARNING: LDAPS certificate is NOT verified. Set LDAP_TLS_CA to the CA PEM file.');
  }

  passport.use(
    new LdapStrategy(
      {
        server: {
          url: config.ldap.url,
          bindDN: config.ldap.bindDN,
          bindCredentials: config.ldap.bindCredentials,
          searchBase: config.ldap.searchBase,
          searchFilter: config.ldap.searchFilter,
          searchScope: 'sub',
          // With LDAP_TLS_CA the DC certificate is verified. Without it, verification
          // stays off for compatibility, which lets a man-in-the-middle capture
          // service and user passwords. Set LDAP_TLS_CA to fix that.
          tlsOptions: config.ldap.tlsCa
            ? { ca: [config.ldap.tlsCa], rejectUnauthorized: true }
            : { rejectUnauthorized: false },
          // reconnect must be off for LDAPS — it breaks the TLS session on rebind
        },
      },
      (user, done) => {
        if (config.ldap.allowedGroup) {
          const groups = [].concat(user.memberOf || []);
          const allowed = groups.some(
            (g) => g.toLowerCase() === config.ldap.allowedGroup.toLowerCase()
          );
          if (!allowed) {
            console.warn('[LDAP] group check failed for "%s"', user.sAMAccountName);
            return done(null, false, { message: 'forbidden' });
          }
        }
        done(null, user);
      }
    )
  );

  passport.serializeUser((user, done) => {
    done(null, {
      dn: user.dn,
      username: user.sAMAccountName,
      displayName: user.displayName || user.cn || user.sAMAccountName,
    });
  });

  passport.deserializeUser((user, done) => done(null, user));
};
