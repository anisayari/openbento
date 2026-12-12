import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext, Script } from 'node:vm';
import JSZip from 'jszip';
import { BlockType, type SiteData } from '../types';
import {
  byPosition, ensureBlocksHavePositions, getOccupiedCells, migrateBlocksToNewGrid, reflowGrid, resolveOverlaps,
} from '../services/grid';
import { applyMediaPatch, changeChannel } from '../services/editorChanges';
import { parseFollowerCount, resolveConfigDraft } from '../services/configDraft';
import { avatarSource, AVATAR_PLACEHOLDER } from '../constants';
import { isPublicKey, projectRefFromUrl } from '../services/analytics';
import { analyticsQuery, EVENT_LIMIT, parseAnalyticsRows } from '../services/analyticsQuery';
import { buildSiteArchive, generatePreviewSrcDoc } from '../services/exportService';
import {
  createBento, deleteBentoSnapshot, loadBentoFromFile, exportBentoToJSON, getActiveBentoId, getAllBentos, getBento,
  importBentoFromJSON, initializeApp, parseBentoJSON, updateBentoData, saveBentoEdits, deleteBento,
} from '../services/storageService';

function mockStorage() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  return storage;
}

function example(): SiteData {
  return {
    gridVersion: 2,
    profile: {
      name: 'Élodie / "Studio"',
      bio: 'A & B\nDesign',
      avatarUrl: 'data:image/jpeg;base64,/9j/2Q==',
      avatarStyle: { shape: 'circle', border: false, shadow: false, borderWidth: 0 },
      theme: 'dark', primaryColor: 'blue', showBranding: false,
      showSocialInHeader: true, showFollowerCount: false,
      socialAccounts: [{ platform: 'github', handle: 'example', followerCount: 123 }],
      backgroundImage: 'data:image/webp;base64,UklGRg==', backgroundBlur: 0, backgroundColor: '#fdfdfd',
      analytics: { enabled: false, supabaseUrl: 'https://example.supabase.co', anonKey: 'disabled-key' },
    },
    blocks: [{ id: 'media/one', type: BlockType.MEDIA, imageUrl: 'data:image/jpeg;base64,/9j/2Q==', colSpan: 3, rowSpan: 2 }],
  };
}

test('backups restore the full profile while assigning independent IDs', () => {
  mockStorage();
  const data = example();
  const original = createBento('Original');
  assert.equal(updateBentoData(original.id, data, 'Renamed'), true);
  const backup = exportBentoToJSON(getBento(original.id)!);
  const restored = importBentoFromJSON(backup);
  assert.notEqual(restored.id, original.id);
  assert.notEqual(restored.data.blocks[0].id, backup.blocks[0].id);
  assert.equal(restored.name, 'Renamed');
  assert.deepEqual(restored.data.profile, data.profile);
  assert.equal(getActiveBentoId(), restored.id);
  assert.equal(getAllBentos().length, 2);
});

test('bad files, storage corruption and quota errors preserve the current bento', () => {
  const storage = mockStorage();
  const original = createBento('Original');
  const data = example();
  for (const invalid of [null, {}, { ...data, profile: { socialAccounts: {} } },
    { ...data, blocks: [{ ...data.blocks[0], rowSpan: -1 }] },
    { ...data, blocks: [{ ...data.blocks[0], mediaPosition: { x: 0, y: '50' } }] }]) {
    assert.throws(() => importBentoFromJSON(invalid));
  }
  assert.equal(getAllBentos().length, 1);
  storage.setItem('openbento_bentos', '{broken');
  assert.throws(() => importBentoFromJSON(data), /storage/);
  assert.equal(storage.getItem('openbento_bentos'), '{broken');
  storage.setItem('openbento_bentos', JSON.stringify([original]));
  storage.setItem = () => { throw new Error('QuotaExceeded'); };
  assert.throws(() => importBentoFromJSON(data), /storage/);
  assert.equal(updateBentoData(original.id, data), false);
  assert.equal(getActiveBentoId(), original.id);
  assert.deepEqual(getBento(original.id), original);
});

