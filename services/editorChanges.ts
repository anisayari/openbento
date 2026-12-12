import type { BlockData } from '../types';

export type MediaPatch = Partial<Pick<BlockData,
  'imageUrl' | 'youtubeVideoId' | 'youtubeVideos' | 'content' | 'title' | 'subtext' | 'channelTitle'>>;

// File reads and feed requests complete after the editor can accept more input.
// Only write fields that still match this request's original block.
export function applyMediaPatch(blocks: BlockData[], original: BlockData, patch: MediaPatch): BlockData[] {
  const index = blocks.findIndex(block => block.id === original.id);
  const current = blocks[index];
  if (!current || current.type !== original.type || current.channelId !== original.channelId) return blocks;
  const updated = { ...current };
  let changed = false;
  for (const field of Object.keys(patch) as Array<keyof MediaPatch>) {
    if (current[field] === original[field] && current[field] !== patch[field]) {
      Object.assign(updated, { [field]: patch[field] });
      changed = true;
    }
  }
  if (!changed) return blocks;
  const result = blocks.slice();
  result[index] = updated;
  return result;
}

export function changeChannel(block: BlockData, channelId: string): BlockData {
  if (block.channelId === channelId) return block;
  // Do not publish the old channel's cached videos with a newly entered ID.
  return {
    ...block,
    channelId,
    content: block.youtubeVideoId && block.content === `https://www.youtube.com/watch?v=${block.youtubeVideoId}`
      ? '' : block.content,
    title: block.title === block.channelTitle ? 'YouTube' : block.title,
    subtext: block.subtext === block.youtubeVideos?.[0]?.title ? '' : block.subtext,
    channelTitle: undefined,
    youtubeVideoId: undefined,
    youtubeVideos: undefined,
  };
}

export async function readChannelFeed(channelId: string, signal: AbortSignal) {
  const rss = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const response = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(rss)}`, { signal });
  if (!response.ok) throw new Error('Unable to load videos.');
  const text = await response.text();
  signal.throwIfAborted();
  const xml = new DOMParser().parseFromString(text, 'text/xml');
  if (xml.querySelector('parsererror')) throw new Error('Invalid video feed.');
  const author = xml.querySelector('author > name')?.textContent?.trim();
  const videos = Array.from(xml.querySelectorAll('entry')).flatMap(entry => {
    const id = entry.getElementsByTagName('yt:videoId')[0]?.textContent?.trim();
    if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id)) return [];
    const title = entry.querySelector('title')?.textContent || '';
    return [{ id, title, thumbnail: `https://img.youtube.com/vi/${id}/mqdefault.jpg` }];
  }).slice(0, 4);
  return { author, videos };
}
