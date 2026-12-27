import { Capacitor } from '@capacitor/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';

/**
 * API Key 存放：原生走 KeyStore 背书的安全存储，绝不进 SQLite / 备份 / 日志 / 设置明文。
 * Web 只放内存（刷新即失），且不发请求——浏览器不是目标平台。
 */
export interface AiKeyStore {
  read(): Promise<string | null>;
  write(key: string): Promise<void>;
  clear(): Promise<void>;
  /** true = 落在 Keystore；false = 仅内存（Web） */
  persistent: boolean;
}

const STORAGE_KEY = 'nutriledger.ai.key';

export function createKeyStore(): AiKeyStore {
  if (!Capacitor.isNativePlatform()) {
    let memory: string | null = null;
    return {
      persistent: false,
      async read() {
        return memory;
      },
      async write(key: string) {
        memory = key;
      },
      async clear() {
        memory = null;
      },
    };
  }

  return {
    persistent: true,
    async read() {
      try {
        const value = await SecureStorage.get(STORAGE_KEY);
        return typeof value === 'string' && value.length > 0 ? value : null;
      } catch {
        return null;
      }
    },
    async write(key: string) {
      if (!key) throw new Error('Key 不能为空');
      await SecureStorage.set(STORAGE_KEY, key);
    },
    async clear() {
      try {
        await SecureStorage.remove(STORAGE_KEY);
      } catch {
        // 没有也算清掉
      }
    },
  };
}