test('an older tab can save a copy without replacing an edited or deleted bento', t => {
  mockStorage();
  t.mock.method(Date, 'now', () => 123456);
  const original = createBento('Original');
  const stale = getBento(original.id)!;
  const draft = example();
  const updated = saveBentoEdits(original, draft, original.name);
  assert.equal(typeof updated, 'object');
  if (typeof updated === 'string') throw new Error('Expected successful edit');
  assert.equal(updated.updatedAt, stale.updatedAt);
  assert.equal(saveBentoEdits(stale, stale.data, 'Stale'), 'conflict');
  assert.deepEqual(getBento(original.id), updated);
  const copy = importBentoFromJSON({ ...stale.data, name: 'Recovered' });
  assert.equal(getAllBentos().length, 2);
  assert.deepEqual(getBento(copy.id)?.data.profile, stale.data.profile);
  assert.equal(deleteBento(original.id), true);
  assert.equal(saveBentoEdits(updated, draft, original.name), 'conflict');
  assert.equal(getBento(original.id), null);
  assert.deepEqual(getBento(copy.id), copy);
});

test('quota failures can be retried, and edits to other projects do not conflict', () => {
  const storage = mockStorage();
  const original = createBento('Original');
  const other = createBento('Other');
  const draft = example();
  const write = storage.setItem;
  storage.setItem = () => { throw new Error('QuotaExceeded'); };
  assert.equal(saveBentoEdits(original, draft, 'Retry'), 'error');
  storage.setItem = write;
  assert.equal(updateBentoData(other.id, draft, 'Updated elsewhere'), true);
  const updated = saveBentoEdits(original, draft, 'Retry');
  assert.deepEqual(getBento(original.id), updated);
  assert.deepEqual(getBento(original.id)?.data, draft);
  assert.equal(getBento(other.id)?.name, 'Updated elsewhere');
  assert.equal(saveBentoEdits(other, draft, 'Stale rename'), 'conflict');
});

test('full-width and overlapping blocks find distinct slots beyond row 200', () => {
  const blocks = Array.from({ length: 7 }, (_, index) => ({
    id: 'block-' + index, type: BlockType.TEXT, colSpan: 9, rowSpan: 50,
  }));
  const placed = ensureBlocksHavePositions(blocks);
  const collided = blocks.map(block => ({ ...block, gridColumn: 1, gridRow: 1 }));
  for (const result of [placed, resolveOverlaps(collided), reflowGrid(placed)]) {
    assert.deepEqual(result.map(b => b.gridRow), [1, 51, 101, 151, 201, 251, 301]);
    assert.equal(getOccupiedCells(result).size, 7 * 9 * 50);
    assert.deepEqual(result.map(b => b.id), blocks.map(b => b.id));
  }
  assert.equal(ensureBlocksHavePositions(placed), placed);
});

test('legacy positions migrate once and sparse mobile sorting leaves desktop coordinates intact', () => {
  const block = { id: 'a', type: BlockType.LINK, colSpan: 1, rowSpan: 1, gridColumn: 2, gridRow: 3 };
  const migrated = migrateBlocksToNewGrid([block]);
  assert.deepEqual(migrated, [{ ...block, colSpan: 3, rowSpan: 3, gridColumn: 4, gridRow: 7 }]);
  const sparse = [...migrated, { ...block, id: 'end', gridRow: 10000 }, { ...block, id: 'start' }];
  const ordered = [...sparse].sort(byPosition);
  assert.deepEqual(ordered.map(b => b.id), ['start', 'a', 'end']);
  assert.deepEqual(sparse.map(b => b.gridRow), [7, 10000, 3]);
  assert.equal(getOccupiedCells(sparse).size, 11);
});

test('a project without a photo needs no third-party avatar, including old backups', () => {
  mockStorage();
  const original = createBento('🎨 Art');
  assert.equal(avatarSource(original.data.profile.avatarUrl), '');
  const previous = { ...original.data, profile: { ...original.data.profile, avatarUrl: AVATAR_PLACEHOLDER } };
  assert.equal(avatarSource(previous.profile.avatarUrl), '');
  assert.equal(avatarSource('https://example.test/me.png'), 'https://example.test/me.png');
  for (const data of [original.data, previous]) {
    const html = generatePreviewSrcDoc(data);
    assert.ok(!html.includes(AVATAR_PLACEHOLDER));
    assert.match(html, /class="avatar-placeholder"[^>]*>🎨<\/span>/);
  }
});

