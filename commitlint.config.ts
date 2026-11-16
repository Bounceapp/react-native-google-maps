import type { UserConfig } from '@commitlint/types';

// Commit messages and PR titles (PRs are squash-merged with their title as the commit) follow
// Conventional Commits. See AGENTS.md, "Commits and PRs". Checked by the commit-msg hook (lefthook.yml) and CI.
const config: UserConfig = {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [
      2,
      'always',
      ['feat', 'fix', 'perf', 'refactor', 'test', 'docs', 'ci', 'build', 'chore', 'revert'],
    ],
    'scope-enum': [2, 'always', ['android', 'ios', 'web', 'js', 'example', 'bench', 'deps']],
  },
};

export default config;
