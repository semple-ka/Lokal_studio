import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const WORKSPACE_STORE_URL = pathToFileURL(
  path.resolve(REPO_ROOT, 'server', 'workspaceStore.ts')
).href;
const TSX_LOADER_URL = pathToFileURL(
  path.resolve(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'loader.mjs')
).href;
const LEGACY_SEED = 'lokal-studio-default-local-vault-seed';

function runInIsolatedSubprocess(
  cwd: string,
  envOverrides: Record<string, string>,
  script: string
): string {
  return execFileSync(
    process.execPath,
    ['--input-type=module', '--import', TSX_LOADER_URL, '-e', script],
    {
      cwd,
      env: {
        ...process.env,
        CONNECTOR_ENCRYPTION_SECRET: '',
        GEMINI_API_KEY: '',
        ...envOverrides,
      },
      encoding: 'utf8',
    }
  ).trim();
}

describe('vault key derivation (F1 / FAIL-6)', () => {
  it('does not encrypt with the hardcoded fallback seed and persists across restart', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lokal-vault-test-'));
    try {
      const sampleSecret = 'unit-test-connector-secret-value';
      const cipherText = runInIsolatedSubprocess(
        tmpDir,
        {},
        `
          import { encryptSecret } from ${JSON.stringify(WORKSPACE_STORE_URL)};
          console.log(encryptSecret(${JSON.stringify(sampleSecret)}));
        `
      );

      const parts = cipherText.split(':');
      assert.equal(parts.length, 3, 'Expected AES-256-GCM iv:tag:ciphertext format');

      // Semantic failure assertion: legacy hardcoded seed MUST NOT decrypt ciphertext
      const [ivHex, tagHex, dataHex] = parts;
      const legacyKey = crypto.createHash('sha256').update(LEGACY_SEED).digest();
      assert.throws(() => {
        const decipher = crypto.createDecipheriv(
          'aes-256-gcm',
          legacyKey,
          Buffer.from(ivHex, 'hex')
        );
        decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
        Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
      }, 'Ciphertext must not be decryptable with the hardcoded fallback seed');

      // Restart persistence assertion: separate subprocess in same cwd decrypts successfully
      const decrypted = runInIsolatedSubprocess(
        tmpDir,
        {},
        `
          import { decryptSecret } from ${JSON.stringify(WORKSPACE_STORE_URL)};
          console.log(decryptSecret(${JSON.stringify(cipherText)}));
        `
      );
      assert.equal(decrypted, sampleSecret);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('preserves env-var secret key derivation when CONNECTOR_ENCRYPTION_SECRET is set', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lokal-vault-env-'));
    try {
      const envSecret = 'explicit-env-encryption-secret-for-test';
      const sampleSecret = 'env-protected-connector-value';
      const cipherText = runInIsolatedSubprocess(
        tmpDir,
        { CONNECTOR_ENCRYPTION_SECRET: envSecret },
        `
          import { encryptSecret } from ${JSON.stringify(WORKSPACE_STORE_URL)};
          console.log(encryptSecret(${JSON.stringify(sampleSecret)}));
        `
      );

      const [ivHex, tagHex, dataHex] = cipherText.split(':');
      const expectedKey = crypto.createHash('sha256').update(envSecret).digest();
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        expectedKey,
        Buffer.from(ivHex, 'hex')
      );
      decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(dataHex, 'hex')),
        decipher.final(),
      ]).toString('utf8');
      assert.equal(decrypted, sampleSecret);
      assert.equal(
        fs.existsSync(path.join(tmpDir, 'data', '.vault.key')),
        false,
        'Should not create .vault.key when CONNECTOR_ENCRYPTION_SECRET is set'
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