test('concurrent first loads share a single template at the configured Vite base path', async t => {
  mockStorage();
  const fetchTemplate = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, '/openbento/bentos/default.json');
    return new Response(readFileSync('public/bentos/default.json'));
  });
  const [first, second] = await Promise.all([initializeApp(), initializeApp()]);
  assert.equal(fetchTemplate.mock.callCount(), 1);
  assert.equal(first.id, second.id);
  assert.equal(getAllBentos().length, 1);
  assert.equal(first.data.blocks.length, JSON.parse(readFileSync('public/bentos/default.json', 'utf8')).blocks.length);
});

test('every deployment archive unzips, uses MIME-correct unique files and omits editor data', async () => {
  const targets = {
    'github-pages': '.github/workflows/deploy.yml', docker: 'Dockerfile', vercel: 'vercel.json',
    heroku: 'server.js', vps: 'nginx.conf', netlify: 'netlify.toml',
  } as const;
  const data = example();
  data.blocks.push({ ...data.blocks[0], id: '../../nested', imageUrl: 'data:image/gif;base64,R0lGOA==' });
  for (const deploymentTarget of Object.keys(targets) as (keyof typeof targets)[]) {
    const { zip, filename } = buildSiteArchive(data, { deploymentTarget });
    assert.equal(filename, `elodie-studio-bento-${deploymentTarget}.zip`);
    assert.ok(zip.file(targets[deploymentTarget]));
    const archive = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }), { checkCRC32: true });
    const text = (name: string) => archive.file(name)!.async('string');
    const files = Object.keys(archive.files);
    assert.deepEqual(files.filter(name => /^assets\/.+/.test(name)), ['assets/avatar.jpg', 'assets/background.webp', 'assets/block-2.gif']);
    assert.equal(await archive.file('assets/avatar.jpg')!.async('base64'), '/9j/2Q==');
    assert.match(await text('styles.css'), /assets\/background.webp/);
    const html = await text('index.html');
    assert.equal(html.split('assets/avatar.jpg').length - 1, 2);
    assert.match(html, /assets\/block-2.gif/);
    assert.equal(archive.file('data.json'), null);
    assert.doesNotMatch(html + await text('app.js') + await text('DEPLOY.md'), /disabled-key|example\.supabase\.co/);
    new Script(await text('app.js'));
    if (deploymentTarget === 'heroku') {
      assert.equal(JSON.parse(await text('package.json')).name, 'elodie-studio-bento');
      const check = spawnSync(process.execPath, ['--input-type=module', '--check'], {
        input: await text('server.js'), encoding: 'utf8',
      });
      assert.equal(check.status, 0, check.stderr);
    }
  }
});

test('preview encodes text, constrains styles and links, and uses cached video URLs offline', () => {
  const data = example();
  data.profile.name = '<Artist & Designer>';
  data.profile.backgroundColor = 'red; invalid: value';
  data.profile.analytics = { enabled: true, supabaseUrl: 'https://example.supabase.co', anonKey: 'sb_publishable_sample' };
  const channelId = 'UC' + 'a'.repeat(22);
  const video = { id: 'A_b12345678', title: 'Studio & craft', thumbnail: '' };
  data.blocks = [
    { ...data.blocks[0], type: BlockType.LINK, content: 'example.org/contact', customBackground: '#abc' },
    { ...data.blocks[0], type: BlockType.LINK, content: 'file:///local', customBackground: 'blue; invalid: value' },
    { ...data.blocks[0], type: BlockType.SOCIAL, channelId, youtubeVideoId: video.id },
    { ...data.blocks[0], type: BlockType.SOCIAL, channelId, youtubeMode: 'grid', youtubeVideos: [video] },
  ];
  const preview = generatePreviewSrcDoc(parseBentoJSON(data));
  assert.match(preview, /&lt;Artist &amp; Designer&gt;/);
  assert.match(preview, /href="https:\/\/example.org\/contact"/);
  assert.equal(preview.split(`href="https://www.youtube.com/watch?v=${video.id}"`).length - 1, 2);
  assert.doesNotMatch(preview, /file:\/+local|invalid: value|sb_publishable_sample|Loading\.\.\./);
  assert.match(preview, /prefers-reduced-motion/);
});

