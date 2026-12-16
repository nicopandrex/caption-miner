// Per-device state in this browser's localStorage: settings and watch
// history. Cards live on the server (see cards.ts).

import { useSyncExternalStore } from 'react';
import { DEFAULT_SETTINGS } from './defaults';
import type { HistoryItem, Settings } from './types';

function createStore<T>(key: string, initial: T, revive: (v: any) => T = (v) => v) {
  let value: T = initial;
  try {
    const raw = localStorage.getItem(key);
    if (raw) value = revive(JSON.parse(raw));
  } catch {
    /* corrupt or missing: start fresh */
  }
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T | ((prev: T) => T)) {
      value = typeof next === 'function' ? (next as (p: T) => T)(value) : next;
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (e) {
        console.error('Could not save', key, e);
      }
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export const settingsStore = createStore<Settings>('cm.settings', DEFAULT_SETTINGS, (v) => ({ ...DEFAULT_SETTINGS, ...v }));
export const historyStore = createStore<HistoryItem[]>('cm.history', []);

export const useSettings = () => useSyncExternalStore(settingsStore.subscribe, settingsStore.get);
export const useHistory = () => useSyncExternalStore(historyStore.subscribe, historyStore.get);

export const updateSettings = (patch: Partial<Settings>) => settingsStore.set((s) => ({ ...s, ...patch }));

export function rememberVideo(item: Omit<HistoryItem, 'updatedAt'>) {
  historyStore.set((h) => {
    const prev = h.find((x) => x.id === item.id);
    const merged: HistoryItem = {
      ...prev,
      ...item,
      // Don't blank out a known title with an empty one.
      title: item.title || prev?.title || '',
      channel: item.channel || prev?.channel || '',
      updatedAt: Date.now(),
    };
    return [merged, ...h.filter((x) => x.id !== item.id)].slice(0, 50);
  });
}
export const forgetVideo = (id: string) => historyStore.set((h) => h.filter((x) => x.id !== id));

