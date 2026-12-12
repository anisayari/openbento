import React, { useRef, useState, useEffect, useId, useLayoutEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Settings, Trash2, Upload, X, Code, User, Share2, BarChart3, CheckCircle, AlertCircle, Loader2, Database } from 'lucide-react';
import type { SocialAccount, SocialPlatform, UserProfile, BlockData } from '../types';
import { avatarSource } from '../constants';
import { GRID_VERSION } from '../services/storageService';
import { parseFollowerCount, resolveConfigDraft } from '../services/configDraft';
import { isPublicKey, projectRefFromUrl } from '../services/analytics';
import ImageCropModal from './ImageCropModal';
import { buildSocialUrl, getSocialPlatformOption, SOCIAL_PLATFORM_OPTIONS, formatFollowerCount } from '../socialPlatforms';

type SettingsModalProps = {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile;
  setProfile: (next: UserProfile | ((prev: UserProfile) => UserProfile)) => void;
  bentoName?: string;
  onBentoNameChange?: (name: string) => void;
  // For raw JSON editing
  blocks?: BlockData[];
  onBlocksChange?: (blocks: BlockData[]) => void;
};

type TabType = 'general' | 'social' | 'analytics' | 'json';

const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  profile,
  setProfile,
  bentoName,
  onBentoNameChange,
  blocks,
  onBlocksChange,
}) => {
  const settingsId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const footerRef = useRef<HTMLButtonElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [pendingAvatarSrc, setPendingAvatarSrc] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabType>('general');

  // Social accounts state
  const addSocialRef = useRef<HTMLButtonElement>(null);
  const newHandleRef = useRef<HTMLInputElement>(null);
  const [isAddingSocial, setIsAddingSocial] = useState(false);
  const [newPlatform, setNewPlatform] = useState<SocialPlatform>('instagram');
  const [newHandle, setNewHandle] = useState('');
  const [invalidCount, setInvalidCount] = useState<SocialPlatform | null>(null);

  // JSON editor state
  const [jsonDraft, setJsonDraft] = useState<{ base: string; text: string } | null>(null);
  const currentJSON = React.useMemo(() => activeTab !== 'json' ? '' : JSON.stringify({
    name: bentoName || 'My Bento', profile, blocks: blocks || [], gridVersion: GRID_VERSION,
  }, null, 2), [activeTab, bentoName, profile, blocks]);
  const [jsonError, setJsonError] = useState<string | null>(null);

  // Supabase Analytics state
  const [supabaseProjectUrl, setSupabaseProjectUrl] = useState('');
  const [supabaseDbPassword, setSupabaseDbPassword] = useState('');
  const [supabaseAnonKey, setSupabaseAnonKey] = useState('');
  const [setupLoading, setSetupLoading] = useState(false);
  const [setupResult, setSetupResult] = useState<{ ok: boolean; message: string; logs?: string[] } | null>(null);
  const [savedConfig, setSavedConfig] = useState<{ projectUrl?: string; anonKey?: string } | null>(null);

  const uploads = useRef<Partial<Record<'avatar' | 'background', FileReader>>>({});
  const mounted = useRef(false);
  const cancelUpload = React.useCallback((field: 'avatar' | 'background') => {
    const reader = uploads.current[field];
    delete uploads.current[field];
    reader?.abort();
  }, []);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancelUpload('avatar');
      cancelUpload('background');
    };
  }, [cancelUpload]);

  const dirty = jsonDraft !== null;
  const requestClose = React.useCallback(() => {
    if (!dirty || confirm('Discard unapplied JSON changes and close settings?')) onClose();
  }, [dirty, onClose]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = overflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [isOpen]);

  useEffect(() => {
    // The image cropper is portalled to the body and handles its own keyboard events.
    if (!isOpen || pendingAvatarSrc) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        requestClose();
      } else if (event.key === 'Tab') {
        const first = closeRef.current;
        const last = footerRef.current;
        const focused = document.activeElement;
        if (!dialogRef.current?.contains(focused) || focused === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, pendingAvatarSrc, requestClose]);

  // Opening the tab must never enable tracking or replace the active site's configuration.
  useEffect(() => {
    setSupabaseDbPassword('');
    if (!isOpen || activeTab !== 'analytics') return;
    setSupabaseProjectUrl(profile.analytics?.supabaseUrl ?? '');
    setSupabaseAnonKey(profile.analytics?.anonKey ?? '');
    setSavedConfig(null);
    setSetupResult(null);
    if (!import.meta.env.DEV || profile.analytics?.supabaseUrl) return;
    const controller = new AbortController();
    fetch('/__openbento/config', { signal: controller.signal })
      .then(r => r.json())
      .then(data => {
        if (controller.signal.aborted || !data.ok || !data.config) return;
        setSupabaseProjectUrl(prev => prev || data.config.projectUrl);
        setSupabaseAnonKey(prev => prev || data.config.anonKey);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [isOpen, activeTab]);

  const saveConfig = async () => {
    const projectRef = projectRefFromUrl(supabaseProjectUrl);
    const anonKey = supabaseAnonKey.trim();
    if (!projectRef || !isPublicKey(anonKey)) {
      setSetupResult({ ok: false, message: 'Enter an HTTPS Supabase project URL and a publishable or legacy anon key.' });
      return;
    }
    const projectUrl = `https://${projectRef}.supabase.co`;
    try {
      if (import.meta.env.DEV) {
        const response = await fetch('/__openbento/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectUrl, anonKey }),
        });
        if (!response.ok || !(await response.json()).ok) throw new Error('Could not save local configuration.');
      }
      if (!mounted.current) return;
      setSavedConfig({ projectUrl, anonKey });
      setProfile(prev => ({ ...prev, analytics: { enabled: true, supabaseUrl: projectUrl, anonKey } }));
      setSetupResult({ ok: true, message: 'Configuration applied.' });
    } catch (error) {
      setSetupResult({ ok: false, message: (error as Error).message });
    }
  };

  const handleSupabaseSetup = async () => {
    setSetupLoading(true);
    setSetupResult(null);

    try {
      const res = await fetch('/__openbento/supabase/simple-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectUrl: supabaseProjectUrl,
          dbPassword: supabaseDbPassword,
          anonKey: supabaseAnonKey,
        }),
      });

      const data = await res.json();

      if (!mounted.current) return;
      if (data.ok) {
        setSetupResult({ ok: true, message: 'Database setup complete!', logs: data.logs });
        setSavedConfig(data.config);
        setSupabaseDbPassword(''); // Clear password after success
        setProfile(previous => ({
          ...previous,
          analytics: {
            enabled: true,
            supabaseUrl: supabaseProjectUrl,
            anonKey: supabaseAnonKey,
          }
        }));
      } else {
        setSetupResult({ ok: false, message: data.error || 'Setup failed', logs: data.logs });
      }
    } catch (e) {
      setSetupResult({ ok: false, message: 'Network error: ' + (e as Error).message });
    } finally {
      setSetupLoading(false);
    }
  };

  const socialAccounts = profile.socialAccounts || [];

  // Only move focus when starting a new account, not when revisiting the tab.
  useEffect(() => {
    if (isAddingSocial) newHandleRef.current?.focus();
  }, [isAddingSocial]);

  const finishAddingSocial = () => {
    setNewHandle('');
    setIsAddingSocial(false);
    addSocialRef.current?.focus();
  };

  const addSocialAccount = () => {
    if (!newHandle.trim()) return;

    const exists = socialAccounts.some(acc => acc.platform === newPlatform);
    if (exists) {
      setProfile({
        ...profile,
        socialAccounts: socialAccounts.map(acc =>
          acc.platform === newPlatform ? { ...acc, handle: newHandle.trim() } : acc
        ),
      });
    } else {
      setProfile({
        ...profile,
        socialAccounts: [...socialAccounts, { platform: newPlatform, handle: newHandle.trim() }],
      });
    }

    finishAddingSocial();
  };

  const removeSocialAccount = (platform: SocialPlatform) => {
    if (invalidCount === platform) setInvalidCount(null);
    setProfile({
      ...profile,
      socialAccounts: socialAccounts.filter(acc => acc.platform !== platform),
    });
    addSocialRef.current?.focus();
  };

  const updateSocialHandle = (platform: SocialPlatform, handle: string) => {
    setProfile({
      ...profile,
      socialAccounts: socialAccounts.map(acc =>
        acc.platform === platform ? { ...acc, handle } : acc
      ),
    });
  };

  const updateFollowerCount = (platform: SocialPlatform, count: string) => {
    const numCount = parseFollowerCount(count);
    setInvalidCount(numCount === null ? platform : null);
    if (numCount === null) return;
    setProfile({
      ...profile,
      socialAccounts: socialAccounts.map(acc =>
        acc.platform === platform ? { ...acc, followerCount: numCount } : acc
      ),
    });
  };

  const readImage = (field: 'avatar' | 'background', input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    cancelUpload(field);
    const reader = new FileReader();
    uploads.current[field] = reader;
    reader.onload = () => {
      if (uploads.current[field] !== reader) return;
      delete uploads.current[field];
      const result = reader.result;
      if (typeof result !== 'string') return;
      if (field === 'avatar') setPendingAvatarSrc(result);
      else {
        setProfile(previous => previous.backgroundImage === profile.backgroundImage
          ? { ...previous, backgroundImage: result } : previous);
      }
    };
    reader.onerror = () => {
      if (uploads.current[field] !== reader) return;
      delete uploads.current[field];
      alert('Could not read the image. Please try again.');
    };
    reader.readAsDataURL(file);
  };

  const setAvatar = (avatarUrl: string) => {
    cancelUpload('avatar');
    setProfile(previous => ({ ...previous, avatarUrl }));
  };

  const setBackground = (backgroundImage?: string) => {
    cancelUpload('background');
    setProfile(previous => ({ ...previous, backgroundImage }));
  };

  const setBackgroundColor = (backgroundColor: string) => {
    cancelUpload('background');
    setProfile(previous => ({ ...previous, backgroundColor, backgroundImage: undefined }));
  };

  const handleJsonSave = () => {
    if (!jsonDraft) return;
    try {
      const { config, conflict } = resolveConfigDraft(jsonDraft.base, jsonDraft.text, currentJSON);
      if (conflict && !confirm('Some settings changed in both places. Replace the conflicting fields with your JSON edits?')) return;
      cancelUpload('avatar');
      cancelUpload('background');
      if (config.name) onBentoNameChange?.(config.name);
      setProfile(config.profile);
      setInvalidCount(null);
      onBlocksChange?.(config.blocks);
      setJsonDraft(null);
      setJsonError(null);
    } catch (e) {
      setJsonError((e as Error).message);
    }
  };

  const tabs: { id: TabType; label: string; icon: React.ReactNode }[] = [
    { id: 'general', label: 'General', icon: <User size={16} /> },
    { id: 'social', label: 'Social', icon: <Share2 size={16} /> },
    { id: 'analytics', label: 'Analytics', icon: <BarChart3 size={16} /> },
    { id: 'json', label: 'Raw JSON', icon: <Code size={16} /> },
  ];

  const handleTabKey = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next: number;
    switch (event.key) {
      case 'ArrowRight': next = (index + 1) % tabs.length; break;
      case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break;
      case 'Home': next = 0; break;
      case 'End': next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setActiveTab(tabs[next].id);
    document.getElementById(`${settingsId}-${tabs[next].id}`)?.focus();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm"
        >
          <motion.div
            ref={dialogRef}
            initial={{ scale: 0.95, opacity: 0, y: 16 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 16 }}
            className="flex flex-col max-h-full min-w-0 bg-white rounded-2xl shadow-2xl max-w-2xl w-full overflow-y-auto overscroll-contain ring-1 ring-gray-900/5"
            role="dialog"
            aria-modal="true"
            aria-label="Settings"
          >
            {/* Header */}
            <div className="shrink-0 p-3 sm:p-6 sm:pb-4 [@media(max-height:440px)]:py-1 flex justify-between items-start border-b border-gray-100">
              <div>
                <div className="w-9 h-9 bg-gray-900 rounded-full hidden sm:flex [@media(max-height:440px)]:hidden items-center justify-center text-white mb-3">
                  <Settings size={18} />
                </div>
                <h2 className="text-base font-bold text-gray-900">Settings</h2>
                <p className="text-gray-500 mt-1 text-xs">Profile, social accounts, and configuration.</p>
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={requestClose}
                className="p-2 hover:bg-gray-100 rounded-full text-gray-500 transition-colors"
                aria-label="Close settings"
              >
                <X size={20} />
              </button>
            </div>

            {/* Tabs */}
            <div role="tablist" aria-label="Settings" className="shrink-0 px-2 pt-2 sm:px-6 sm:pt-4 grid grid-cols-2 min-[480px]:grid-cols-4 sm:flex gap-1 border-b border-gray-100">
              {tabs.map((tab, index) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`${settingsId}-${tab.id}`}
                  aria-selected={activeTab === tab.id}
                  aria-controls={`${settingsId}-panel`}
                  tabIndex={activeTab === tab.id ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(event) => handleTabKey(event, index)}
                  className={`flex items-center justify-center gap-1 sm:gap-2 px-1 sm:px-4 py-2.5 [@media(max-height:440px)]:py-1.5 text-sm font-medium rounded-t-lg transition-colors ${
                    activeTab === tab.id
                      ? 'bg-gray-100 text-gray-900 border-b-2 border-gray-900 -mb-[2px]'
                      : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  {tab.icon}
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Content */}
            <div
              key={activeTab}
              role="tabpanel"
              id={`${settingsId}-panel`}
              aria-labelledby={`${settingsId}-${activeTab}`}
              tabIndex={0}
              className="p-3 sm:p-6 sm:pt-4 space-y-6 min-h-24 max-h-[60vh] overflow-y-auto [overflow-wrap:anywhere] focus-visible:-outline-offset-2"
            >
              {/* GENERAL TAB */}
              {activeTab === 'general' && (
                <>
                  {/* Bento Name */}
                  {onBentoNameChange && (
                    <section className="space-y-3">
                      <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">Bento</h3>
                      <div className="p-3 bg-white border border-gray-200 rounded-xl">
                        <label htmlFor={`${settingsId}-project-name`} className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">Project Name</label>
                        <input
                          type="text"
                          id={`${settingsId}-project-name`}
                          value={bentoName || ''}
                          onChange={(e) => onBentoNameChange(e.target.value)}
                          className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm font-medium text-gray-800 focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 focus:outline-none transition-all"
                          placeholder="My Bento"
                        />
                        <p className="text-[10px] text-gray-400 mt-1.5">Used as filename when exporting JSON</p>
                      </div>
                    </section>
                  )}

                  {/* Profile */}
                  <section className="space-y-4">
                    <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">Profile</h3>
                    <div className="flex flex-col sm:flex-row items-start gap-4">
                      <div className="shrink-0">
                        <div className="w-16 h-16 rounded-2xl overflow-hidden bg-gray-100 ring-2 ring-white shadow-lg">
                          {avatarSource(profile.avatarUrl) ? (
                            <img src={profile.avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                          ) : (
                            <span className="grid h-full place-items-center text-xl font-bold text-violet-700">
                              {Array.from(profile.name)[0]}
                            </span>
                          )}
                        </div>
                        <input
                          ref={avatarInputRef}
                          type="file"
                          className="hidden"
                          accept="image/*"
                          onChange={e => readImage('avatar', e.currentTarget)}
                        />
                        <div className="mt-3 flex gap-2">
                          <button
                            type="button"
                            onClick={() => avatarInputRef.current?.click()}
                            className="px-3 py-2 rounded-xl bg-white border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 transition-colors inline-flex items-center gap-2"
                          >
                            <Upload size={14} />
                            Upload
                          </button>
                          <button
                            type="button"
                            onClick={() => setAvatar('')}
                            className="px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-100 transition-colors"
                          >
                            Reset
                          </button>
                        </div>
                      </div>

                      <div className="w-full min-w-0 sm:flex-1 space-y-3">
                        <div>
                          <label htmlFor={`${settingsId}-name`} className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Name</label>
                          <input
                            id={`${settingsId}-name`}
                            value={profile.name}
                            onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                            className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 focus:ring-2 focus:ring-black/5 focus:border-black focus:outline-none transition-all font-semibold text-gray-800"
                            placeholder="Your name"
                          />
                        </div>
                        <div>
                          <label htmlFor={`${settingsId}-avatar`} className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Avatar URL</label>
                          <input
                            id={`${settingsId}-avatar`}
                            value={avatarSource(profile.avatarUrl)}
                            onChange={e => setAvatar(e.target.value)}
                            className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 focus:ring-2 focus:ring-black/5 focus:border-black focus:outline-none transition-all font-mono text-xs text-gray-700"
                            placeholder="/images/avatar.jpg or https://..."
                          />
                          <p className="text-[10px] text-gray-400 mt-1">Enter a path or URL instead of uploading to avoid base64 encoding</p>
                        </div>
                        <div>
                          <label htmlFor={`${settingsId}-bio`} className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">Bio</label>
                          <textarea
                            id={`${settingsId}-bio`}
                            value={profile.bio}
                            onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
                            className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 focus:ring-2 focus:ring-black/5 focus:border-black focus:outline-none transition-all font-medium text-gray-700 h-24 resize-none"
                            placeholder="A short bio…"
                          />
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* Branding */}
                  <section className="space-y-3">
                    <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">Branding</h3>
                    <div className="flex items-center justify-between gap-4 p-3 bg-white border border-gray-200 rounded-xl">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">Show OpenBento credit</p>
                        <p className="text-xs text-gray-400">Displays the OpenBento footer in the builder and export.</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setProfile({ ...profile, showBranding: !(profile.showBranding !== false) })}
                        className={`relative inline-flex shrink-0 h-7 w-12 items-center rounded-full transition-colors ${
                          profile.showBranding !== false ? 'bg-gray-900' : 'bg-gray-200'
                        }`}
                        aria-pressed={profile.showBranding !== false}
                        aria-label="Toggle OpenBento branding"
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                            profile.showBranding !== false ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Social icons in header */}
                    <div className="flex items-center justify-between gap-4 p-3 bg-white border border-gray-200 rounded-xl">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">Social icons in header</p>
                        <p className="text-xs text-gray-400">Display your social icons under your name and bio.</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setProfile({ ...profile, showSocialInHeader: !profile.showSocialInHeader })}
                        className={`relative inline-flex shrink-0 h-7 w-12 items-center rounded-full transition-colors ${
                          profile.showSocialInHeader ? 'bg-gray-900' : 'bg-gray-200'
                        }`}
                        aria-pressed={profile.showSocialInHeader}
                        aria-label="Toggle social icons in header"
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                            profile.showSocialInHeader ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Show follower count */}
                    {profile.showSocialInHeader && (
                      <div className="flex items-center justify-between gap-4 p-3 bg-white border border-gray-200 rounded-xl ml-4">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-gray-900">Show follower count</p>
                          <p className="text-xs text-gray-400">Display follower numbers next to icons (e.g., 220k).</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setProfile({ ...profile, showFollowerCount: !profile.showFollowerCount })}
                          className={`relative inline-flex shrink-0 h-7 w-12 items-center rounded-full transition-colors ${
                            profile.showFollowerCount ? 'bg-gray-900' : 'bg-gray-200'
                          }`}
                          aria-pressed={profile.showFollowerCount}
                          aria-label="Toggle follower count"
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                              profile.showFollowerCount ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    )}
                  </section>

                  {/* Background Section */}
                  <section className="space-y-4">
                    <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">Background</h3>

                    {/* Background Color */}
                    <div className="space-y-3">
                      <label htmlFor={`${settingsId}-color`} className="block text-sm font-medium text-gray-700">Background Color</label>

                      {/* Color picker + Hex input row */}
                      <div className="flex items-center gap-3">
                        {/* Native color picker - large clickable area */}
                        <div className="relative">
                          <input
                            type="color"
                            id={`${settingsId}-color`}
                            value={profile.backgroundColor || '#F7F7F7'}
                            onChange={(e) => setBackgroundColor(e.target.value)}
                            className="w-12 h-12 rounded-xl border-2 border-gray-200 cursor-pointer hover:border-violet-400 transition-colors"
                            title="Open color picker"
                          />
                        </div>

                        {/* Hex input */}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm text-gray-400 font-mono">#</span>
                            <input
                              type="text"
                              aria-label="Background color hex"
                              value={(profile.backgroundColor || '#F7F7F7').replace('#', '')}
                              onChange={(e) => {
                                let val = e.target.value.replace(/[^0-9a-fA-F]/g, '').slice(0, 6);
                                if (val.length >= 3) {
                                  setBackgroundColor(`#${val}`);
                                }
                              }}
                              placeholder="F7F7F7"
                              className="min-w-0 flex-1 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm font-mono uppercase focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                              maxLength={6}
                            />
                          </div>
                        </div>

                        {/* Preview swatch */}
                        <div
                          className="shrink-0 w-12 h-12 rounded-xl border-2 border-gray-200 shadow-inner"
                          style={{ backgroundColor: profile.backgroundColor || '#F7F7F7' }}
                          title={profile.backgroundColor || '#F7F7F7'}
                        />
                      </div>

                      {/* Preset colors */}
                      <div className="flex gap-2 flex-wrap">
                        {['#F7F7F7', '#ffffff', '#f0f0f0', '#e5e5e5', '#1a1a1a', '#0a0a0a', '#1e293b', '#0f172a', '#fef3c7', '#dbeafe', '#dcfce7', '#fce7f3'].map((color) => (
                          <button
                            key={color}
                            type="button"
                            onClick={() => setBackgroundColor(color)}
                            className={`w-7 h-7 rounded-lg border-2 transition-all ${
                              profile.backgroundColor === color && !profile.backgroundImage
                                ? 'border-violet-500 scale-110 shadow-md'
                                : 'border-gray-200 hover:border-gray-400'
                            }`}
                            style={{ backgroundColor: color }}
                            title={color}
                          />
                        ))}
                      </div>
                    </div>

                    {/* Background Image */}
                    <div className="space-y-2">
                      <label htmlFor={`${settingsId}-background`} className="block text-sm font-medium text-gray-700">Background Image</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          id={`${settingsId}-background`}
                          value={profile.backgroundImage || ''}
                          onChange={e => setBackground(e.target.value || undefined)}
                          placeholder="https://example.com/image.jpg"
                          className="min-w-0 flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                        />
                        <label className="relative px-3 py-2 bg-gray-100 hover:bg-gray-200 rounded-lg cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-violet-500">
                          <Upload size={16} className="text-gray-600" />
                          <input
                            type="file"
                            accept="image/*"
                            aria-label="Upload background image"
                            className="sr-only"
                            onChange={e => readImage('background', e.currentTarget)}
                          />
                        </label>
                        {profile.backgroundImage && (
                          <button
                            type="button"
                            onClick={() => setBackground()}
                            className="px-3 py-2 bg-red-50 hover:bg-red-100 rounded-lg text-red-600 transition-colors"
                            title="Remove background image"
                          >
                            <X size={16} />
                          </button>
                        )}
                      </div>
                      {profile.backgroundImage && (
                        <div className="relative w-full h-24 rounded-lg overflow-hidden border border-gray-200">
                          <img src={profile.backgroundImage} alt="Background preview" className="w-full h-full object-cover" />
                        </div>
                      )}
                    </div>

                    {/* Background Blur (only when image is set) */}
                    {profile.backgroundImage && (
                      <div className="space-y-2">
                        <div className="flex justify-between items-center">
                          <label htmlFor={`${settingsId}-blur`} className="block text-sm font-medium text-gray-700">Blur Amount</label>
                          <span className="text-xs text-gray-400">{profile.backgroundBlur || 0}px</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="20"
                          id={`${settingsId}-blur`}
                          value={profile.backgroundBlur || 0}
                          onChange={(e) => setProfile({ ...profile, backgroundBlur: parseInt(e.target.value) })}
                          className="w-full accent-violet-500"
                        />
                      </div>
                    )}
                  </section>
                </>
              )}

              {/* SOCIAL TAB */}
              {activeTab === 'social' && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">Social Accounts</h3>
                    <button
                      ref={addSocialRef}
                      type="button"
                      onClick={() => {
                        // Set newPlatform to first available platform not already added
                        const availablePlatforms = SOCIAL_PLATFORM_OPTIONS.filter(
                          opt => !socialAccounts.some(acc => acc.platform === opt.id)
                        );
                        if (availablePlatforms.length > 0) {
                          setNewPlatform(availablePlatforms[0].id);
                        }
                        setIsAddingSocial(true);
                      }}
                      className="flex items-center gap-1 text-xs font-semibold text-violet-600 hover:text-violet-700 transition-colors"
                    >
                      <Plus size={14} />
                      Add
                    </button>
                  </div>

                  <div className="space-y-2">
                    {socialAccounts.length === 0 && !isAddingSocial && (
                      <p className="text-sm text-gray-400 text-center py-4 bg-gray-50 rounded-xl border border-dashed border-gray-200">
                        No social accounts configured yet
                      </p>
                    )}

                    {socialAccounts.map((account) => {
                      const option = getSocialPlatformOption(account.platform);
                      if (!option) return null;
                      const BrandIcon = option.brandIcon;
                      const FallbackIcon = option.icon;
                      const url = buildSocialUrl(account.platform, account.handle);

                      return (
                        <div
                          key={account.platform}
                          className="flex flex-wrap sm:flex-nowrap items-center gap-3 p-3 bg-white border border-gray-200 rounded-xl group"
                        >
                          <div className="w-9 h-9 rounded-lg bg-gray-100 flex items-center justify-center shrink-0">
                            {BrandIcon ? (
                              <BrandIcon size={18} style={{ color: option.brandColor }} />
                            ) : (
                              <FallbackIcon size={18} className="text-gray-600" />
                            )}
                          </div>
                          <div className="w-[calc(100%-3rem)] sm:w-auto sm:flex-1 min-w-0">
                            <p className="text-sm font-semibold text-gray-900">{option.label}</p>
                            <input
                              type="text"
                              aria-label={`${option.label} handle`}
                              value={account.handle}
                              onChange={(e) => updateSocialHandle(account.platform, e.target.value)}
                              placeholder={option.placeholder}
                              className="w-full text-xs text-gray-500 bg-transparent border-none p-0 focus:outline-none focus:ring-2 focus:ring-violet-500"
                            />
                          </div>
                          <div className="shrink-0 w-20">
                            <input
                              type="text"
                              aria-label={`${option.label} followers`}
                              inputMode="numeric"
                              aria-invalid={invalidCount === account.platform}
                              value={account.followerCount ?? ''}
                              onChange={(e) => updateFollowerCount(account.platform, e.target.value)}
                              placeholder="Followers"
                              className="w-full text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-right focus:outline-none focus:ring-1 focus:ring-violet-500"
                            />
                            {invalidCount === account.platform ? (
                              <p role="alert" className="break-words text-xs text-red-700 mt-1">
                                Enter a whole number from 0 to 9,007,199,254,740,991.
                              </p>
                            ) : account.followerCount != null && (
                              <p className="text-[9px] text-gray-400 text-right mt-0.5">{formatFollowerCount(account.followerCount)}</p>
                            )}
                          </div>
                          {url && (
                            <a
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-gray-400 hover:text-violet-600 truncate max-w-[120px]"
                              title={url}
                            >
                              Preview
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => removeSocialAccount(account.platform)}
                            className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg sm:opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all"
                            aria-label={`Remove ${option.label}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      );
                    })}

                    {isAddingSocial && (
                      <div className="p-3 bg-violet-50 border border-violet-200 rounded-xl space-y-3">
                        <div className="flex gap-2">
                          <select
                            aria-label="Social platform"
                            value={newPlatform}
                            onChange={(e) => setNewPlatform(e.target.value as SocialPlatform)}
                            className="min-w-0 flex-1 bg-white border border-gray-200 rounded-lg px-3 py-2 text-sm font-medium text-gray-800 focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 focus:outline-none"
                          >
                            {SOCIAL_PLATFORM_OPTIONS.filter(
                              opt => !socialAccounts.some(acc => acc.platform === opt.id)
                            ).map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <input
                          ref={newHandleRef}
                          type="text"
                          aria-label="Social handle"
                          value={newHandle}
                          onChange={(e) => setNewHandle(e.target.value)}
                          placeholder={getSocialPlatformOption(newPlatform)?.placeholder || 'yourhandle'}
                          className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 focus:outline-none"
                          onKeyDown={(event) => {
                            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                            event.preventDefault();
                            addSocialAccount();
                          }}
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={finishAddingSocial}
                            className="flex-1 py-2 bg-white border border-gray-200 text-gray-600 rounded-lg text-sm font-semibold hover:bg-gray-50 transition-colors"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={addSocialAccount}
                            disabled={!newHandle.trim()}
                            className="flex-1 py-2 bg-violet-600 text-white rounded-lg text-sm font-semibold hover:bg-violet-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            Add Account
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* ANALYTICS TAB */}
              {activeTab === 'analytics' && (
                <section className="space-y-6">
                  <div>
                    <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Supabase Analytics</h3>
                    <p className="text-sm text-gray-500">
                      Track page views and clicks on your exported bento. This requires a Supabase project.
                    </p>
                  </div>

                  {/* Status indicator */}
                  {savedConfig?.projectUrl && (
                    <div className="p-4 bg-green-50 border border-green-200 rounded-xl flex items-center gap-3">
                      <CheckCircle size={20} className="text-green-600 flex-shrink-0" />
                      <div>
                        <p className="text-sm font-medium text-green-800">Analytics configured</p>
                        <p className="text-xs text-green-600">{savedConfig.projectUrl}</p>
                      </div>
                    </div>
                  )}

                  {/* Setup instructions */}
                  <div className="p-4 bg-gray-50 rounded-xl space-y-2">
                    <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                      <Database size={16} />
                      Setup Instructions
                    </h4>
                    <ol className="text-xs text-gray-600 space-y-1 list-decimal list-inside">
                      <li>Create a Supabase project at <a href="https://supabase.com" target="_blank" rel="noopener" className="text-violet-600 underline">supabase.com</a></li>
                      <li>Copy your Project URL (e.g., https://xxx.supabase.co)</li>
                      {import.meta.env.DEV && <li>Enter the database password only when setting up the table.</li>}
                      <li>Copy your Publishable Key (Settings → API → anon public)</li>
                      <li>Save the configuration after setting up the database locally.</li>
                    </ol>
                    <p className="text-xs text-amber-600 mt-2">
                      Run database setup in development mode. Only the project URL and public key are included on the exported site.
                    </p>
                  </div>

                  {/* Setup form */}
                  <div className="space-y-4">
                    <div>
                      <label htmlFor={`${settingsId}-project-url`} className="block text-xs font-semibold text-gray-600 mb-1.5">
                        Supabase Project URL
                      </label>
                      <input
                        type="text"
                        id={`${settingsId}-project-url`}
                        value={supabaseProjectUrl}
                        onChange={(e) => setSupabaseProjectUrl(e.target.value)}
                        placeholder="https://xxxxx.supabase.co"
                        className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-violet-500 focus:border-transparent focus:bg-white transition-all"
                      />
                    </div>

                    {import.meta.env.DEV && <div>
                      <label htmlFor={`${settingsId}-password`} className="block text-xs font-semibold text-gray-600 mb-1.5">
                        Database Password
                      </label>
                      <input
                        type="password"
                        id={`${settingsId}-password`}
                        value={supabaseDbPassword}
                        onChange={(e) => setSupabaseDbPassword(e.target.value)}
                        placeholder="Your Supabase DB password"
                        className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-violet-500 focus:border-transparent focus:bg-white transition-all"
                      />
                      <p className="text-xs text-gray-400 mt-1">Used only for setup, not stored.</p>
                    </div>}

                    <div>
                      <label htmlFor={`${settingsId}-public-key`} className="block text-xs font-semibold text-gray-600 mb-1.5">
                        Publishable Key (anon public)
                      </label>
                      <input
                        type="text"
                        id={`${settingsId}-public-key`}
                        value={supabaseAnonKey}
                        onChange={(e) => setSupabaseAnonKey(e.target.value)}
                        placeholder="eyJhbGciOiJIUzI1NiIs..."
                        className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-violet-500 focus:border-transparent focus:bg-white transition-all font-mono text-xs"
                      />
                      <p className="text-xs text-gray-400 mt-1">Safe to use in client-side code. Never use the secret/service_role key here.</p>
                    </div>

                    {/* Save Config button */}
                    <button
                      type="button"
                      onClick={saveConfig}
                      disabled={!supabaseProjectUrl || !supabaseAnonKey}
                      className="w-full py-3 bg-gray-900 text-white rounded-xl font-bold hover:bg-black transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                      <CheckCircle size={18} />
                      Save Config
                    </button>

                    {import.meta.env.DEV && <button
                      type="button"
                      onClick={handleSupabaseSetup}
                      disabled={setupLoading || !supabaseProjectUrl || !supabaseDbPassword || !isPublicKey(supabaseAnonKey.trim())}
                      className="w-full py-2.5 bg-violet-100 text-violet-700 rounded-xl font-semibold hover:bg-violet-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm"
                    >
                      {setupLoading ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          Setting up...
                        </>
                      ) : (
                        <>
                          <Database size={16} />
                          Set up or update database
                        </>
                      )}
                    </button>}
                  </div>

                  {/* Result */}
                  {setupResult && (
                    <div role="status" className={`p-4 rounded-xl ${setupResult.ok ? 'bg-green-50 border border-green-200' : 'bg-red-50 border border-red-200'}`}>
                      <div className="flex items-center gap-2 mb-2">
                        {setupResult.ok ? (
                          <CheckCircle size={18} className="text-green-600" />
                        ) : (
                          <AlertCircle size={18} className="text-red-600" />
                        )}
                        <span className={`text-sm font-medium ${setupResult.ok ? 'text-green-800' : 'text-red-800'}`}>
                          {setupResult.message}
                        </span>
                      </div>
                      {setupResult.logs && (
                        <div className="mt-2 p-2 bg-black/5 rounded text-xs font-mono text-gray-600 max-h-32 overflow-auto">
                          {setupResult.logs.map((log, i) => <div key={i}>{log}</div>)}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Enable toggle */}
                  <div className="pt-4 border-t border-gray-100">
                    <label className="flex items-center justify-between cursor-pointer">
                      <span className="text-sm font-medium text-gray-700">Enable Analytics on Export</span>
                      <input
                        type="checkbox"
                        checked={profile.analytics?.enabled || false}
                        onChange={(e) => setProfile({
                          ...profile,
                          analytics: {
                            ...profile.analytics,
                            enabled: e.target.checked,
                            supabaseUrl: supabaseProjectUrl || profile.analytics?.supabaseUrl,
                            anonKey: supabaseAnonKey || profile.analytics?.anonKey,
                          }
                        })}
                        className="w-5 h-5 rounded text-violet-600 border-gray-300 focus:ring-violet-500"
                      />
                    </label>
                    <p className="text-xs text-gray-400 mt-1">
                      When enabled, your exported page will track views and clicks.
                    </p>
                  </div>
                </section>
              )}

              {/* JSON TAB */}
              {activeTab === 'json' && (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">Raw Configuration</h3>
                      <p className="text-xs text-gray-600 mt-1">Changes remain in this dialog until you apply them.</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleJsonSave}
                      disabled={!jsonDraft}
                      className="disabled:opacity-50 px-4 py-2 bg-violet-600 text-white rounded-lg text-xs font-semibold hover:bg-violet-700 transition-colors"
                    >
                      Apply Changes
                    </button>
                  </div>

                  {jsonDraft && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-700">
                      <p role="status">{jsonDraft.base !== currentJSON
                        ? 'Settings changed since you started editing. Unrelated changes will be kept.'
                        : 'Unapplied JSON changes'}</p>
                      <button type="button" className="underline" onClick={() => {
                        if (!confirm('Discard JSON edits and reload the current configuration?')) return;
                        setJsonDraft(null);
                        setJsonError(null);
                      }}>Reload current settings</button>
                    </div>
                  )}

                  {jsonError && (
                    <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-600">
                      {jsonError}
                    </div>
                  )}

                  <textarea
                    aria-label="Raw Configuration"
                    value={jsonDraft?.text ?? currentJSON}
                    onChange={event => {
                      const text = event.target.value;
                      setJsonDraft(previous => text === currentJSON ? null : { base: previous?.base ?? currentJSON, text });
                      setJsonError(null);
                    }}
                    className="w-full h-[400px] bg-gray-900 text-green-400 font-mono text-xs p-4 rounded-xl border-0 focus:ring-2 focus:ring-violet-500 focus:outline-none resize-none"
                    spellCheck={false}
                  />

                  <div className="text-xs text-gray-400 space-y-1">
                    <p><strong>Structure:</strong></p>
                    <ul className="list-disc list-inside space-y-0.5 text-gray-500">
                      <li><code>name</code>: Bento project name</li>
                      <li><code>profile</code>: User profile (name, bio, avatarUrl, etc.)</li>
                      <li><code>blocks</code>: Array of blocks with gridColumn, gridRow, colSpan, rowSpan</li>
                    </ul>
                  </div>
                </section>
              )}
            </div>

            {/* Footer */}
            <div className="shrink-0 p-2 sm:p-6 sm:pt-4 [@media(max-height:440px)]:py-1 border-t border-gray-100">
              {dirty && activeTab !== 'json' && (
                <p role="status" className="mb-2 text-sm text-gray-700">Raw JSON has unapplied changes.</p>
              )}
              <button
                ref={footerRef}
                type="button"
                onClick={requestClose}
                className="w-full py-3 bg-gray-900 text-white rounded-xl font-bold hover:bg-black transition-colors shadow-sm"
              >
                Close
              </button>
            </div>
          </motion.div>

          <ImageCropModal
            isOpen={!!pendingAvatarSrc}
            src={pendingAvatarSrc || ''}
            title="Crop profile photo"
            onCancel={() => setPendingAvatarSrc(null)}
            onConfirm={(dataUrl) => {
              setProfile((prev) => ({ ...prev, avatarUrl: dataUrl }));
              setPendingAvatarSrc(null);
            }}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default SettingsModal;