test('only public keys and HTTPS project origins may be included in an export', () => {
  const key = (role: string) => `abc.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.xyz`;
  assert.equal(isPublicKey(key('anon')), true);
  assert.equal(isPublicKey(key('service_role')), false);
  assert.equal(isPublicKey('sb_secret_sample'), false);
  assert.equal(projectRefFromUrl('https://example.supabase.co/'), 'example');
  assert.equal(projectRefFromUrl('http://example.supabase.co/'), null);
  const data = example();
  data.profile.analytics = { enabled: true, anonKey: 'sb_secret_sample', supabaseUrl: 'https://example.supabase.co' };
  assert.throws(() => buildSiteArchive(data, { siteId: 'site-a' }), /public key/);
});

test('dashboard rejects invalid periods and reports when its newest events are truncated', () => {
  for (const id of ['', undefined, ' ', 'a'.repeat(129)]) assert.equal(analyticsQuery(id, 7), null);
  for (const days of [0, -1, 366, 1.5, '7days', null]) assert.equal(analyticsQuery('site-a', days), null);
  assert.match(analyticsQuery('site-a', 365)!, /site_id = 'site-a'.*365 days/);
  const record = { block_title: 'A | B\nC', engaged: false, referrer: null, duration_seconds: 0 };
  const line = JSON.stringify(record) + '\n';
  assert.deepEqual(parseAnalyticsRows(line), { events: [record], count: 1, truncated: false });
  const result = parseAnalyticsRows(line.repeat(EVENT_LIMIT + 1));
  assert.equal(result.count, EVENT_LIMIT);
  assert.equal(result.truncated, true);
});

test('tracking deduplicates session end and skips offline files, even without storage', async () => {
  const data = example();
  data.profile.analytics = { enabled: true, anonKey: 'sb_publishable_sample', supabaseUrl: 'https://example.supabase.co' };
  const { zip } = buildSiteArchive(data, { siteId: 'site-a' });
  const app = await zip.file('app.js')!.async('string');
  for (const protocol of ['https:', 'file:']) {
    const listeners = new Map<string, () => void>();
    const addEventListener = (name: string, cb: () => void) => listeners.set(name, cb);
    const payloads: { event_type: string; page_url: string }[] = [];
    const location = new URL(`${protocol}//example.org/bento/?private=yes#internal`);
    runInNewContext(app, {
      document: { visibilityState: 'hidden', querySelectorAll: () => [], addEventListener },
      window: { matchMedia: () => ({ matches: true }), addEventListener, location },
      location, navigator: { onLine: false }, URL, URLSearchParams,
      fetch: async (_url: string, options: RequestInit) => { payloads.push(JSON.parse(String(options.body))); },
    });
    listeners.get('DOMContentLoaded')!();
    listeners.get('visibilitychange')?.();
    listeners.get('pagehide')?.();
    assert.deepEqual(payloads.map(p => p.event_type), protocol === 'file:' ? [] : ['page_view', 'session_end']);
    if (payloads.length) assert.equal(payloads[0].page_url, 'https://example.org/bento/');
  }
});

test('late media reads preserve newer text, geometry, image choices and other blocks', () => {
  const block = example().blocks[0];
  const other = { ...block, id: 'other' };
  const current = { ...block, title: 'Edited title', gridRow: 8 };
  const updated = applyMediaPatch([other, current], block, { imageUrl: 'new.png' });
  assert.equal(updated[0], other);
  assert.deepEqual(updated[1], { ...current, imageUrl: 'new.png' });
  assert.equal(applyMediaPatch(updated, block, { imageUrl: 'older.png' }), updated);
  assert.deepEqual(applyMediaPatch([other], block, { imageUrl: 'late.png' }), [other]);
  const feed = { ...block, type: BlockType.SOCIAL, channelId: 'original', title: 'Channel' };
  const newChannel = [{ ...feed, channelId: 'other' }];
  assert.equal(applyMediaPatch(newChannel, feed, { youtubeVideoId: 'old' }), newChannel);
  assert.deepEqual(applyMediaPatch([{ ...feed, title: 'Custom' }], feed, { title: 'Fetched', youtubeVideoId: 'clip' }),
    [{ ...feed, title: 'Custom', youtubeVideoId: 'clip' }]);
});

