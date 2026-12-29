import { spawnSync } from 'node:child_process';

const manifest = 'contracts/tab402-channel/Cargo.toml';
let args = ['test', '--manifest-path', manifest];

if (process.platform === 'win32') {
  const probe = spawnSync('rustup', ['toolchain', 'list'], { encoding: 'utf8' });
  if (probe.status === 0 && probe.stdout.includes('stable-x86_64-pc-windows-gnu')) {
    args = ['+stable-x86_64-pc-windows-gnu', ...args];
  }
}

const res = spawnSync('cargo', args, { stdio: 'inherit' });
process.exit(res.status ?? 1);
