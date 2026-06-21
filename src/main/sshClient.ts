import { Client, type SFTPWrapper } from 'ssh2';
import fs from 'node:fs';
import path from 'node:path';
import type { CommandResult, ConnectRequest } from './types.js';
import { explainSshError } from './safeCommands.js';

type QueuedOperation<T> = () => Promise<T>;

export class SshClientManager {
  private client: Client | null = null;
  private connected = false;
  private current?: Omit<ConnectRequest, 'password'>;
  private queue: Promise<unknown> = Promise.resolve();

  isConnected(): boolean {
    return this.connected;
  }

  getCurrentConfig(): Omit<ConnectRequest, 'password'> | undefined {
    return this.current;
  }

  async connect(request: ConnectRequest): Promise<void> {
    this.disconnect();
    this.queue = Promise.resolve();

    await new Promise<void>((resolve, reject) => {
      const client = new Client();
      let settled = false;
      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          client.end();
          reject(new Error('SSH connection timeout. Проверьте IP, порт 22, сеть и firewall.'));
        }
      }, 12000);

      client
        .on('ready', () => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          this.client = client;
          this.connected = true;
          this.current = {
            host: request.host,
            port: request.port,
            username: request.username,
            minecraftPath: request.minecraftPath,
            serviceName: request.serviceName
          };
          resolve();
        })
        .on('error', (error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          this.connected = false;
          reject(explainSshError(error));
        })
        .on('close', () => {
          this.connected = false;
        })
        .connect({
          host: request.host,
          port: request.port,
          username: request.username,
          password: request.password,
          readyTimeout: 12000,
          keepaliveInterval: 10000,
          keepaliveCountMax: 3,
          tryKeyboard: true
        });
    });
  }

  disconnect(): void {
    if (this.client) {
      this.client.end();
    }
    this.client = null;
    this.connected = false;
    this.queue = Promise.resolve();
  }

  async exec(command: string, timeoutMs = 20000): Promise<CommandResult> {
    return this.enqueue(() => this.execInternal(command, undefined, timeoutMs));
  }

  async execWithInput(command: string, input: string, timeoutMs = 20000): Promise<CommandResult> {
    return this.enqueue(() => this.execInternal(command, input, timeoutMs));
  }

  private async enqueue<T>(operation: QueuedOperation<T>): Promise<T> {
    const run = this.queue.then(operation, operation);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private explainChannelOpenError(error: unknown, command?: string): Error {
    if (!(error instanceof Error)) return new Error(String(error));
    const text = error.message.toLowerCase();
    if (text.includes('channel open failure') || text.includes('open failed')) {
      return new Error([
        'SSH подключение установлено, но сервер отказал открыть session/exec channel.',
        'Обычно это бывает из-за лимита MaxSessions, зависших SSH-сессий или запрета session в sshd_config.',
        command ? `Команда не была выполнена: ${command}` : '',
        'Проверьте с Windows: ssh iad@192.168.0.116 "echo ok"',
        'Если обычный ssh тоже падает, на Ubuntu проверьте: sudo systemctl restart ssh && sudo journalctl -u ssh -n 80 --no-pager'
      ].filter(Boolean).join('\n'));
    }
    return explainSshError(error);
  }

  private async execInternal(command: string, input: string | undefined, timeoutMs: number): Promise<CommandResult> {
    const client = this.client;
    if (!client || !this.connected) {
      throw new Error('SSH не подключён. Откройте раздел “Подключение” и выполните вход.');
    }

    return new Promise<CommandResult>((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let finished = false;
      const timeout = setTimeout(() => {
        if (!finished) {
          finished = true;
          reject(new Error(`Команда не завершилась за ${Math.round(timeoutMs / 1000)} сек.: ${command}`));
        }
      }, timeoutMs);

      client.exec(command, { pty: false }, (error, stream) => {
        if (error) {
          clearTimeout(timeout);
          reject(this.explainChannelOpenError(error, command));
          return;
        }

        stream
          .on('close', (code: number | null) => {
            if (finished) return;
            finished = true;
            clearTimeout(timeout);
            resolve({ command, stdout, stderr, code });
          })
          .on('error', (streamError: Error) => {
            if (finished) return;
            finished = true;
            clearTimeout(timeout);
            reject(this.explainChannelOpenError(streamError, command));
          })
          .on('data', (data: Buffer) => {
            stdout += data.toString('utf8');
          });

        stream.stderr.on('data', (data: Buffer) => {
          stderr += data.toString('utf8');
        });

        if (typeof input === 'string') {
          stream.end(input, 'utf8');
        } else {
          stream.end();
        }
      });
    });
  }

  private async getSftp(): Promise<SFTPWrapper> {
    const client = this.client;
    if (!client || !this.connected) {
      throw new Error('SSH не подключён. Откройте раздел “Подключение” и выполните вход.');
    }

    return new Promise<SFTPWrapper>((resolve, reject) => {
      client.sftp((error, sftp) => {
        if (error) reject(this.explainChannelOpenError(error));
        else resolve(sftp);
      });
    });
  }

  async remoteExists(remotePath: string): Promise<boolean> {
    return this.enqueue(async () => {
      const sftp = await this.getSftp();
      return new Promise<boolean>((resolve, reject) => {
        sftp.stat(remotePath, (error) => {
          sftp.end();
          if (!error) resolve(true);
          else if ((error as NodeJS.ErrnoException).code === 'ENOENT') resolve(false);
          else reject(error);
        });
      });
    });
  }

  async ensureRemoteDirectory(remotePath: string): Promise<void> {
    return this.enqueue(async () => {
      const sftp = await this.getSftp();
      const parts = remotePath.split('/').filter(Boolean);
      let current = remotePath.startsWith('/') ? '/' : '';

      try {
        for (const part of parts) {
          current = path.posix.join(current, part);
          // eslint-disable-next-line no-await-in-loop
          await new Promise<void>((resolve, reject) => {
            sftp.stat(current, (statError) => {
              if (!statError) {
                resolve();
                return;
              }
              sftp.mkdir(current, { mode: 0o755 }, (mkdirError) => {
                if (!mkdirError || (mkdirError as NodeJS.ErrnoException).code === 'EEXIST') resolve();
                else reject(mkdirError);
              });
            });
          });
        }
      } finally {
        sftp.end();
      }
    });
  }

  async uploadFile(localPath: string, remotePath: string): Promise<void> {
    return this.enqueue(async () => {
      if (!fs.existsSync(localPath)) throw new Error('Локальный .jar файл не найден.');
      const sftp = await this.getSftp();
      await new Promise<void>((resolve, reject) => {
        sftp.fastPut(localPath, remotePath, (error) => {
          if (error) reject(error);
          else resolve();
        });
      }).finally(() => sftp.end());
    });
  }

  async chmod(remotePath: string, mode: number): Promise<void> {
    return this.enqueue(async () => {
      const sftp = await this.getSftp();
      await new Promise<void>((resolve, reject) => {
        sftp.chmod(remotePath, mode, (error) => {
          if (error) reject(error);
          else resolve();
        });
      }).finally(() => sftp.end());
    });
  }
}
