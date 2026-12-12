import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { X, Circle, Square, RectangleHorizontal, Sun, Minus, UserRound } from 'lucide-react';
import type { AvatarStyle } from '../types';

type AvatarStyleModalProps = {
  isOpen: boolean;
  onClose: () => void;
  avatarUrl: string;
  initial?: string;
  style: AvatarStyle;
  onStyleChange: (style: AvatarStyle) => void;
};

const shapes = [
  { value: 'circle', icon: Circle, label: 'Circle', radius: 'rounded-full' },
  { value: 'rounded', icon: RectangleHorizontal, label: 'Rounded', radius: 'rounded-2xl' },
  { value: 'square', icon: Square, label: 'Square', radius: 'rounded-none' },
] as const;

const colors = [
  ['White', '#ffffff'], ['Black', '#000000'], ['Indigo', '#6366f1'],
  ['Pink', '#ec4899'], ['Emerald', '#10b981'], ['Amber', '#f59e0b'],
];

const focusStyle = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700';

const StyleDialog = ({
  onClose,
  avatarUrl,
  initial,
  style,
  onStyleChange,
}: Omit<AvatarStyleModalProps, 'isOpen'>) => {
  const [draft, setDraft] = useState<AvatarStyle>(() => ({
    ...style,
    borderWidth: Math.min(32, Math.max(0, style.borderWidth ?? 3)),
    borderColor: style.borderColor || '#ffffff',
  }));
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const applyRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const opener = document.activeElement;
    const overflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  const update = (changes: Partial<AvatarStyle>) => {
    setDraft(previous => ({ ...previous, ...changes }));
  };

  const handleTab = (event: React.KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target === (event.shiftKey ? closeRef.current : applyRef.current)) {
      event.preventDefault();
      (event.shiftKey ? applyRef.current : closeRef.current)?.focus();
    }
  };

  const radius = shapes.find(item => item.value === draft.shape)?.radius;
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-modal="true"
      onKeyDown={handleTab}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-md overflow-y-auto overscroll-contain rounded-2xl bg-white p-0 text-gray-900 shadow-2xl backdrop:bg-black/60"
    >
      <div className="flex max-h-[calc(100dvh-1rem)] min-w-0 flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-gray-100 bg-gray-50 p-3 sm:gap-4 sm:p-5">
          <div
            className={`grid size-20 shrink-0 place-items-center overflow-hidden bg-gray-200 text-3xl font-semibold text-gray-600 sm:size-24 ${radius} ${draft.shadow ? 'shadow-xl' : ''}`}
            style={{ border: draft.border ? `${draft.borderWidth}px solid ${draft.borderColor}` : 'none' }}
          >
            {avatarUrl.trim() ? (
              <img src={avatarUrl} alt="Profile photo preview" className="h-full w-full object-cover" />
            ) : (
              initial || <UserRound aria-hidden size={32} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-bold sm:text-lg">Photo Style</h2>
            <p className="text-sm text-gray-600">Live preview</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close photo style"
            className={`rounded-full p-2 text-gray-600 hover:bg-gray-200 ${focusStyle}`}
          >
            <X aria-hidden size={20} />
          </button>
        </header>

        <div className="min-h-24 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5">
          <fieldset className="min-w-0">
            <legend className="mb-2 text-xs font-bold uppercase tracking-wider text-gray-600">Shape</legend>
            <div className="grid grid-cols-3 gap-2">
              {shapes.map(({ value, icon: Icon, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={draft.shape === value}
                  onClick={() => update({ shape: value })}
                  className={`flex min-w-0 flex-col items-center gap-1 rounded-xl border-2 px-1 py-3 text-xs font-semibold transition-colors ${focusStyle} ${
                    draft.shape === value
                      ? 'border-violet-500 bg-violet-50 text-violet-700'
                      : 'border-gray-200 text-gray-600 hover:border-gray-300'
                  }`}
                >
                  <Icon aria-hidden size={20} />
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          {([
            { key: 'shadow', label: 'Drop shadow', icon: Sun },
            { key: 'border', label: 'Border', icon: Minus },
          ] as const).map(({ key, label, icon: Icon }) => (
            <button
              type="button"
              key={key}
              role="switch"
              aria-checked={draft[key]}
              onClick={() => update({ [key]: !draft[key] })}
              className={`flex w-full items-center gap-3 rounded-xl bg-gray-50 p-3 text-sm font-semibold text-gray-700 hover:bg-gray-100 ${focusStyle}`}
            >
              <Icon aria-hidden size={18} className="text-gray-500" />
              {label}
              <span aria-hidden className={`ml-auto h-6 w-11 shrink-0 rounded-full p-0.5 ${draft[key] ? 'bg-violet-600' : 'bg-gray-400'}`}>
                <span className={`block size-5 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none ${draft[key] ? 'translate-x-5' : ''}`} />
              </span>
            </button>
          ))}

          {draft.border && (
            <>
              <fieldset className="min-w-0">
                <legend className="mb-2 text-sm font-semibold text-gray-700">Border color</legend>
                <div className="flex flex-wrap gap-2 p-1">
                  {colors.map(([name, color]) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={name}
                      title={name}
                      aria-pressed={draft.borderColor?.toLowerCase() === color}
                      onClick={() => update({ borderColor: color })}
                      className={`size-8 rounded-full border border-gray-300 aria-pressed:ring-2 aria-pressed:ring-violet-600 aria-pressed:ring-offset-2 ${focusStyle}`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </fieldset>
              <label className="block text-sm font-semibold text-gray-700">
                Border width
                <span aria-hidden className="float-right tabular-nums">{draft.borderWidth} px</span>
                <input
                  type="range"
                  min={0}
                  max={32}
                  value={draft.borderWidth}
                  aria-valuetext={`${draft.borderWidth} pixels`}
                  onChange={event => update({ borderWidth: event.target.valueAsNumber })}
                  className={`mt-1 block h-8 w-full accent-violet-600 ${focusStyle}`}
                />
              </label>
            </>
          )}
        </div>

        <footer className="flex shrink-0 gap-2 border-t border-gray-100 p-3 sm:p-4">
          <button type="button" onClick={onClose} className={`rounded-xl px-4 py-2.5 font-semibold text-gray-700 hover:bg-gray-100 ${focusStyle}`}>
            Cancel
          </button>
          <button
            ref={applyRef}
            type="button"
            onClick={() => {
              onStyleChange(draft);
              onClose();
            }}
            className={`flex-1 rounded-xl bg-gray-900 py-2.5 font-bold text-white hover:bg-black ${focusStyle}`}
          >
            Apply
          </button>
        </footer>
      </div>
    </dialog>
  );
};

// Mount a fresh draft for each edit, even if the parent recreates its style object.
const AvatarStyleModal = ({ isOpen, ...props }: AvatarStyleModalProps) =>
  isOpen ? <StyleDialog {...props} /> : null;

export default AvatarStyleModal;
