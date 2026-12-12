import React, { useLayoutEffect, useRef, useState } from 'react';
import { BlockData, BlockType, SocialPlatform, UserProfile } from '../types';
import { BASE_COLORS } from '../constants';
import { changeChannel, readChannelFeed, type MediaPatch } from '../services/editorChanges';
import { isValidYouTubeChannelId } from '../utils/security';
import { X, Link, MapPin, Image as ImageIcon, Type, Github, Upload, Trash2, Type as TypeIcon, MoveVertical, Youtube, ExternalLink, RefreshCw, Loader2, Grid3X3, Square, List, Palette, CheckCircle2 } from 'lucide-react';
import {
  buildSocialUrl,
  extractHandleFromUrl,
  getSocialDisplayHandle,
  getSocialPlatformOption,
  inferSocialPlatformFromUrl,
  normalizeSocialHandle,
  SOCIAL_PLATFORM_OPTIONS,
} from '../socialPlatforms';

interface EditorSidebarProps {
  profile: UserProfile;
  addBlock: (type: BlockType) => void;
  editingBlock: BlockData | null;
  updateBlock: (b: BlockData) => void;
  onMediaReady: (original: BlockData, patch: MediaPatch) => void;
  onDelete: (id: string) => void;
  closeEdit: () => void;
  isOpen: boolean;
}

