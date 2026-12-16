import { ChildProcessWithoutNullStreams, execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';
import { StatusTelemetrySnapshot } from './types';

const execFileAsync = promisify(execFile);

export interface PollRequestParams {
  workspacePaths: string[];
  pinnedCascadeId?: string;
  force?: boolean;
  language?: string;
}

export interface WorkerNodeRuntime {
  command: string;
  useElectronRunAsNode: boolean;
}

interface PendingRpc {
  resolve: (value: StatusTelemetrySnapshot) => void;
  reject: (reason: Error) => void;
  timer: NodeJS.Timeout;
}

function parseNodeMajorMinor(versionStr: string): { major: number; minor: number } | null {
  const m = String(versionStr || '').trim().match(/^v?(\d+)\.(\d+)/);
  if (!m) {
    return null;
  }
  return { major: Number(m[1]), minor: Number(m[2]) };
}

function isSqliteCapableNodeVersion(ver: { major: number; minor: number } | null): boolean {
  if (!ver) {
    return false;
  }
  return ver.major > 22 || (ver.major === 22 && ver.minor >= 5);
}

function compareSemverDesc(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split('.').map((n) => Number(n) || 0);
  const pb = b.replace(/^v/, '').split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pb[i] || 0) - (pa[i] || 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
}

function collectVersionManagerDirs(home: string, isWin: boolean): string[] {
  const dirs: string[] = [];
  if (isWin) {
    if (process.env.NVM_SYMLINK) {
      dirs.push(process.env.NVM_SYMLINK);
    }
    if (process.env.LOCALAPPDATA) {
      dirs.push(join(process.env.LOCALAPPDATA, 'Volta', 'bin'));
    }
    dirs.push(join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs'));
    return dirs;
  }

  dirs.push(
    join(home, '.volta', 'bin'),
    join(home, '.fnm', 'aliases', 'default', 'bin'),
    join(home, '.local', 'share', 'mise', 'shims'),
    join(home, '.asdf', 'shims')
  );

  // Include newest installed nvm Node versions when GUI apps launch with minimal PATH
  const nvmVersionsDir = join(home, '.nvm', 'versions', 'node');
  try {
    if (existsSync(nvmVersionsDir)) {
      const entries = readdirSync(nvmVersionsDir)
        .filter((name) => /^v\d+\.\d+/.test(name))
        .sort(compareSemverDesc)
        .slice(0, 4);
      for (const ver of entries) {
        dirs.push(join(nvmVersionsDir, ver, 'bin'));
      }
    }
  } catch {
    // Ignore inaccessible nvm directory
  }

  dirs.push('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', join(home, '.local', 'bin'));
  return dirs;
}

/**
 * Asynchronously resolves the best Node.js runtime to host `telemetry-worker.mjs`
 * without blocking the VS Code Extension Host thread:
 * - In Remote-SSH / WSL Server, `process.execPath` is already VS Code Server's standalone Node.
 * - On Local Desktop Electron, prefers a standalone system `node` (>= 22.5 for built-in `node:sqlite`),
 *   falling back to system `node` (>= 20) or `ELECTRON_RUN_AS_NODE=1`.
 */
export async function resolveWorkerNodeRuntime(): Promise<WorkerNodeRuntime> {
  const execBase = process.execPath.replace(/\\/g, '/').split('/').pop() || '';
  if (/^node(?:\.exe)?$/i.test(execBase)) {
    return { command: process.execPath, useElectronRunAsNode: false };
  }

  const isWin = process.platform === 'win32';
  const exeName = isWin ? 'node.exe' : 'node';
  const pathDirs = String(process.env.PATH || '')
    .split(delimiter)
    .map((d) => d.trim())
    .filter(Boolean);
  const extraDirs = collectVersionManagerDirs(homedir(), isWin);

  const candidates = new Set<string>();
  for (const dir of [...pathDirs, ...extraDirs]) {
    candidates.add(join(dir, exeName));
  }

  let firstValidNode = '';
  for (const candidate of candidates) {
    if (!existsSync(candidate)) {
      continue;
    }
    try {
      const { stdout } = await execFileAsync(candidate, ['-v'], {
        encoding: 'utf8',
        timeout: 1200,
        windowsHide: true,
      });
      const ver = parseNodeMajorMinor(stdout);
      if (!firstValidNode && ver && ver.major >= 20) {
        firstValidNode = candidate;
      }
      if (isSqliteCapableNodeVersion(ver)) {
        return { command: candidate, useElectronRunAsNode: false };
      }
    } catch {
      // Ignore broken or inaccessible binary candidate
    }
  }

  if (firstValidNode) {
    return { command: firstValidNode, useElectronRunAsNode: false };
  }
  return { command: process.execPath, useElectronRunAsNode: true };
}

function buildPollDedupKey(params: PollRequestParams): string {
  return JSON.stringify([
    params.workspacePaths || [],
    params.pinnedCascadeId || '',
    params.language || '',
  ]);
}

export class TelemetryWorkerClient {
  private readonly workerScriptPath: string;
  private readonly dataDir: string;
  private readonly onLog?: (msg: string) => void;
  private child: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuf = '';
  private nextId = 1;
  private readonly pending = new Map<number, PendingRpc>();
  private disposed = false;
  private runtimeInfo: WorkerNodeRuntime | null = null;
  private runtimeInfoPromise: Promise<WorkerNodeRuntime> | null = null;
  private inFlightPoll: Promise<StatusTelemetrySnapshot> | null = null;
  private inFlightPollKey = '';

  constructor(options: { extensionPath: string; dataDir: string; onLog?: (msg: string) => void }) {
    this.workerScriptPath = join(options.extensionPath, 'worker', 'telemetry-worker.mjs');
    this.dataDir = options.dataDir;
    this.onLog = options.onLog;
  }

  private async getRuntimeInfo(): Promise<WorkerNodeRuntime> {
    if (this.runtimeInfo) {
      return this.runtimeInfo;
    }
    if (!this.runtimeInfoPromise) {
      this.runtimeInfoPromise = resolveWorkerNodeRuntime()
        .then((info) => {
          this.runtimeInfo = info;
          return info;
        })
        .finally(() => {
          this.runtimeInfoPromise = null;
        });
    }
    return this.runtimeInfoPromise;
  }

  private async ensureWorker(): Promise<ChildProcessWithoutNullStreams> {
    if (this.disposed) {
      throw new Error('TelemetryWorkerClient is disposed');
    }
    if (this.child && this.child.exitCode === null && !this.child.killed) {
      return this.child;
    }

    const { command, useElectronRunAsNode } = await this.getRuntimeInfo();
    if (this.disposed) {
      throw new Error('TelemetryWorkerClient is disposed');
    }
    if (this.child && this.child.exitCode === null && !this.child.killed) {
      return this.child;
    }

    const args = ['--max-semi-space-size=4', this.workerScriptPath];
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      USAGE_MONITOR_DATA_DIR: this.dataDir,
      ...(useElectronRunAsNode ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
    };

    const child = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env,
    });
    this.child = child;
    this.stdoutBuf = '';

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      this.stdoutBuf += chunk;
      let nlIdx: number;
      while ((nlIdx = this.stdoutBuf.indexOf('\n')) >= 0) {
        const line = this.stdoutBuf.slice(0, nlIdx).trim();
        this.stdoutBuf = this.stdoutBuf.slice(nlIdx + 1);
        if (!line) {
          continue;
        }
        this.handleWorkerLine(line);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      const trimmed = chunk.trim();
      if (trimmed && this.onLog) {
        this.onLog(`[worker] ${trimmed}`);
      }
    });

    child.on('exit', (code, signal) => {
      if (this.child === child) {
        this.child = null;
      }
      this.rejectAllPending(
        new Error(`Telemetry worker exited (${code !== null ? `code ${code}` : `signal ${signal}`})`)
      );
    });

    child.on('error', (err) => {
      if (this.child === child) {
        this.child = null;
      }
      this.rejectAllPending(err instanceof Error ? err : new Error(String(err)));
    });

    return child;
  }

  private handleWorkerLine(line: string): void {
    let parsed: { id?: number; ok?: boolean; result?: StatusTelemetrySnapshot; error?: string };
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    if (typeof parsed?.id !== 'number') {
      return;
    }
    const entry = this.pending.get(parsed.id);
    if (!entry) {
      return;
    }
    this.pending.delete(parsed.id);
    clearTimeout(entry.timer);
    if (parsed.ok && parsed.result) {
      entry.resolve(parsed.result);
    } else {
      entry.reject(new Error(parsed.error || 'Unknown telemetry worker failure'));
    }
  }

  private rejectAllPending(err: Error): void {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }

  public async poll(params: PollRequestParams, timeoutMs = 15_000): Promise<StatusTelemetrySnapshot> {
    const dedupKey = buildPollDedupKey(params);
    if (!params.force && this.inFlightPoll && this.inFlightPollKey === dedupKey) {
      return this.inFlightPoll;
    }
    const promise = this.sendPollRpc(params, timeoutMs).finally(() => {
      if (this.inFlightPoll === promise) {
        this.inFlightPoll = null;
        this.inFlightPollKey = '';
      }
    });
    if (!params.force) {
      this.inFlightPoll = promise;
      this.inFlightPollKey = dedupKey;
    }
    return promise;
  }

  private async sendPollRpc(params: PollRequestParams, timeoutMs: number): Promise<StatusTelemetrySnapshot> {
    const child = await this.ensureWorker();
    return new Promise<StatusTelemetrySnapshot>((resolve, reject) => {
      if (this.disposed) {
        reject(new Error('TelemetryWorkerClient is disposed'));
        return;
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) {
          reject(new Error(`Telemetry poll timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);
      timer.unref?.();

      this.pending.set(id, { resolve, reject, timer });
      try {
        child.stdin.write(`${JSON.stringify({ id, method: 'poll', params })}\n`);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.inFlightPoll = null;
    this.inFlightPollKey = '';
    this.rejectAllPending(new Error('TelemetryWorkerClient disposed'));
    const child = this.child;
    this.child = null;
    if (!child) {
      return;
    }
    try {
      child.stdin.write(`${JSON.stringify({ method: 'shutdown' })}\n`);
      child.stdin.end();
    } catch {
      // Ignore broken pipe
    }
    const killTimer = setTimeout(() => {
      try {
        if (child.exitCode === null && !child.killed) {
          child.kill();
        }
      } catch {
        // Ignore
      }
    }, 1000);
    killTimer.unref?.();
  }
}