test('deleting from a stale dropdown cannot erase changes made in another tab', t => {
  mockStorage();
  t.mock.method(Date, 'now', () => 123456);
  const old = createBento('Original');
  const updated = saveBentoEdits(old, example(), old.name);
  assert.equal(deleteBentoSnapshot(old), 'conflict');
  assert.deepEqual(getBento(old.id), updated);
  assert.equal(getActiveBentoId(), old.id);
  if (typeof updated === 'string') throw new Error('Expected successful edit');
  const others = deleteBentoSnapshot(updated);
  assert.equal(others.length, 1);
  if (typeof others === 'string') throw new Error('Expected a replacement');
  assert.notEqual(others[0].id, old.id);
  assert.equal(getActiveBentoId(), others[0].id);
  assert.equal(deleteBentoSnapshot(updated), 'missing');
  assert.deepEqual(getAllBentos(), others);
});

test('replacing the last bento during deletion is a single all-or-nothing collection write', () => {
  const storage = mockStorage();
  const original = createBento('Original');
  const previous = getBento(original.id);
  const set = storage.setItem;
  let writes = 0;
  storage.setItem = (key, value) => {
    if (key === 'openbento_bentos') {
      writes++;
      const entries = JSON.parse(value);
      assert.equal(entries.length, 1);
      assert.notEqual(entries[0].id, original.id);
      throw new Error('No more storage');
    }
    set(key, value);
  };
  assert.equal(deleteBentoSnapshot(original), 'error');
  assert.equal(writes, 1);
  assert.equal(getActiveBentoId(), original.id);
  assert.deepEqual(getAllBentos(), [previous]);
});

test('an aborted file import never creates a project or changes the active ID', async () => {
  mockStorage();
  const original = createBento('Original');
  const request = new AbortController();
  const file = { arrayBuffer: async () => {
    request.abort();
    return new TextEncoder().encode(JSON.stringify(example())).buffer;
  } } as File;
  await assert.rejects(loadBentoFromFile(file, request.signal), { name: 'AbortError' });
  assert.equal(getAllBentos().length, 1);
  assert.equal(getActiveBentoId(), original.id);
});

test('changing a channel removes only the former feed details and keeps custom text', () => {
  const old = {
    ...example().blocks[0], type: BlockType.SOCIAL, channelId: 'old', channelTitle: 'Channel',
    youtubeVideoId: 'video', youtubeVideos: [{ id: 'video', title: 'Latest', thumbnail: 'photo' }],
    title: 'Channel', content: 'https://www.youtube.com/watch?v=video', subtext: 'Latest',
  };
  assert.equal(changeChannel(old, 'old'), old);
  const cleared = changeChannel(old, '');
  assert.equal(cleared.channelId, '');
  assert.equal(cleared.youtubeVideos, undefined);
  assert.equal(cleared.youtubeVideoId, undefined);
  assert.equal(cleared.title, 'YouTube');
  assert.equal(cleared.content, '');
  assert.equal(cleared.subtext, '');
  const custom = changeChannel({ ...old, title: 'My title', subtext: 'Description', content: 'My URL' }, 'other');
  assert.equal(custom.title, 'My title');
  assert.equal(custom.subtext, 'Description');
  assert.equal(custom.content, 'My URL');
});

test('legacy tall blocks migrate once through file import, raw settings and re-export', async () => {
  mockStorage();
  const original = {
    ...example(), name: 'Café 漢字', gridVersion: 1,
    blocks: [{ id: 'legacy', type: BlockType.TEXT, gridColumn: 2, gridRow: 3, colSpan: 1, rowSpan: 5 }],
  };
  const expected = { ...original.blocks[0], gridColumn: 4, gridRow: 7, colSpan: 3, rowSpan: 15 };
  const file = new File(['\ufeff' + JSON.stringify(original)], 'old.json');
  const opened = await loadBentoFromFile(file);
  assert.equal(opened.name, original.name);
  assert.equal(opened.data.gridVersion, 2);
  assert.deepEqual({ ...opened.data.blocks[0], id: 'legacy' }, expected);
  const reopened = importBentoFromJSON(exportBentoToJSON(opened));
  assert.deepEqual({ ...reopened.data.blocks[0], id: 'legacy' }, expected);
  assert.deepEqual(parseBentoJSON({ ...original, gridVersion: 2 }).blocks, original.blocks);
  const raw = JSON.stringify(example());
  assert.deepEqual(resolveConfigDraft(raw, JSON.stringify(original), raw).config.blocks, [expected]);
});

