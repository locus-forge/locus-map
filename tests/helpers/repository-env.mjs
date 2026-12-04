import { withoutRepositoryEnv } from '../../scripts/pre-push.mjs';

export const repositoryEnv = (base = process.env) => ({
  ...withoutRepositoryEnv(base),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
});
