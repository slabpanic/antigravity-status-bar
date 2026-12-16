import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as vscode from 'vscode';

suite('Antigravity Status Bar Extension Suite', () => {
  test('Extension activates and registers all contributed commands', async () => {
    const pkg = JSON.parse(
      readFileSync(join(resolve(__dirname, '..', '..'), 'package.json'), 'utf8')
    ) as { publisher: string; name: string };
    const ext = vscode.extensions.getExtension(`${pkg.publisher}.${pkg.name}`);
    assert.ok(ext, `Extension ${pkg.publisher}.${pkg.name} must be discoverable by ID`);
    await ext.activate();
    assert.equal(ext.isActive, true);

    const allCommands = await vscode.commands.getCommands(true);
    const expected = [
      'antigravity-status-bar.quickMenu',
      'antigravity-status-bar.refresh',
      'antigravity-status-bar.selectSession',
      'antigravity-status-bar.configureSlots',
      'antigravity-status-bar.toggleQuotaMode',
      'antigravity-status-bar.copyCompact',
      'antigravity-status-bar.openSettings',
    ];
    for (const cmd of expected) {
      assert.ok(allCommands.includes(cmd), `Expected command ${cmd} to be registered`);
    }
  });
});