test('invalid UTF-8 cannot silently replace profile text or switch the active project', async () => {
  mockStorage();
  const current = createBento('Original');
  const bad = new File(['{"name":"', new Uint8Array([0xff]), '","profile":{},"blocks":[]}'], 'bad.json');
  await assert.rejects(loadBentoFromFile(bad), /UTF-8/);
  assert.equal(getActiveBentoId(), current.id);
  assert.deepEqual(getAllBentos().map(bento => bento.id), [current.id]);
});

test('a pasted follower count stays exact, with distinct zero, empty and invalid values', () => {
  assert.equal(parseFollowerCount('0'), 0);
  assert.equal(parseFollowerCount('  '), undefined);
  for (const count of ['1,234,567', '1 234 567', '1\u202f234\u202f567', '1234567']) {
    assert.equal(parseFollowerCount(count), 1234567);
  }
  assert.equal(parseFollowerCount('9007199254740991'), Number.MAX_SAFE_INTEGER);
  for (const count of ['abc', '1.2k', '1e5', '-10', '1,2', '9007199254740993']) {
    assert.equal(parseFollowerCount(count), null);
  }
});

test('backups containing a legacy null follower count remain recoverable without mutating them', () => {
  mockStorage();
  const data = example();
  const account = data.profile.socialAccounts![0];
  const copy = (followerCount: unknown) => ({
    ...data, profile: { ...data.profile, socialAccounts: [{ ...account, followerCount }] },
  });
  const old = copy(null);
  const restored = importBentoFromJSON(old);
  assert.deepEqual(restored.data.profile.socialAccounts, [{ platform: account.platform, handle: account.handle }]);
  assert.equal(old.profile.socialAccounts[0].followerCount, null);
  const next = importBentoFromJSON(exportBentoToJSON(restored));
  assert.deepEqual(next.data.profile, restored.data.profile);
  assert.equal(parseBentoJSON(copy(0)).profile.socialAccounts![0].followerCount, 0);
  for (const bad of ['abc', -1, 0.1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => importBentoFromJSON(copy(bad)), /follower count/);
  }
  assert.equal(getActiveBentoId(), next.id);
});

test('unapplied JSON can merge independent changes to the live profile and project', () => {
  const initial = { ...example(), name: 'Initial' };
  const live = structuredClone(initial);
  live.name = 'Renamed';
  live.profile.avatarUrl = 'local.png';
  live.blocks[0].title = 'New block title';
  const typed = structuredClone(initial);
  typed.profile.bio = 'Été';
  const { config, conflict } = resolveConfigDraft(
    JSON.stringify(initial), JSON.stringify(typed), JSON.stringify(live),
  );
  assert.equal(conflict, false);
  assert.deepEqual(config, { ...live, profile: { ...live.profile, bio: 'Été' } });
  assert.equal(initial.profile.bio, 'A & B\nDesign');
});

test('conflicting JSON fields and reordered blocks require review and never combine array indices', () => {
  const initial = example();
  const typed = structuredClone(initial);
  typed.profile.bio = 'JSON';
  typed.blocks[0].imageUrl = 'local.png';
  const live = structuredClone(initial);
  live.profile.name = 'Live name';
  live.profile.bio = 'Newer bio';
  live.blocks.unshift({ ...live.blocks[0], id: 'newer', title: 'Added before the edited block' });
  const result = resolveConfigDraft(JSON.stringify(initial), JSON.stringify(typed), JSON.stringify(live));
  assert.equal(result.conflict, true);
  assert.equal(result.config.profile.name, 'Live name');
  assert.equal(result.config.profile.bio, 'JSON');
  assert.deepEqual(result.config.blocks, typed.blocks);
  assert.equal(live.blocks[0].id, 'newer');
  assert.throws(() => resolveConfigDraft(JSON.stringify(initial), '{partial', JSON.stringify(live)));
});
