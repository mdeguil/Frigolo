export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'header-max-length': [2, 'always', 72],
    // La portée est facultative, mais elle doit venir de cette liste.
    'scope-enum': [
      2,
      'always',
      ['auth', 'lists', 'items', 'sharing', 'db', 'sync', 'pwa', 'ui', 'deps', 'claude', 'repo'],
    ],
  },
};
