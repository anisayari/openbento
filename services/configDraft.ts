import { parseBentoJSON } from './storageService';

// Blank clears an optional count. Invalid input must keep the previous count
// rather than becoming NaN (serialized to null) or a rounded integer.
export function parseFollowerCount(text: string): number | undefined | null {
  const value = text.trim();
  if (!value) return undefined;
  if (!/^(?:\d+|\d{1,3}(?:[ ,\u00a0\u202f]\d{3})+)$/.test(value)) return null;
  const count = Number(value.replace(/[ ,\u00a0\u202f]/g, ''));
  return Number.isSafeInteger(count) ? count : null;
}

// Settings tabs update the live profile immediately. Raw JSON is a separate
// draft until Apply, so preserve unrelated changes from the other tabs.
export function resolveConfigDraft(base: string, draft: string, current: string) {
  const edited = parseBentoJSON(JSON.parse(draft));
  if (base === current) return { config: edited, conflict: false };
  const previous = parseBentoJSON(JSON.parse(base));
  const live = parseBentoJSON(JSON.parse(current));
  let conflict = false;
  function merge<T>(prior: T, wanted: T, latest: T): T {
    const original = JSON.stringify(prior);
    const changed = JSON.stringify(wanted);
    if (changed === original) return latest;
    const saved = JSON.stringify(latest);
    if (saved !== original && saved !== changed) conflict = true;
    return wanted;
  }

  // Treat arrays as a unit. Merging their indices could attach someone's
  // image to another block after a reorder or deletion.
  const keys = Object.keys({ ...previous.profile, ...live.profile, ...edited.profile }) as (keyof typeof live.profile)[];
  const profile = Object.fromEntries(keys.map(key =>
    [key, merge(previous.profile[key], edited.profile[key], live.profile[key])]));
  const config = parseBentoJSON({
    name: merge(previous.name, edited.name ?? previous.name, live.name),
    profile,
    blocks: merge(previous.blocks, edited.blocks, live.blocks),
    gridVersion: edited.gridVersion,
  });
  return { config, conflict };
}
