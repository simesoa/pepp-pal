/**
 * Dynamic Expo config: extends app.json with universal/app-link settings
 * derived from EXPO_PUBLIC_SITE_URL, so the domain is never hard-coded.
 * If the variable is unset (or still a placeholder) no domains are added and
 * the custom scheme (pennpal://) keeps working.
 */
module.exports = ({ config }) => {
  let host = null;
  try {
    const raw = process.env.EXPO_PUBLIC_SITE_URL;
    if (raw) {
      const u = new URL(raw);
      if (u.protocol === 'https:' && !/todo|your-domain/i.test(u.host)) host = u.host;
    }
  } catch {
    /* invalid URL → skip */
  }
  if (!host) return config;

  return {
    ...config,
    ios: {
      ...config.ios,
      associatedDomains: [...(config.ios?.associatedDomains ?? []), `applinks:${host}`],
    },
    android: {
      ...config.android,
      intentFilters: [
        ...(config.android?.intentFilters ?? []),
        {
          action: 'VIEW',
          autoVerify: true,
          data: [{ scheme: 'https', host, pathPrefix: '/auth' }],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
    },
  };
};
