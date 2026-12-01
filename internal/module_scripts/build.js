#!/usr/bin/env node
const { compileBuild } = require('./react-compiler');
const { spawnSyncWithAutoShell } = require('./util');
const fs = require('fs');
const path = require('path');

const SUBTARGETS = ['plugin', 'cli', 'utils', 'scripts'];
const args = process.argv.slice(2);
const target = args[0];

let tscArgs;
if (SUBTARGETS.includes(target)) {
  const targetDir = path.join(process.cwd(), target);
  if (!fs.existsSync(path.join(targetDir, 'tsconfig.json'))) {
    console.log(`tsconfig.json not found in ${target}, skipping build for ${target}`);
    process.exit(0);
  }
  tscArgs = ['--build', targetDir, ...args.slice(1)];
} else {
  tscArgs = [...args];
}

if (
  process.stdout.isTTY &&
  !process.env.CI &&
  !process.env.EXPO_NONINTERACTIVE &&
  !tscArgs.includes('--watch')
) {
  tscArgs.push('--watch');
}

// `--watch` never returns, so its output stays uncompiled. Publishing goes through prepare.js.
const compile = !SUBTARGETS.includes(target) && !tscArgs.includes('--watch');
const buildDir = path.join(process.cwd(), 'build');
// tsc leaves files whose source is gone, and the compiler would fail on them.
if (compile) fs.rmSync(buildDir, { recursive: true, force: true });

const result = spawnSyncWithAutoShell('tsc', tscArgs, { stdio: 'inherit' });
if (result.status === 0 && compile) compileBuild(buildDir);
process.exit(result.status ?? 0);
