import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeSandboxPath } from '../server/workspaceStore.ts';
import { clampFiniteNumber } from '../src/lib/standaloneWorkspace.ts';
import { isTerminalCommandBlocked } from '../src/lib/studioLogic.ts';

describe('normalizeSandboxPath', () => {
  it('accepts and normalizes valid paths inside /LokalStudio/', () => {
    assert.equal(normalizeSandboxPath('/LokalStudio/notes/todo.md'), '/LokalStudio/notes/todo.md');
    assert.equal(
      normalizeSandboxPath('  /LokalStudio\\assets\\report.txt  '),
      '/LokalStudio/assets/report.txt'
    );
    assert.equal(
      normalizeSandboxPath('/LokalStudio/a/b/../c.json'),
      '/LokalStudio/a/c.json'
    );
  });

  it('rejects empty, relative, root-only, and non-string inputs', () => {
    assert.equal(normalizeSandboxPath(''), null);
    assert.equal(normalizeSandboxPath('LokalStudio/file.txt'), null);
    assert.equal(normalizeSandboxPath('/LokalStudio/'), null);
    assert.equal(normalizeSandboxPath('/other/file.txt'), null);
    assert.equal(normalizeSandboxPath(null as unknown as string), null);
  });

  it('rejects directory traversal, encoded traversal, and null bytes', () => {
    assert.equal(normalizeSandboxPath('/LokalStudio/../etc/passwd'), null);
    assert.equal(normalizeSandboxPath('/LokalStudio/%2e%2e/secret'), null);
    assert.equal(normalizeSandboxPath('/LokalStudio/%2E%2E/secret'), null);
    assert.equal(normalizeSandboxPath('/LokalStudio/file\0.txt'), null);
    assert.equal(normalizeSandboxPath('/LokalStudio/file%00.txt'), null);
  });
});

describe('clampFiniteNumber', () => {
  it('clamps finite numbers within [min, max]', () => {
    assert.equal(clampFiniteNumber(5, 0, 10, 2), 5);
    assert.equal(clampFiniteNumber(-3, 0, 10, 2), 0);
    assert.equal(clampFiniteNumber(42, 0, 10, 2), 10);
    assert.equal(clampFiniteNumber('7.5', 0, 10, 2), 7.5);
  });

  it('returns fallback for NaN, Infinity, undefined, or non-numeric values', () => {
    assert.equal(clampFiniteNumber(Number.NaN, 0, 10, 2), 2);
    assert.equal(clampFiniteNumber(Number.POSITIVE_INFINITY, 0, 10, 2), 2);
    assert.equal(clampFiniteNumber(Number.NEGATIVE_INFINITY, 0, 10, 2), 2);
    assert.equal(clampFiniteNumber('not-a-number', 0, 10, 2), 2);
    assert.equal(clampFiniteNumber(undefined, 0, 10, 2), 2);
  });
});

describe('isTerminalCommandBlocked', () => {
  it('blocks destructive commands regardless of casing or extra whitespace', () => {
    assert.equal(isTerminalCommandBlocked('rm -rf /'), true);
    assert.equal(isTerminalCommandBlocked('  SHUTDOWN  now '), true);
    assert.equal(isTerminalCommandBlocked('echo hi > /dev/sda'), true);
    assert.equal(isTerminalCommandBlocked('reboot'), true);
    assert.equal(isTerminalCommandBlocked('poweroff'), true);
  });

  it('allows harmless inspection commands', () => {
    assert.equal(isTerminalCommandBlocked('ls -la'), false);
    assert.equal(isTerminalCommandBlocked('pwd'), false);
    assert.equal(isTerminalCommandBlocked('cat /LokalStudio/README.md'), false);
    assert.equal(isTerminalCommandBlocked('free -h'), false);
  });
});
