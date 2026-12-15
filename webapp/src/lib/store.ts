// Everything the app keeps lives in this phone's localStorage: settings,
// mined cards and watch history. No account, no database. Settings → Backup
// exports it all as JSON.

import { useSyncExternalStore } from 'react';
import { DEFAULT_SETTINGS } from './defaults';
import type { Card, HistoryItem, Settings } from './types';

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
export const cardsStore = createStore<Card[]>('cm.cards', []);
export const historyStore = createStore<HistoryItem[]>('cm.history', []);

export const useSettings = () => useSyncExternalStore(settingsStore.subscribe, settingsStore.get);
export const useCards = () => useSyncExternalStore(cardsStore.subscribe, cardsStore.get);
export const useHistory = () => useSyncExternalStore(historyStore.subscribe, historyStore.get);

export const updateSettings = (patch: Partial<Settings>) => settingsStore.set((s) => ({ ...s, ...patch }));

export function addCard(card: Card) {
  cardsStore.set((cs) => [card, ...cs]);
}
export function updateCard(id: string, patch: Partial<Card>) {
  cardsStore.set((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
}
export function deleteCard(id: string) {
  cardsStore.set((cs) => cs.filter((c) => c.id !== id));
}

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

export function backup(): string {
  return JSON.stringify(
    { version: 1, exportedAt: new Date().toISOString(), settings: settingsStore.get(), cards: cardsStore.get(), history: historyStore.get() },
    null,
    1,
  );
}

export function restore(json: string): number {
  const data = JSON.parse(json);
  if (!Array.isArray(data.cards)) throw new Error('Not a Caption Miner backup');
  // Merge cards by id so restoring never drops cards made since the backup.
  const have = new Set(cardsStore.get().map((c) => c.id));
  const added = (data.cards as Card[]).filter((c) => !have.has(c.id));
  cardsStore.set((cs) => [...cs, ...added].sort((a, b) => b.createdAt - a.createdAt));
  if (data.settings) settingsStore.set({ ...DEFAULT_SETTINGS, ...data.settings });
  if (Array.isArray(data.history) && !historyStore.get().length) historyStore.set(data.history);
  return added.length;
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
