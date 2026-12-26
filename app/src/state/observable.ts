/** 极小可观察对象 + hook，不引状态库（技术方案 §2：手写轻量 store） */
import { useEffect, useState } from 'preact/hooks';

export interface Observable<T> {
  get(): T;
  set(next: T): void;
  update(fn: (current: T) => T): void;
  subscribe(fn: (value: T) => void): () => void;
}

export function observable<T>(initial: T): Observable<T> {
  let value = initial;
  const listeners = new Set<(v: T) => void>();
  return {
    get: () => value,
    set(next) {
      value = next;
      for (const fn of listeners) fn(value);
    },
    update(fn) {
      this.set(fn(value));
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export function useObservable<T>(obs: Observable<T>): T {
  const [value, setValue] = useState(obs.get);
  useEffect(() => obs.subscribe(setValue), [obs]);
  return value;
}
