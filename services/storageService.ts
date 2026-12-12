import { SavedBento, SiteData, BlockType, BlockData, UserProfile } from '../types';
import { MAX_GRID_ROW, migrateBlocksToNewGrid } from './grid';

const STORAGE_KEY = 'openbento_bentos';
const ACTIVE_BENTO_KEY = 'openbento_active_bento';
const ASSETS_KEY = 'openbento_assets';
const INITIALIZED_KEY = 'openbento_initialized';
export const GRID_VERSION = 2;

// Asset type for uploaded images
export interface Asset {
  id: string;
  name: string;
  type: string; // 'image/png', 'image/jpeg', etc.
  data: string; // base64 data URL
  createdAt: number;
}

// Bento JSON format (for export/import)
export interface BentoJSON {
  id: string;
  name: string;
  version: string;
  profile: UserProfile;
  blocks: BlockData[];
  gridVersion?: number;
  exportedAt?: number;
}

// Generate unique ID
const generateId = (): string => {
  return `bento_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
};

// ============ BENTO STORAGE ============

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const assertFields = (obj: Record<string, unknown>, fields: string[], type: 'string' | 'boolean' | 'number') => {
  for (const field of fields) {
    const value = obj[field];
    if (value !== undefined && (typeof value !== type || (type === 'number' && !Number.isFinite(value)))) {
      throw new Error(`Invalid ${field}`);
    }
  }
};

const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

// Both file imports and the raw editor must validate the entire document before changing anything.
export const parseBentoJSON = (input: unknown): SiteData & { name?: string } => {
  if (!isObject(input) || !isObject(input.profile) || !Array.isArray(input.blocks)) {
    throw new Error('Expected a profile object and a blocks array.');
  }
  assertFields(input, ['name'], 'string');
  if (input.gridVersion !== undefined && !inRange(input.gridVersion, 1, GRID_VERSION)) {
    throw new Error('Unsupported grid version.');
  }
  const p = input.profile;
  assertFields(p, ['name', 'bio', 'avatarUrl', 'primaryColor', 'backgroundColor', 'backgroundImage'], 'string');
  assertFields(p, ['showBranding', 'showSocialInHeader', 'showFollowerCount'], 'boolean');
  if (p.theme !== undefined && p.theme !== 'light' && p.theme !== 'dark') throw new Error('Invalid theme.');
  if (p.backgroundBlur !== undefined && !inRange(p.backgroundBlur, 0, 20)) throw new Error('Invalid background blur.');
  if (p.avatarStyle !== undefined) {
    const style = p.avatarStyle;
    if (!isObject(style) || !['square', 'circle', 'rounded'].includes(String(style.shape))) {
      throw new Error('Invalid avatar style.');
    }
    assertFields(style, ['shape', 'borderColor'], 'string');
    assertFields(style, ['shadow', 'border'], 'boolean');
    assertFields(style, ['borderWidth'], 'number');
  }
  if (p.socialAccounts !== undefined) {
    if (!Array.isArray(p.socialAccounts)) throw new Error('Invalid social accounts.');
    for (const account of p.socialAccounts) {
      if (!isObject(account) || typeof account.platform !== 'string' || typeof account.handle !== 'string') {
        throw new Error('Invalid social account.');
      }
      // Older editors serialized failed number conversions as null.
      if (account.followerCount != null && !inRange(account.followerCount, 0, Number.MAX_SAFE_INTEGER)) {
        throw new Error('Invalid follower count.');
      }
    }
  }
  if (p.analytics !== undefined) {
    if (!isObject(p.analytics)) throw new Error('Invalid analytics settings.');
    assertFields(p.analytics, ['enabled'], 'boolean');
    assertFields(p.analytics, ['supabaseUrl', 'anonKey'], 'string');
  }

  const ids = new Set<string>();
  const blocks = input.blocks.map((block, index) => {
    if (!isObject(block) || !Object.values(BlockType).includes(block.type as BlockType) ||
        !inRange(block.colSpan, 1, 9) || !inRange(block.rowSpan, 1, 50) ||
        (block.gridColumn !== undefined && !inRange(block.gridColumn, 1, 9)) ||
        (block.gridRow !== undefined && !inRange(block.gridRow, 1, MAX_GRID_ROW))) {
      throw new Error(`Invalid type or layout for block ${index + 1}.`);
    }
    assertFields(block, ['id', 'title', 'content', 'subtext', 'imageUrl', 'color', 'customBackground',
      'textColor', 'channelId', 'youtubeVideoId', 'channelTitle', 'youtubeMode', 'subscriberCount',
      'socialPlatform', 'socialHandle'], 'string');
    assertFields(block, ['rotation', 'zIndex'], 'number');
    if (block.mediaPosition !== undefined) {
      const pos = block.mediaPosition;
      if (!isObject(pos) || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) throw new Error('Invalid media position.');
    }
    if (block.youtubeVideos !== undefined && (!Array.isArray(block.youtubeVideos) ||
        block.youtubeVideos.some(video => !isObject(video) || typeof video.id !== 'string' ||
          typeof video.title !== 'string' || typeof video.thumbnail !== 'string'))) {
      throw new Error('Invalid YouTube videos.');
    }
    const id = typeof block.id === 'string' && block.id && !ids.has(block.id) ? block.id : generateId();
    ids.add(id);
    return { ...block, id } as BlockData;
  });

  const profile = p as unknown as UserProfile;
  return {
    name: input.name as string | undefined,
    gridVersion: GRID_VERSION,
    profile: {
      ...profile,
      name: profile.name ?? 'My Bento',
      bio: profile.bio ?? '',
      avatarUrl: profile.avatarUrl ?? '',
      theme: profile.theme ?? 'light',
      primaryColor: profile.primaryColor ?? 'blue',
      showBranding: profile.showBranding ?? true,
      analytics: profile.analytics ?? { enabled: false, supabaseUrl: '' },
      socialAccounts: (profile.socialAccounts ?? []).map(account => {
        if (account.followerCount !== null) return account;
        const { followerCount: ignored, ...rest } = account;
        return rest;
      }),
    },
    // Raw settings and file imports must both migrate exactly once.
    blocks: input.gridVersion === 1 ? migrateBlocksToNewGrid(blocks) : blocks,
  };
};

// Do not turn unreadable storage into an empty collection during a write.
const readBentos = (): SavedBento[] => {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === null) return [];
  const items = JSON.parse(raw);
  if (!Array.isArray(items) || items.some(item => !isObject(item) || typeof item.id !== 'string' ||
      typeof item.name !== 'string' || !isObject(item.data) || !isObject(item.data.profile) ||
      !Array.isArray(item.data.blocks))) throw new Error('Invalid saved bentos.');
  return items;
};

export const getAllBentos = (): SavedBento[] => {
  try {
    return readBentos();
  } catch {
    return [];
  }
};

// Get a specific bento by ID
export const getBento = (id: string): SavedBento | null => {
  const bentos = getAllBentos();
  return bentos.find(b => b.id === id) || null;
};

// Save a bento (create or update)
export const saveBento = (bento: SavedBento): boolean => {
  try {
    const bentos = readBentos();
    const existingIndex = bentos.findIndex(b => b.id === bento.id);

    const updatedBento = {
      ...bento,
      updatedAt: Date.now()
    };

    if (existingIndex >= 0) {
      bentos[existingIndex] = updatedBento;
    } else {
      bentos.push(updatedBento);
    }

    localStorage.setItem(STORAGE_KEY, JSON.stringify(bentos));
    return true;
  } catch {
    return false;
  }
};

const saveAndActivate = (bento: SavedBento): SavedBento => {
  if (!saveBento(bento)) throw new Error('Could not save this bento. Check local storage access and available space.');
  setActiveBentoId(bento.id);
  return bento;
};

// Respect the Vite base path when hosted in a GitHub Pages subdirectory.
export const createBentoFromJSON = async (templatePath = `${import.meta.env.BASE_URL}bentos/default.json`): Promise<SavedBento> => {
  let template: unknown;
  try {
    const response = await fetch(templatePath);
    if (!response.ok) throw new Error('Failed to load template');
    template = await response.json();
  } catch {
    return createBento('My Bento');
  }
  return importBentoFromJSON(template);
};

// Create a new bento with default data
const newProject = (name: string): SavedBento => {
  const now = Date.now();
  const newBento: SavedBento = {
    id: generateId(),
    name: name || `Bento ${getAllBentos().length + 1}`,
    createdAt: now,
    updatedAt: now,
    data: {
      gridVersion: GRID_VERSION,
      profile: {
        name: name || 'My Bento',
        bio: 'Digital creator & developer.\nBuilding awesome things.',
        avatarUrl: '',
        theme: 'light' as const,
        primaryColor: 'blue',
        showBranding: true,
        analytics: { enabled: false, supabaseUrl: '' },
        socialAccounts: []
      },
      blocks: [
        {
          id: generateId(),
          type: BlockType.LINK,
          title: 'My Website',
          subtext: 'Visit my site',
          content: 'https://example.com',
          colSpan: 3,
          rowSpan: 3,
          gridColumn: 1,
          gridRow: 1,
          color: 'bg-gray-900',
          textColor: 'text-white'
        }
      ]
    }
  };

  return newBento;
};

export const createBento = (name: string): SavedBento => saveAndActivate(newProject(name));

const unchanged = (saved: SavedBento, expected: SavedBento): boolean =>
  saved.name === expected.name && JSON.stringify(saved.data) === JSON.stringify(expected.data);

// Never delete newer work based on an outdated dropdown. Replacing the last
// project and deleting its predecessor must succeed or fail as one write.
export const deleteBentoSnapshot = (expected: SavedBento): SavedBento[] | 'missing' | 'conflict' | 'error' => {
  try {
    const items = readBentos();
    const current = items.find(item => item.id === expected.id);
    if (!current) return 'missing';
    if (!unchanged(current, expected)) return 'conflict';
    const remaining = items.filter(item => item.id !== current.id);
    if (!remaining.length) remaining.push(newProject('My Bento'));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
    if (getActiveBentoId() === current.id) setActiveBentoId(remaining[0].id);
    return remaining;
  } catch {
    return 'error';
  }
};

// Delete a bento
export const deleteBento = (id: string): boolean => {
  try {
    const bentos = readBentos().filter(b => b.id !== id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bentos));

    if (getActiveBentoId() === id) {
      localStorage.removeItem(ACTIVE_BENTO_KEY);
    }
    return true;
  } catch {
    return false;
  }
};

// Get the currently active bento ID
export const getActiveBentoId = (): string | null => {
  try {
    return localStorage.getItem(ACTIVE_BENTO_KEY);
  } catch (e) {
    return null;
  }
};

// Set the active bento ID
export const setActiveBentoId = (id: string): void => {
  try {
    localStorage.setItem(ACTIVE_BENTO_KEY, id);
  } catch (e) {
    console.error('Failed to set active bento ID:', e);
  }
};

// Check if app has been initialized before
export const isInitialized = (): boolean => {
  try {
    return localStorage.getItem(INITIALIZED_KEY) === 'true';
  } catch {
    return false;
  }
};

// Mark app as initialized
export const setInitialized = (): void => {
  try {
    localStorage.setItem(INITIALIZED_KEY, 'true');
  } catch {
    // ignore
  }
};

// Get the active bento, or create from template if none exists
export const getOrCreateActiveBento = (): SavedBento => {
  const activeId = getActiveBentoId();

  if (activeId) {
    const bento = getBento(activeId);
    if (bento) return bento;
  }

  // Check if there are any bentos
  const bentos = getAllBentos();
  if (bentos.length > 0) {
    setActiveBentoId(bentos[0].id);
    return bentos[0];
  }

  // Create a new default bento (sync version for backward compatibility)
  return createBento('My First Bento');
};

// React StrictMode can start initialization twice before the template arrives.
let initialLoad: Promise<SavedBento> | undefined;
export const initializeApp = async (): Promise<SavedBento> => {
  const activeId = getActiveBentoId();

  if (activeId) {
    const bento = getBento(activeId);
    if (bento) return bento;
  }

  const bentos = getAllBentos();
  if (bentos.length > 0) {
    setActiveBentoId(bentos[0].id);
    return bentos[0];
  }

  // First time: load from default template
  initialLoad ??= createBentoFromJSON().finally(() => { initialLoad = undefined; });
  return initialLoad;
};

// Keep the read/check/write in one synchronous operation. A tab with an older
// snapshot must not silently overwrite a renamed, edited or deleted project.
// Comparing the actual content also works for saves in the same millisecond.
export const saveBentoEdits = (
  expected: SavedBento, data: SiteData, name: string,
): SavedBento | 'conflict' | 'error' => {
  try {
    const bentos = readBentos();
    const index = bentos.findIndex(item => item.id === expected.id);
    const current = bentos[index];
    if (!current || !unchanged(current, expected)) {
      return 'conflict';
    }
    const updated = { ...current, updatedAt: Date.now(), name, data };
    bentos[index] = updated;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bentos));
    return updated;
  } catch {
    return 'error';
  }
};

// Compatibility for callers without an editor snapshot.
export const updateBentoData = (id: string, data: SiteData, name?: string): boolean => {
  const bento = getBento(id);
  return !!bento && typeof saveBentoEdits(bento, data, name ?? bento.name) === 'object';
};

// ============ EXPORT / IMPORT ============

// Export a bento to JSON
export const exportBentoToJSON = (bento: SavedBento): BentoJSON => {
  return {
    id: bento.id,
    name: bento.name,
    version: '1.0',
    profile: bento.data.profile,
    blocks: bento.data.blocks,
    gridVersion: bento.data.gridVersion ?? GRID_VERSION,
    exportedAt: Date.now()
  };
};

// Download a bento as JSON file
export const downloadBentoJSON = (bento: SavedBento): void => {
  const json = exportBentoToJSON(bento);
  const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = `${bento.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

// Import a bento from JSON
export const importBentoFromJSON = (json: unknown): SavedBento => {
  const { name, profile, blocks, gridVersion } = parseBentoJSON(json);
  const now = Date.now();
  return saveAndActivate({
    id: generateId(),
    name: name || 'Imported Bento',
    createdAt: now,
    updatedAt: now,
    data: {
      gridVersion,
      profile,
      blocks: blocks.map(block => ({ ...block, id: generateId() })),
    },
  });
};

export const loadBentoFromFile = async (file: File, signal?: AbortSignal): Promise<SavedBento> => {
  signal?.throwIfAborted();
  const bytes = await file.arrayBuffer();
  signal?.throwIfAborted();
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error('Invalid UTF-8 JSON file.');
  }
  return importBentoFromJSON(json);
};

// ============ ASSETS STORAGE ============

// Get all assets
export const getAssets = (): Asset[] => {
  try {
    const stored = localStorage.getItem(ASSETS_KEY);
    if (!stored) return [];
    return JSON.parse(stored);
  } catch {
    return [];
  }
};

// Save assets
export const saveAssets = (assets: Asset[]): void => {
  try {
    localStorage.setItem(ASSETS_KEY, JSON.stringify(assets));
  } catch (e) {
    console.error('Failed to save assets:', e);
  }
};

// Add an asset (image uploaded by user)
export const addAsset = (name: string, type: string, data: string): Asset => {
  const asset: Asset = {
    id: `asset_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    name,
    type,
    data,
    createdAt: Date.now()
  };

  const assets = getAssets();
  assets.push(asset);
  saveAssets(assets);

  return asset;
};

// Remove an asset
export const removeAsset = (id: string): void => {
  const assets = getAssets().filter(a => a.id !== id);
  saveAssets(assets);
};

// Export assets to JSON
export const exportAssetsJSON = (): { version: string; lastUpdated: number; assets: Asset[] } => {
  return {
    version: '1.0',
    lastUpdated: Date.now(),
    assets: getAssets()
  };
};

// Download assets as JSON
export const downloadAssetsJSON = (): void => {
  const json = exportAssetsJSON();
  const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = 'assets.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

// Clear all data (reset)
export const clearAllData = (): void => {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(ACTIVE_BENTO_KEY);
    localStorage.removeItem(ASSETS_KEY);
    localStorage.removeItem(INITIALIZED_KEY);
  } catch {
    // ignore
  }
};
