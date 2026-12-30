import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getProtocolStats, loadDeployment } from '../lib/stellar.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function checkNoLeakedSecrets() {
  const files = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean);
  const secretRe = /\bS[A-Z2-7]{55}\b/;
  for (const rel of files) {
    if (rel.endsWith('.png') || rel.endsWith('.jpg') || rel.endsWith('.wasm')) continue;
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    if (secretRe.test(content)) {
      throw new Error(`Potential Stellar secret key detected in tracked file: ${rel}`);
    }
  }
  console.log(`✔ Secret scan clean across ${files.length} tracked files`);
}

async function checkLiveTestnet() {
  const dep = loadDeployment();
  if (!dep?.contractId) throw new Error('deployments/testnet.json missing contractId');

  const stats = await getProtocolStats();
  if (!stats || stats.totalTabsClosed < 1) {
    throw new Error(`Live Protocol 30 contract ${dep.contractId} stats check failed`);
  }
  console.log(`✔ Live Protocol 30 contract ${dep.contractId}: ${stats.totalTabsClosed}/${stats.totalTabsOpened} tabs closed, ${stats.totalCallsSettled} calls settled`);

  for (const [label, hash] of Object.entries(dep.transactions || {})) {
    const r = await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}`);
    if (!r.ok) throw new Error(`Horizon check failed for ${label} (${hash}): HTTP ${r.status}`);
    const tx = await r.json();
    if (!tx.successful) throw new Error(`Transaction ${label} (${hash}) was not successful`);
    console.log(`✔ Horizon verified ${label}: ${hash.slice(0, 12)}... (ledger #${tx.ledger})`);
  }
}

try {
  checkNoLeakedSecrets();
  await checkLiveTestnet();
  console.log('ALL VERIFICATION CHECKS PASSED (exit 0)');
} catch (err) {
  console.error('VERIFY FAILED:', err.message);
  process.exit(1);
}
