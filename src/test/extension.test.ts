import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';

suite('Antigravity Status Bar Extension Suite', () => {
  test('Extension activates and registers all contributed commands', async () => {
    const ext = vscode.extensions.getExtension('antigravity-local.antigravity-status-bar');
    assert.ok(ext, 'Extension must be discoverable by ID');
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
