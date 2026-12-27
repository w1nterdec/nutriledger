import { Capacitor } from '@capacitor/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';

export interface AiKeyStore {
  read(): Promise<string | null>;
  write(key: string): Promise<void>;
  clear(): Promise<void>;

  persistent: boolean;
}

const STORAGE_KEY = 'nutriledger.ai.key';

let webMemoryKey: string | null = null;

export function createKeyStore(): AiKeyStore {
  if (!Capacitor.isNativePlatform()) {
    return {
      persistent: false,
      async read() {
        return webMemoryKey;
      },
      async write(key: string) {
        webMemoryKey = key;
      },
      async clear() {
        webMemoryKey = null;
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

      }
    },
  };
}