const EditorSidebar: React.FC<EditorSidebarProps> = ({
  profile,
  addBlock,
  editingBlock,
  updateBlock,
  onMediaReady,
  onDelete,
  closeEdit,
  isOpen,
}) => {
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const imageReader = useRef<FileReader | null>(null);
  const feedRequest = useRef<AbortController | null>(null);
  const [imageError, setImageError] = useState(false);
  const drawer = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const panel = drawer.current;
    if (!isOpen || !panel) return;
    const toggle = document.getElementById('toggle-editor');
    const toolbar = toggle?.closest('nav');
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body && !panel.contains(active)
      ? active : toggle;

    // The toolbar wraps on small screens. Keep it usable when the soft keyboard opens.
    const viewport = window.visualViewport;
    const fit = () => {
      const offset = viewport?.offsetTop ?? 0;
      const top = Math.max(offset, Math.ceil(toolbar?.getBoundingClientRect().bottom ?? 72));
      panel.style.top = `${top}px`;
      panel.style.height = `${Math.max(0, offset + (viewport?.height ?? window.innerHeight) - top)}px`;
    };
    fit();
    const observer = toolbar && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    if (toolbar) observer?.observe(toolbar);
    window.addEventListener('resize', fit);
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);

    // On phones the canvas is covered, but the action bar and save alert remain interactive.
    const skipCoveredCanvas = (event: FocusEvent) => {
      const target = event.target;
      if (window.innerWidth >= 768 || !(target instanceof HTMLElement) || panel.contains(target)
        || toolbar?.contains(target) || target.closest('dialog, [role="dialog"], [role="alert"]')) return;
      if (toolbar?.parentElement?.contains(target)) closeButton.current?.focus({ preventScroll: true });
    };
    document.addEventListener('focusin', skipCoveredCanvas);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', fit);
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      document.removeEventListener('focusin', skipCoveredCanvas);
      const current = document.activeElement;
      if (current === document.body || panel.contains(current)) {
        const trigger = opener.current;
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });
        if (document.activeElement !== trigger) toggle?.focus({ preventScroll: true });
      }
    };
  }, [isOpen]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    if (scrollArea.current) scrollArea.current.scrollTop = 0;
    closeButton.current?.focus({ preventScroll: true });
  }, [isOpen, editingBlock?.id]);

  useLayoutEffect(() => {
    setImageError(false);
    return () => {
      const reader = imageReader.current;
      imageReader.current = null;
      reader?.abort();
    };
  }, [editingBlock?.id, editingBlock?.type, isOpen]);

  useLayoutEffect(() => {
    setIsFetching(false);
    setFetchError(null);
    return () => {
      feedRequest.current?.abort();
      feedRequest.current = null;
    };
  }, [editingBlock?.id, editingBlock?.type, editingBlock?.channelId, isOpen]);

  const handleBlockImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingBlock) return;
    e.target.value = '';
    imageReader.current?.abort();
    const reader = new FileReader();
    imageReader.current = reader;
    setImageError(false);
    reader.onerror = () => {
      if (imageReader.current !== reader) return;
      imageReader.current = null;
      setImageError(true);
    };
    reader.onload = () => {
      if (imageReader.current !== reader || typeof reader.result !== 'string') return;
      imageReader.current = null;
      onMediaReady(editingBlock, { imageUrl: reader.result });
    };
    reader.readAsDataURL(file);
  };

  const isYouTubeActive = editingBlock?.type === BlockType.SOCIAL && typeof editingBlock.channelId === 'string';

  const resolvedSocialPlatform: SocialPlatform | undefined =
    editingBlock?.type === BlockType.SOCIAL
      ? editingBlock.socialPlatform ?? inferSocialPlatformFromUrl(editingBlock.content) ?? 'x'
      : undefined;

  const resolvedSocialHandle: string =
    editingBlock?.type === BlockType.SOCIAL
      ? editingBlock.socialHandle ?? extractHandleFromUrl(resolvedSocialPlatform, editingBlock.content) ?? ''
      : '';

  const resolvedSocialOption = getSocialPlatformOption(resolvedSocialPlatform);
  const resolvedSocialUrl = buildSocialUrl(resolvedSocialPlatform, resolvedSocialHandle);

  const fetchLatestFromRSS = async () => {
    const channelId = editingBlock?.channelId;
    if (!channelId) return;
    if (!isValidYouTubeChannelId(channelId)) {
      setFetchError('Use the 24-character channel ID starting with UC.');
      return;
    }
    feedRequest.current?.abort();
    const controller = new AbortController();
    feedRequest.current = controller;
    setIsFetching(true);
    setFetchError(null);
    try {
      const { author, videos } = await readChannelFeed(channelId, controller.signal);
      if (controller.signal.aborted) return;
      const latest = videos[0];
      if (!latest) {
        setFetchError('No videos found.');
        return;
      }
      onMediaReady(editingBlock, {
        youtubeVideoId: latest.id,
        youtubeVideos: videos,
        content: `https://www.youtube.com/watch?v=${latest.id}`,
        title: author || editingBlock.title,
        subtext: latest.title,
        channelTitle: author || '',
      });
    } catch {
      if (!controller.signal.aborted) setFetchError('Failed to fetch. Check ID.');
    } finally {
      if (feedRequest.current === controller) {
        feedRequest.current = null;
        setIsFetching(false);
      }
    }
  };

  const autoFillSocialText = (
    prevPlatform: SocialPlatform | undefined,
    prevHandle: string,
    nextPlatform: SocialPlatform,
    nextHandle: string,
  ): Partial<Pick<BlockData, 'title' | 'subtext'>> => {
    if (!editingBlock) return {};
    const prevLabel = getSocialPlatformOption(prevPlatform)?.label;
    const nextLabel = getSocialPlatformOption(nextPlatform)?.label;

    const prevAutoSub = getSocialDisplayHandle(prevPlatform, prevHandle);
    const nextAutoSub = getSocialDisplayHandle(nextPlatform, nextHandle);

    const title =
      !editingBlock.title || editingBlock.title === 'Social' || (prevLabel && editingBlock.title === prevLabel)
        ? nextLabel ?? editingBlock.title
        : editingBlock.title;

    const subtext =
      !editingBlock.subtext || (prevAutoSub && editingBlock.subtext === prevAutoSub)
        ? nextAutoSub || editingBlock.subtext
        : editingBlock.subtext;

    return { title, subtext };
  };

  const handleSelectSocialPlatform = (platform: SocialPlatform) => {
    if (!editingBlock || editingBlock.type !== BlockType.SOCIAL) return;

    const prevPlatform = resolvedSocialPlatform;
    const prevHandle = resolvedSocialHandle;
    const prevKind = getSocialPlatformOption(prevPlatform)?.kind;
    const nextKind = getSocialPlatformOption(platform)?.kind;

    const nextHandleRaw = prevKind !== nextKind ? '' : prevHandle;
    const nextHandle = normalizeSocialHandle(platform, nextHandleRaw);
    const nextUrl = buildSocialUrl(platform, nextHandle);

    const { title, subtext } = autoFillSocialText(prevPlatform, prevHandle, platform, nextHandle);

    updateBlock({
      ...editingBlock,
      socialPlatform: platform,
      socialHandle: nextHandle,
      content: nextUrl,
      title,
      subtext,

      // Switch to platform mode => disable YouTube preview mode
      channelId: undefined,
      youtubeVideoId: undefined,
      youtubeVideos: undefined,
      youtubeMode: undefined,
      channelTitle: undefined,
    });
  };

  const handleChangeSocialInput = (rawInput: string) => {
    if (!editingBlock || editingBlock.type !== BlockType.SOCIAL) return;

    // Allow pasting full URLs
    if (/^https?:\/\//i.test(rawInput.trim())) {
      const inferred = inferSocialPlatformFromUrl(rawInput) ?? 'custom';
      const extracted = extractHandleFromUrl(inferred, rawInput);
      const nextHandle = normalizeSocialHandle(inferred, extracted ?? rawInput);

      const nextUrl = extracted ? buildSocialUrl(inferred, nextHandle) : buildSocialUrl('custom', rawInput);
      const { title, subtext } = autoFillSocialText(resolvedSocialPlatform, resolvedSocialHandle, inferred, nextHandle);

      updateBlock({
        ...editingBlock,
        socialPlatform: inferred,
        socialHandle: nextHandle,
        content: nextUrl,
        title,
        subtext,

        // Keep this in platform mode if user is pasting URLs
        channelId: undefined,
        youtubeVideoId: undefined,
        youtubeVideos: undefined,
        youtubeMode: undefined,
        channelTitle: undefined,
      });
      return;
    }

    const platform = resolvedSocialPlatform ?? 'x';
    const nextHandle = normalizeSocialHandle(platform, rawInput);
    const nextUrl = buildSocialUrl(platform, nextHandle);
    const { title, subtext } = autoFillSocialText(platform, resolvedSocialHandle, platform, nextHandle);

    updateBlock({
      ...editingBlock,
      socialPlatform: platform,
      socialHandle: nextHandle,
      content: nextUrl,
      title,
      subtext,

      // Platform mode
      channelId: undefined,
      youtubeVideoId: undefined,
      youtubeVideos: undefined,
      youtubeMode: undefined,
      channelTitle: undefined,
    });
  };

  const isSelectedColor = (c: any) => {
      if(!editingBlock) return false;
      if (editingBlock.customBackground) return editingBlock.customBackground === c.hex;
      return editingBlock.color === c.bg;
  };

  return (
    <aside
      ref={drawer}
      id="block-editor"
      aria-labelledby="block-editor-title"
      hidden={!isOpen}
      inert={!isOpen}
      className={`fixed right-0 top-0 z-30 w-full max-w-full flex-col border-l border-gray-200 bg-white shadow-xl md:w-[400px]
        [&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-violet-600
        ${isOpen ? 'flex' : 'hidden'}`}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing && !event.defaultPrevented) {
          event.preventDefault();
          event.stopPropagation();
          closeEdit();
        } else if (event.key === 'Tab' && event.shiftKey && event.target === closeButton.current && window.innerWidth < 768) {
          const toggle = document.getElementById('toggle-editor');
          if (toggle) {
            event.preventDefault();
            toggle.focus({ preventScroll: true });
          }
        }
      }}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-gray-100 bg-white px-4 py-2 md:px-5 md:py-4">
        <div>
          <h2 id="block-editor-title" className="font-bold text-sm text-gray-900 tracking-tight">
            {editingBlock ? 'Edit Block' : 'Edit'}
          </h2>
          <p className="mt-0.5 text-xs text-gray-600 md:text-[10px]">{editingBlock ? 'Customize your block' : 'Build your layout'}</p>
        </div>
        <button ref={closeButton} type="button" aria-label="Close editor" onClick={closeEdit}
          className="grid h-11 w-11 place-items-center rounded-xl text-gray-600 transition-colors hover:bg-gray-100 md:h-9 md:w-9">
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div ref={scrollArea}
        className="min-h-0 flex-1 space-y-7 overflow-y-auto overscroll-contain scroll-pb-24 px-4 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-5 md:pt-5 [overflow-wrap:anywhere]">
        
        {/* EDITING A SPECIFIC BLOCK */}
        {editingBlock ? (
          <div className="space-y-8 animate-fade-in">
            
            {/* Input Group */}
            <div className="space-y-5">
                
                {/* 1. Title (Not for spacers or social icons) */}
                {editingBlock.type !== BlockType.SPACER && editingBlock.type !== BlockType.SOCIAL_ICON && (
                  <div>
                      <label htmlFor="block-title" className="block text-xs md:text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1.5">Title</label>
                      <input id="block-title"
                          type="text"
                          className="w-full min-w-0 text-base bg-gray-50 border border-gray-200 rounded-lg p-2.5 md:text-sm focus:ring-2 focus:ring-black/5 focus:border-black focus:outline-none transition-all font-medium"
                          value={editingBlock.title || ''}
                          onChange={(e) => updateBlock({...editingBlock, title: e.target.value})}
                          placeholder="Label your block"
                      />
                  </div>
                )}

                {/* 2a. SOCIAL_ICON BLOCK: Simple platform + handle */}
                {editingBlock.type === BlockType.SOCIAL_ICON && (
                  <div className="space-y-3">
                    <div>
                      <p id="block-icon-platform" className="block text-xs md:text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1.5">Platform</p>
                      <div role="group" aria-labelledby="block-icon-platform" className="grid grid-cols-3 gap-1.5 max-h-48 overflow-y-auto overscroll-contain p-1 sm:grid-cols-4 md:max-h-40">
                        {SOCIAL_PLATFORM_OPTIONS.map((platform) => {
                          const active = platform.id === editingBlock.socialPlatform;
                          const BrandIcon = platform.brandIcon;
                          const FallbackIcon = platform.icon;
                          return (
                            <button
                              key={platform.id}
                              type="button"
                              onClick={() => updateBlock({ ...editingBlock, socialPlatform: platform.id })}
                              aria-pressed={active}
                              className={`min-w-0 min-h-11 p-1.5 rounded-lg border transition-all flex flex-col items-center gap-0.5 ${active ? 'bg-violet-600 text-white border-violet-600 shadow-sm' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'}`}
                              title={platform.label}
                            >
                              {BrandIcon ? (
                                <BrandIcon size={14} style={{ color: active ? '#ffffff' : platform.brandColor }} />
                              ) : (
                                <FallbackIcon size={14} className={active ? 'text-white' : 'text-gray-500'} />
                              )}
                              <span className="text-[11px] md:text-[10px] font-medium leading-tight truncate w-full text-center">{platform.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label htmlFor="block-icon-handle" className="block text-xs md:text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1">
                        {getSocialPlatformOption(editingBlock.socialPlatform)?.kind === 'url' ? 'URL' : 'Handle'}
                      </label>
                      <input id="block-icon-handle"
                        type="text"
                        className="w-full min-w-0 text-base bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-2 md:text-sm focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 focus:outline-none transition-all font-medium text-gray-600"
                        value={editingBlock.socialHandle || ''}
                        onChange={(e) => updateBlock({ ...editingBlock, socialHandle: e.target.value })}
                        placeholder={getSocialPlatformOption(editingBlock.socialPlatform)?.placeholder ?? 'yourhandle'}
                      />
                    </div>

                    {/* Icon Color Style */}
                    <div>
                      <p id="block-icon-style" className="block text-xs md:text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1.5">Icon Style</p>
                      <div role="group" aria-labelledby="block-icon-style" className="flex gap-2">
                        <button
                          type="button"
                          aria-pressed={!editingBlock.textColor || editingBlock.textColor === 'text-brand'}
                          onClick={() => updateBlock({ ...editingBlock, textColor: 'text-brand' })}
                          className={`min-w-0 min-h-11 flex-1 py-2 px-1 sm:px-3 rounded-lg border text-xs font-semibold transition-all flex items-center justify-center gap-2 ${
                            !editingBlock.textColor || editingBlock.textColor === 'text-brand'
                              ? 'bg-violet-600 text-white border-violet-600'
                              : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                          }`}
                        >
                          <span className="w-3 h-3 rounded-full" style={{ background: getSocialPlatformOption(editingBlock.socialPlatform)?.brandColor || '#6366f1' }} />
                          Color
                        </button>
                        <button
                          type="button"
                          aria-pressed={editingBlock.textColor === 'text-gray-700'}
                          onClick={() => updateBlock({ ...editingBlock, textColor: 'text-gray-700' })}
                          className={`min-w-0 min-h-11 flex-1 py-2 px-1 sm:px-3 rounded-lg border text-xs font-semibold transition-all flex items-center justify-center gap-2 ${
                            editingBlock.textColor === 'text-gray-700'
                              ? 'bg-gray-800 text-white border-gray-800'
                              : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                          }`}
                        >
                          <span className="w-3 h-3 rounded-full bg-gray-500" />
                          Grey
                        </button>
                        <button
                          type="button"
                          aria-pressed={editingBlock.textColor === 'text-black'}
                          onClick={() => updateBlock({ ...editingBlock, textColor: 'text-black' })}
                          className={`min-w-0 min-h-11 flex-1 py-2 px-1 sm:px-3 rounded-lg border text-xs font-semibold transition-all flex items-center justify-center gap-2 ${
                            editingBlock.textColor === 'text-black'
                              ? 'bg-black text-white border-black'
                              : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                          }`}
                        >
                          <span className="w-3 h-3 rounded-full bg-black" />
                          Black
                        </button>
                      </div>
                    </div>

                    {editingBlock.socialHandle && buildSocialUrl(editingBlock.socialPlatform, editingBlock.socialHandle) && (
                      <div className="bg-violet-50 border border-violet-200 rounded-lg p-2">
                        <p className="text-[9px] font-bold text-violet-400 uppercase tracking-wider mb-0.5">Preview</p>
                        <a
                          href={buildSocialUrl(editingBlock.socialPlatform, editingBlock.socialHandle)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] font-medium text-violet-700 hover:text-violet-900 break-all underline"
                        >
                          {buildSocialUrl(editingBlock.socialPlatform, editingBlock.socialHandle)}
                        </a>
                      </div>
                    )}
                  </div>
                )}

	                {/* 2b. SOCIAL BLOCK: Mode + Platform */}
	                {editingBlock.type === BlockType.SOCIAL && (
	                  <div className="space-y-4">
	                    <div className="p-1 bg-gray-100 rounded-xl flex">
	                      <button type="button" aria-pressed={!isYouTubeActive}
	                        className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${!isYouTubeActive ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-900'}`}
	                        onClick={() =>
	                          updateBlock({
	                            ...editingBlock,
	                            channelId: undefined,
	                            youtubeVideoId: undefined,
	                            youtubeVideos: undefined,
	                            youtubeMode: undefined,
	                            channelTitle: undefined,
	                          })
	                        }
	                      >
	                        Platforms
	                      </button>
	                      <button type="button" aria-pressed={isYouTubeActive}
	                        className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${isYouTubeActive ? 'bg-red-500 shadow text-white' : 'text-gray-500 hover:text-red-600'}`}
	                        onClick={() =>
	                          updateBlock({
	                            ...editingBlock,
	                            socialPlatform: 'youtube',
	                            channelId: editingBlock.channelId ?? '',
	                            youtubeMode: editingBlock.youtubeMode || 'single',
	                          })
	                        }
	                      >
	                        <Youtube size={14} /> YouTube
	                      </button>
	                    </div>

	                    {!isYouTubeActive && (
	                      <div className="space-y-4">
	                        <div>
	                          <p id="block-social-platform" className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-2">Platform</p>
	                          <div role="group" aria-labelledby="block-social-platform" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
	                            {SOCIAL_PLATFORM_OPTIONS.map((platform) => {
	                              const active = platform.id === resolvedSocialPlatform;
	                              return (
	                                <button
	                                  key={platform.id}
	                                  type="button"
	                                  onClick={() => handleSelectSocialPlatform(platform.id)}
	                                  aria-pressed={active}
	                                  className={`min-w-0 min-h-11 p-2 sm:p-3 rounded-2xl border text-left transition-all flex items-center gap-2 ${active ? 'bg-gray-900 text-white border-gray-900 shadow-md' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'}`}
	                                  title={platform.label}
	                                >
	                                  <platform.icon size={16} className={active ? 'text-white' : 'text-gray-500'} />
	                                  <span className="text-[11px] font-semibold leading-tight truncate">{platform.label}</span>
	                                </button>
	                              );
	                            })}
	                          </div>
	                        </div>

	                        <div>
	                          <label htmlFor="block-social-handle" className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-2">
	                            {resolvedSocialOption?.kind === 'url' ? 'URL' : 'Username / Handle'}
	                          </label>
	                          <input id="block-social-handle"
	                            type="text"
	                            className="w-full min-w-0 text-base bg-gray-50 border border-gray-200 rounded-xl p-3.5 focus:ring-2 focus:ring-black/5 focus:border-black focus:outline-none transition-all font-medium text-gray-600"
	                            value={resolvedSocialHandle}
	                            onChange={(e) => handleChangeSocialInput(e.target.value)}
	                            placeholder={resolvedSocialOption?.placeholder ?? 'yourhandle'}
	                          />
	                        </div>

	                        {resolvedSocialUrl && (
	                          <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4">
	                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Resolved Link</p>
	                            <a
	                              href={resolvedSocialUrl}
	                              target="_blank"
	                              rel="noreferrer"
	                              className="text-xs font-semibold text-gray-700 hover:text-black break-all underline"
	                            >
	                              {resolvedSocialUrl}
	                            </a>
	                          </div>
	                        )}

	                        {/* Icon Color Style for SOCIAL blocks */}
	                        <div>
	                          <p id="block-social-color" className="block text-xs md:text-[10px] font-bold text-gray-600 uppercase tracking-wider mb-1.5">Icon Color</p>
	                          <div role="group" aria-labelledby="block-social-color" className="flex gap-2">
	                            <button
	                              type="button"
	                              aria-pressed={editingBlock.textColor === 'text-brand'}
	                              onClick={() => updateBlock({ ...editingBlock, textColor: 'text-brand' })}
	                              className={`min-w-0 min-h-11 flex-1 py-2 px-1 sm:px-3 rounded-lg border text-xs font-semibold transition-all flex items-center justify-center gap-2 ${
	                                editingBlock.textColor === 'text-brand'
	                                  ? 'bg-violet-600 text-white border-violet-600'
	                                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
	                              }`}
	                            >
	                              <span className="w-3 h-3 rounded-full" style={{ background: getSocialPlatformOption(editingBlock.socialPlatform)?.brandColor || '#6366f1' }} />
	                              Color
	                            </button>
	                            <button
	                              type="button"
	                              aria-pressed={!editingBlock.textColor || editingBlock.textColor === 'text-black'}
	                              onClick={() => updateBlock({ ...editingBlock, textColor: undefined })}
	                              className={`min-w-0 min-h-11 flex-1 py-2 px-1 sm:px-3 rounded-lg border text-xs font-semibold transition-all flex items-center justify-center gap-2 ${
	                                !editingBlock.textColor || editingBlock.textColor === 'text-black'
	                                  ? 'bg-gray-800 text-white border-gray-800'
	                                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
	                              }`}
	                            >
	                              <span className="w-3 h-3 rounded-full bg-gray-600" />
	                              Default
	                            </button>
	                          </div>
	                        </div>
	                      </div>
	                    )}
	                  </div>
	                )}

                {/* 3. YOUTUBE SPECIFIC INPUTS */}
                {isYouTubeActive && (
                     <div className="p-5 bg-red-50 rounded-2xl border border-red-100 space-y-5">
                        
                        {/* A. Channel Config */}
                        <div>
                             <div className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-2 flex justify-between">
                                <label htmlFor="block-channel-id">Channel ID</label>
                                <a href="https://commentpicker.com/youtube-channel-id.php" target="_blank" rel="noreferrer" className="text-[10px] text-red-500 underline flex items-center">Find ID <ExternalLink size={8} className="ml-1"/></a>
                             </div>
                             <div className="flex gap-2">
                                <input id="block-channel-id"
                                    type="text" 
                                    className="w-full min-w-0 text-base bg-white border border-gray-200 rounded-xl p-3 focus:ring-2 focus:ring-red-500/20 focus:outline-none md:text-sm placeholder-gray-400 font-mono"
                                    value={editingBlock.channelId || ''}
                                    onChange={(e) => updateBlock(changeChannel(editingBlock, e.target.value.trim()))}
                                    placeholder="UC..."
                                />
                                <button type="button" aria-label="Fetch latest videos" aria-busy={isFetching}
                                    onClick={fetchLatestFromRSS}
                                    disabled={isFetching || !editingBlock.channelId}
                                    className="bg-red-500 text-white px-4 rounded-xl font-bold text-xs hover:bg-red-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center min-w-[44px]"
                                    title="Fetch latest videos"
                                >
                                    {isFetching ? <Loader2 size={18} className="animate-spin"/> : <RefreshCw size={18} />}
                                </button>
                             </div>
                             {fetchError && <p role="alert" className="text-red-700 text-xs mt-2 font-medium">{fetchError}</p>}
                        </div>

                        {/* B. Display Mode Toggle (Always Visible) */}
                        <div>
                            <p id="block-video-layout" className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Video Layout</p>
                            <div role="group" aria-labelledby="block-video-layout" className="grid grid-cols-3 gap-2">
                                <button type="button" aria-pressed={!editingBlock.youtubeMode || editingBlock.youtubeMode === 'single'}
                                    onClick={() => updateBlock({...editingBlock, youtubeMode: 'single', colSpan: 3, rowSpan: 3})}
                                    className={`p-2 rounded-xl text-xs font-medium border flex flex-col items-center justify-center gap-2 h-20 transition-all ${editingBlock.youtubeMode === 'single' || !editingBlock.youtubeMode ? 'bg-red-500 text-white border-red-500 shadow-md ring-2 ring-red-200' : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'}`}
                                >
                                    <Square size={20}/> Single
                                </button>
                                <button type="button" aria-pressed={editingBlock.youtubeMode === 'grid'}
                                    onClick={() => updateBlock({...editingBlock, youtubeMode: 'grid', colSpan: 6, rowSpan: 6})}
                                    className={`p-2 rounded-xl text-xs font-medium border flex flex-col items-center justify-center gap-2 h-20 transition-all ${editingBlock.youtubeMode === 'grid' ? 'bg-red-500 text-white border-red-500 shadow-md ring-2 ring-red-200' : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'}`}
                                >
                                    <Grid3X3 size={20}/> Grid
                                </button>
                                <button type="button" aria-pressed={editingBlock.youtubeMode === 'list'}
                                    onClick={() => updateBlock({...editingBlock, youtubeMode: 'list', colSpan: 6, rowSpan: 6})}
                                    className={`p-2 rounded-xl text-xs font-medium border flex flex-col items-center justify-center gap-2 h-20 transition-all ${editingBlock.youtubeMode === 'list' ? 'bg-red-500 text-white border-red-500 shadow-md ring-2 ring-red-200' : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'}`}
                                >
                                    <List size={20}/> List
                                </button>
                            </div>
                        </div>
                     </div>
                )}

	                {/* 4. CONTENT FIELDS (Standard) */}
	                {(editingBlock.type === BlockType.LINK || editingBlock.type === BlockType.MEDIA || editingBlock.type === BlockType.MAP) && (
	                    <div>
	                         {/* Image Upload for Block */}
	                         {(editingBlock.type === BlockType.MEDIA || editingBlock.type === BlockType.LINK) && (
	                             <div className="mb-4">
                                <label htmlFor="block-img-upload" className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-2">Upload Image {editingBlock.type === BlockType.LINK ? '(Optional Background)' : ''}</label>
                                <div className="relative rounded-xl border-2 border-dashed border-gray-300 p-4 transition-colors hover:border-black focus-within:ring-2 focus-within:ring-violet-600">
                                    <input id="block-img-upload" type="file" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" accept="image/*" onChange={handleBlockImageUpload} />
                                    <div className="flex flex-col items-center gap-2 text-gray-500">
                                        <Upload size={20} />
                                        <span className="text-xs">Choose an image</span>
                                    </div>
                                    {imageError && <p role="alert" className="mt-2 text-sm text-red-700">Could not read the image. Choose a file to retry.</p>}
                                    {editingBlock.imageUrl && (
                                        <div role="status" className="mt-2 text-[10px] text-green-600 font-medium text-center">Image Selected</div>
                                    )}
                                </div>
                             </div>
                         )}

                        <label htmlFor="block-content" className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-2">
                            {editingBlock.type === BlockType.MEDIA ? 'Media URL / Path' :
                            editingBlock.type === BlockType.MAP ? 'Address / City' : 'Destination URL'}
                        </label>
                        <input id="block-content"
                            type="text" inputMode={editingBlock.type === BlockType.MAP ? 'text' : 'url'}
                            className="w-full min-w-0 text-base bg-gray-50 border border-gray-200 rounded-xl p-3.5 focus:ring-2 focus:ring-black/5 focus:border-black focus:outline-none transition-all font-mono md:text-xs text-gray-600"
                            value={editingBlock.type === BlockType.MEDIA ? (editingBlock.imageUrl || '') : (editingBlock.content || '')}
                            onChange={(e) => {
                                if (editingBlock.type === BlockType.MEDIA) updateBlock({...editingBlock, imageUrl: e.target.value});
                                else updateBlock({...editingBlock, content: e.target.value});
                            }}
                            placeholder={editingBlock.type === BlockType.MEDIA ? '/images/photo.jpg, video.mp4 or URL' : editingBlock.type === BlockType.MAP ? 'City or street address' : 'https://...'}
                        />
                        {editingBlock.type === BlockType.MEDIA && (
                            <p className="text-[10px] text-gray-400 mt-1.5">Supports images, GIFs, and videos (.mp4, .webm, .mov)</p>
                        )}
                    </div>
                )}

                {(editingBlock.type === BlockType.TEXT || editingBlock.type === BlockType.LINK || editingBlock.type === BlockType.SOCIAL) && (
                    <div>
                        <label htmlFor="block-description" className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-2">
                            {editingBlock.type === BlockType.TEXT ? 'Description' : 'Subtitle / Details'}
                        </label>
                        <textarea id="block-description"
                            className="w-full min-w-0 text-base bg-gray-50 border border-gray-200 rounded-xl p-3.5 focus:ring-2 focus:ring-black/5 focus:border-black focus:outline-none transition-all font-medium text-gray-600 h-28 resize-none"
                            value={editingBlock.type === BlockType.TEXT ? (editingBlock.content || '') : (editingBlock.subtext || '')}
                            onChange={(e) => {
                                if (editingBlock.type === BlockType.TEXT) updateBlock({...editingBlock, content: e.target.value});
                                else updateBlock({...editingBlock, subtext: e.target.value});
                            }}
                        />
                    </div>
                )}
            </div>

		            {/* Appearance (Colors) */}
		            {editingBlock.type !== BlockType.SPACER && (
		                <div className="space-y-4">
	                    <p id="block-background" className="text-xs font-bold text-gray-600 uppercase tracking-wider flex items-center gap-2">
	                        <Palette size={14}/> Background
	                    </p>
                    
                    {/* Solid Colors */}
                    <div className="space-y-2">
                        <span className="text-[10px] font-semibold text-gray-400 uppercase">Solid Colors</span>
                        <div role="group" aria-labelledby="block-background" className="grid grid-cols-5 gap-3">
                            {BASE_COLORS.filter(c => c.type === 'solid').map(c => {
                                const active = isSelectedColor(c);
                                return (
                                    <button type="button" aria-label={c.name} aria-pressed={active}
                                        key={c.name}
                                        onClick={() => updateBlock({...editingBlock, color: c.bg, textColor: c.text, customBackground: undefined})}
                                        className={`h-10 rounded-full border shadow-sm transition-all transform active:scale-95 ${c.bg} ${active ? 'ring-2 ring-offset-2 ring-gray-900 scale-110' : 'hover:scale-105'} flex items-center justify-center`}
                                        title={c.name}
                                    >
                                        {active && <CheckCircle2 size={16} className={c.text === 'text-white' ? 'text-white' : 'text-black'}/>}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

	                </div>
	            )}

            <div className="pt-6 border-t border-gray-100">
                 <button type="button"
                    onClick={() => onDelete(editingBlock.id)}
                    className="w-full py-3 text-red-500 font-medium hover:bg-red-50 rounded-xl transition-colors flex items-center justify-center gap-2"
                 >
                    <Trash2 size={18}/> Remove Block
                 </button>
            </div>

          </div>
	        ) : (
	          <div className="space-y-8 animate-fade-in">
	            <section className="space-y-3">
	              <div className="flex items-center gap-2">
	                <div className="w-1 h-5 bg-gray-900 rounded-full"></div>
	                <h3 className="text-sm font-bold text-gray-900">Design</h3>
	              </div>
	              <div className="p-4 bg-gray-50 border border-gray-200 rounded-2xl">
	                <p className="text-sm text-gray-600 leading-relaxed">
	                  Use <span className="font-semibold">Settings</span> to configure profile, branding, analytics and deploy defaults.
	                  Click a block to edit its content, size and colors.
	                </p>
	              </div>
	            </section>

	            <section className="space-y-5">
	              <div className="flex items-center gap-2">
	                <div className="w-1 h-5 bg-gray-900 rounded-full"></div>
	                <h3 className="text-sm font-bold text-gray-900">Add Content</h3>
	              </div>

	              <div className="grid grid-cols-3 gap-3">
	                {[
	                  { type: BlockType.LINK, label: 'Link', icon: Link, color: 'bg-blue-600' },
	                  { type: BlockType.SOCIAL, label: 'Social', icon: Github, color: 'bg-violet-600' },
	                  { type: BlockType.MEDIA, label: 'Media', icon: ImageIcon, color: 'bg-pink-600' },
	                  { type: BlockType.TEXT, label: 'Note', icon: TypeIcon, color: 'bg-emerald-600' },
	                  { type: BlockType.MAP, label: 'Map', icon: MapPin, color: 'bg-amber-500' },
	                  { type: BlockType.SPACER, label: 'Spacer', icon: MoveVertical, color: 'bg-gray-600' },
	                ].map((btn) => (
	                  <button type="button"
	                    key={btn.type}
	                    onClick={() => addBlock(btn.type)}
	                    className="flex flex-col items-center gap-2 p-4 bg-white border border-gray-100 rounded-2xl hover:border-gray-200 hover:shadow-lg transition-all group"
	                  >
	                    <div className={`w-10 h-10 rounded-xl ${btn.color} text-white flex items-center justify-center shadow-sm transition-colors`}>
	                      <btn.icon size={18}/>
	                    </div>
	                    <span className="text-xs font-semibold text-gray-600">{btn.label}</span>
	                  </button>
	                ))}
	              </div>
	            </section>

	          </div>
	        )}
	      </div>

	      {profile.showBranding !== false && (
	        <div className="shrink-0 p-4 bg-gray-50 border-t border-gray-100 [@media(max-height:500px)]:hidden">
	           <p className="text-xs text-center text-gray-400 font-medium">OpenBento &bull; Open Source</p>
	        </div>
	      )}
    </aside>
  );
};

export default EditorSidebar;
