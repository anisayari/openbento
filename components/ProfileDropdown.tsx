import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { SavedBento } from '../types';
import { getAllBentos, createBento, deleteBento, setActiveBentoId } from '../services/storageService';
import { ChevronDown, Plus, FolderOpen, Check, Trash2 } from 'lucide-react';

interface ProfileDropdownProps {
  activeBentoId: string;
  activeBentoName: string;
  onBentoChange: (bento: SavedBento) => void;
  disabled?: boolean;
}

const saveWarning = 'Download a backup of your changes before switching bentos.';
const focusStyle = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600';

const ProfileDropdown: React.FC<ProfileDropdownProps> = ({
  activeBentoId,
  activeBentoName,
  onBentoChange,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [bentos, setBentos] = useState<SavedBento[] | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');
  const id = useId();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const createRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  const returnToCreate = useRef(false);

  // The storage service also returns [] for an unreadable collection. An open
  // project should have a saved entry, so never overwrite that state as empty.
  const readBentos = () => {
    try {
      const items = getAllBentos();
      if (items.length || !activeBentoId) return items;
    } catch {
      // Storage access can be disabled by the browser.
    }
    return null;
  };

  const refresh = () => {
    setBentos(readBentos());
    setError('');
  };

  const open = () => {
    if (disabled) return;
    refresh();
    setIsCreating(!!newName);
    setIsOpen(true);
  };

  const close = (restoreFocus = true) => {
    // Only successful creation or explicit cancellation clears the draft.
    setIsOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    if (disabled) {
      setIsOpen(false);
      dropdownRef.current?.focus();
      return;
    }
    if (!bentos) retryRef.current?.focus();
    else if (isCreating) inputRef.current?.focus();
    else if (returnToCreate.current) {
      returnToCreate.current = false;
      createRef.current?.focus();
    }
    else (currentRef.current ?? createRef.current)?.focus();
  }, [isOpen, disabled, bentos, isCreating]);

  useEffect(() => {
    if (!isOpen) return;
    const dismiss = (event: Event) => {
      if (!dropdownRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [isOpen]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || disabled) return;
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (event.target === triggerRef.current) {
      event.preventDefault();
      if (!isOpen) open();
      else (inputRef.current ?? currentRef.current ?? retryRef.current ?? createRef.current)?.focus();
      return;
    }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-bento]'));
    const index = items.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();
    const next = index + (event.key === 'ArrowDown' ? 1 : -1);
    items[(next + items.length) % items.length].focus();
  };

  const select = (bento: SavedBento) => {
    if (bento.id !== activeBentoId) onBentoChange(bento);
    close();
  };

  const handleCreate = (event: React.FormEvent) => {
    event.preventDefault();
    if (!newName.trim()) return;
    let created: SavedBento;
    try {
      created = createBento(newName.trim());
    } catch {
      setError('Couldn’t save this bento. Check your browser storage and try again.');
      inputRef.current?.focus();
      return;
    }
    setNewName('');
    select(created);
  };

  const handleDelete = (bento: SavedBento) => {
    if (!window.confirm(`Delete "${bento.name}"? This cannot be undone.`)) return;
    const current = readBentos();
    if (!current?.some(item => item.id === bento.id)) {
      setBentos(current);
      setError('This bento is no longer available.');
      return;
    }
    let remaining = current.filter(item => item.id !== bento.id);
    // Persist a replacement before removing the last project. A full storage
    // quota must leave the original available, even after confirmation.
    let replacement: SavedBento | undefined;
    let deleted = false;
    try {
      if (!remaining.length) {
        replacement = createBento('My Bento');
        remaining.push(replacement);
      }
      deleted = deleteBento(bento.id);
    } catch {
      // Reconcile partial storage writes below as well as a failed creation.
    }
    if (!deleted) {
      // Removing the active-ID key can fail after the list was already saved.
      const saved = readBentos();
      if (!saved?.length || saved.some(item => item.id === bento.id)) {
        if (replacement) setActiveBentoId(activeBentoId);
        setBentos(saved);
        setError('Couldn’t delete this bento. Check your browser storage and try again.');
        return;
      }
      remaining = saved;
    }
    setError('');
    setBentos(remaining);
    if (bento.id === activeBentoId) select(remaining[0]);
  };

  return (
    <div
      ref={dropdownRef}
      className="group min-w-0 flex-1 lg:relative lg:flex-initial"
      onKeyDown={handleKeyDown}
      tabIndex={disabled ? 0 : undefined}
      aria-describedby={disabled ? id + '-warning' : undefined}
    >
      <button
        type="button"
        ref={triggerRef}
        disabled={disabled}
        title={disabled ? saveWarning : activeBentoName}
        aria-expanded={isOpen && !disabled}
        aria-controls={isOpen && !disabled ? id : undefined}
        aria-label={`Switch bento, current: ${activeBentoName}`}
        onClick={() => isOpen ? close() : open()}
        className={`flex w-full min-w-0 items-center gap-1.5 rounded-full bg-gray-100 px-2 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:cursor-not-allowed sm:gap-2 sm:px-3 lg:max-w-[12rem] ${focusStyle}`}
      >
        <FolderOpen aria-hidden size={16} className="hidden shrink-0 text-gray-500 sm:block" />
        <span className="min-w-0 flex-1 truncate text-left">{activeBentoName}</span>
        <ChevronDown aria-hidden size={16} className={`shrink-0 text-gray-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      {disabled && (
        <span id={id + '-warning'} className="absolute inset-x-0 top-full z-50 mt-2 hidden rounded-xl border bg-white p-3 text-sm text-gray-700 shadow-lg group-hover:block group-focus-within:block lg:right-auto lg:w-72">
          {saveWarning}
        </span>
      )}

      {isOpen && !disabled && (
        <section
          id={id}
          aria-label="My Bentos"
          className="absolute inset-x-0 top-full z-50 mt-2 max-h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain rounded-2xl border border-gray-100 bg-white shadow-xl lg:right-auto lg:w-72"
        >
          <h3 className="border-b border-gray-100 bg-gray-50 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-gray-500">My Bentos</h3>
          {!bentos ? (
            <div className="p-4 text-sm">
              <p role="alert">Couldn’t load your bentos. Check your browser storage.</p>
              <button type="button" ref={retryRef} onClick={refresh} className={`mt-2 rounded-lg py-2 font-semibold text-blue-700 ${focusStyle}`}>Try again</button>
            </div>
          ) : (
            <>
              {error && <p role="alert" className="sticky top-0 z-10 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
              <ul className="max-h-60 overflow-y-auto">
                {bentos.map(bento => {
                  const active = bento.id === activeBentoId;
                  return (
                    <li key={bento.id} className={`flex min-w-0 items-center gap-2 px-3 py-2 hover:bg-gray-50 ${active ? 'bg-blue-50' : ''}`}>
                      <button
                        type="button"
                        ref={active ? currentRef : undefined}
                        data-bento
                        aria-current={active ? 'true' : undefined}
                        title={bento.name}
                        onClick={() => select(bento)}
                        className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg text-left ${focusStyle}`}
                      >
                        <span aria-hidden className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold ${active ? 'bg-blue-500 text-white' : 'bg-gray-100 text-gray-600'}`}>
                          {Array.from(bento.name)[0]?.toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-sm font-medium ${active ? 'text-blue-700' : 'text-gray-900'}`}>{bento.name}</span>
                          {Number.isFinite(bento.updatedAt) && (
                            <span className="block truncate text-xs text-gray-500">
                              Updated {new Date(bento.updatedAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}
                            </span>
                          )}
                        </span>
                        {active && <Check aria-hidden size={16} className="shrink-0 text-blue-600" />}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${bento.name}`}
                        title="Delete bento"
                        onClick={() => handleDelete(bento)}
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-red-50 hover:text-red-600 ${focusStyle}`}
                      >
                        <Trash2 aria-hidden size={16} />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="border-t border-gray-100">
                {isCreating ? (
                  <form onSubmit={handleCreate} className="p-3">
                    <input
                      ref={inputRef}
                      type="text"
                      aria-label="Bento name"
                      value={newName}
                      onChange={event => setNewName(event.target.value)}
                      placeholder="Bento name..."
                      className="w-full min-w-0 rounded-lg border border-gray-200 px-3 py-2 text-base focus:border-transparent focus:outline-none focus:ring-2 focus:ring-blue-500 sm:text-sm"
                    />
                    <div className="mt-2 flex gap-2">
                      <button type="submit" disabled={!newName.trim()} className={`flex-1 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 ${focusStyle}`}>Create</button>
                      <button
                        type="button"
                        onClick={() => {
                          returnToCreate.current = true;
                          setNewName('');
                          setError('');
                          setIsCreating(false);
                        }}
                        className={`rounded-lg px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 ${focusStyle}`}
                      >Cancel</button>
                    </div>
                  </form>
                ) : (
                  <button
                    ref={createRef}
                    type="button"
                    onClick={() => {
                      setError('');
                      setIsCreating(true);
                    }}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 ${focusStyle} focus-visible:-outline-offset-4`}
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-900"><Plus aria-hidden size={16} className="text-white" /></span>
                    <span className="text-sm font-medium text-gray-700">New Bento</span>
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
};

export default ProfileDropdown;
