import React, { useState, useEffect, useCallback, useRef } from 'react';
import { UserProfile, BlockData, BlockType, SavedBento, AvatarStyle } from '../types';
import Block from './Block';
import { avatarSource } from '../constants';
import {
  GRID_COLS, MAX_GRID_ROW, clamp, byPosition, migrateBlocksToNewGrid, blocksOverlap, getOccupiedCells,
  findNextAvailablePosition, ensureBlocksHavePositions, resizeBlockAndResolve, reflowGrid, resolveOverlaps,
} from '../services/grid';
import GridGaps from './GridGaps';
import { applyMediaPatch } from '../services/editorChanges';
import EditorSidebar from './EditorSidebar';
import ProfileDropdown from './ProfileDropdown';
import ImageCropModal from './ImageCropModal';
import AvatarStyleModal from './AvatarStyleModal';
import type { ExportDeploymentTarget } from '../services/exportService';
import { initializeApp, saveBentoEdits, importBentoFromJSON, setActiveBentoId, downloadBentoJSON, loadBentoFromFile, GRID_VERSION } from '../services/storageService';
import { getSocialPlatformOption, buildSocialUrl, formatFollowerCount } from '../socialPlatforms';
import { Download, Layout, Share2, X, Check, Plus, Eye, Smartphone, Monitor, Home, Globe, BarChart3, RefreshCw, AlertTriangle, Settings, Upload, FileDown, Camera, Pencil, Palette } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const SettingsModal = React.lazy(() => import('./SettingsModal'));

interface BuilderProps {
  onBack?: () => void;
}

type DragSession = {
  startPointerX: number;
  startPointerY: number;
  startLeft: number;
  startTop: number;
  blockWidth: number;
  blockHeight: number;
  cellWidth: number;
  cellHeight: number;
};

const Builder: React.FC<BuilderProps> = ({ onBack }) => {
  // Load initial data from localStorage
  const [activeBento, setActiveBento] = useState<SavedBento | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [blocks, setBlocks] = useState<BlockData[]>([]);
  const [gridVersion, setGridVersion] = useState<number>(GRID_VERSION);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [stacked, setStacked] = useState(() => window.matchMedia('(width < 768px)').matches);
  const pendingCell = useRef<{ col: number; row: number } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const deployDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const query = window.matchMedia('(width < 768px)');
    const sync = () => setStacked(query.matches);
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  const [showDeployModal, setShowDeployModal] = useState(false);
  useEffect(() => {
    if (!showDeployModal || !deployDialog.current) return;
    const dialog = deployDialog.current;
    dialog.showModal();
    return () => dialog.close();
  }, [showDeployModal]);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showAvatarCropModal, setShowAvatarCropModal] = useState(false);
  const [showAvatarStyleModal, setShowAvatarStyleModal] = useState(false);
  const [pendingAvatarSrc, setPendingAvatarSrc] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'desktop' | 'mobile'>('desktop');
  const [isLoading, setIsLoading] = useState(true);

  const [deployTarget, setDeployTarget] = useState<ExportDeploymentTarget>(() => {
    try {
      const stored = localStorage.getItem('openbento_deploy_target');
      if (
        stored === 'vercel' ||
        stored === 'netlify' ||
        stored === 'github-pages' ||
        stored === 'docker' ||
        stored === 'vps' ||
        stored === 'heroku'
      ) {
        return stored;
      }
    } catch {
      // ignore
    }
    return 'vercel';
  });
  const [hasDownloadedExport, setHasDownloadedExport] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const [draggedBlockId, setDraggedBlockId] = useState<string | null>(null);
  const [dragOverBlockId, setDragOverBlockId] = useState<string | null>(null);
  const [dragOverSlotIndex, setDragOverSlotIndex] = useState<number | null>(null);
  const [resizingBlockId, setResizingBlockId] = useState<string | null>(null);
  const [extraRows, setExtraRows] = useState(0); // Extra rows added by user
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saved' | 'error' | 'conflict'>('idle');
  const [saveAttempt, setSaveAttempt] = useState(0);
  const unsaved = saveStatus === 'error' || saveStatus === 'conflict';
  const lastSaved = useRef<SavedBento | null>(null);

  const gridRef = useRef<HTMLElement | null>(null);
  // Track drag geometry so placement is based on block bounds, not cursor cell.
  const dragSessionRef = useRef<DragSession | null>(null);
  const resizeSessionRef = useRef<{
    blockId: string;
    startCol: number;
    startRow: number;
    lastColSpan: number;
    lastRowSpan: number;
  } | null>(null);

  // Inline editing state
  const [editingField, setEditingField] = useState<'name' | 'bio' | null>(null);
  const [tempName, setTempName] = useState('');
  const [tempBio, setTempBio] = useState('');
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const bioInputRef = useRef<HTMLTextAreaElement>(null);

  const pendingImport = useRef<AbortController | null>(null);
  const avatarReader = useRef<FileReader | null>(null);
  React.useLayoutEffect(() => () => {
    pendingImport.current?.abort();
  }, [activeBento, profile, blocks]);
  React.useLayoutEffect(() => () => {
    const old = avatarReader.current;
    avatarReader.current = null;
    old?.abort();
  }, [activeBento?.id]);

  const handleBentoChange = useCallback((bento: SavedBento) => {
    const { gridVersion: version = GRID_VERSION, blocks } = bento.data;
    const migrated = version < GRID_VERSION ? migrateBlocksToNewGrid(blocks) : blocks;
    pendingCell.current = null;
    setShowAvatarCropModal(false);
    setPendingAvatarSrc(null);
    setExtraRows(0);
    setIsSidebarOpen(false);
    setEditingField(null);
    lastSaved.current = bento;
    setActiveBentoId(bento.id);
    setActiveBento(bento);
    setProfile(bento.data.profile);
    setBlocks(ensureBlocksHavePositions(migrated));
    setGridVersion(GRID_VERSION);
    setEditingBlockId(null);
    setSaveStatus('idle');
  }, []);

  useEffect(() => {
    let cancelled = false;
    initializeApp()
      .then(bento => { if (!cancelled) handleBentoChange(bento); })
      .catch(() => { if (!cancelled) setSaveStatus('error'); })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
  }, [handleBentoChange]);

  // React may batch profile, name and grid changes. Persist one consistent snapshot
  // after rendering instead of writing stale data inside individual state updaters.
  useEffect(() => {
    if (!activeBento || !profile) return;
    const saved = lastSaved.current;
    if (!saved || saved.id !== activeBento.id) return;
    if (saved.name === activeBento.name && saved.data.profile === profile &&
        saved.data.blocks === blocks && saved.data.gridVersion === gridVersion) {
      setSaveStatus('idle');
      return;
    }
    const result = saveBentoEdits(saved, { profile, blocks, gridVersion }, activeBento.name);
    if (typeof result === 'string') {
      setSaveStatus(result);
      return;
    }
    lastSaved.current = result;
    setSaveStatus('saved');
    const timer = window.setTimeout(() => setSaveStatus('idle'), 1500);
    return () => window.clearTimeout(timer);
  }, [activeBento, profile, blocks, gridVersion, saveAttempt]);

  useEffect(() => {
    if (!unsaved || !activeBento) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved, activeBento]);

  const saveCopy = () => {
    if (!activeBento || !profile) return;
    try {
      handleBentoChange(importBentoFromJSON({ name: activeBento.name + ' (copy)', profile, blocks, gridVersion }));
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Could not save a copy. Download JSON instead.');
    }
  };

  const handleSetProfile = useCallback((newProfile: UserProfile | ((prev: UserProfile) => UserProfile)) => {
    setProfile(prev => typeof newProfile === 'function' ? newProfile(prev!) : newProfile);
  }, []);

  const handleSetBlocks = useCallback((newBlocks: BlockData[] | ((prev: BlockData[]) => BlockData[])) => {
    setBlocks(prev => {
      const updated = typeof newBlocks === 'function' ? newBlocks(prev) : newBlocks;
      return resolveOverlaps(ensureBlocksHavePositions(updated));
    });
  }, []);

  const addBlock = (type: BlockType) => {
    // This placement belongs to one open editor, never another profile or tab.
    const gridPosition = pendingCell.current ?? { col: undefined, row: undefined };
    pendingCell.current = null;

    // Calculate spans based on block type
    // Regular blocks: 3x3 cells on 9-col grid (equivalent to 1x1 on old 3-col grid)
    // SOCIAL_ICON: 1x1 cell (small icon)
    // SPACER: full width (9 cols)
    const getSpans = () => {
      if (type === BlockType.SOCIAL_ICON) return { colSpan: 1, rowSpan: 1 };
      if (type === BlockType.SPACER) return { colSpan: 9, rowSpan: 1 };
      return { colSpan: 3, rowSpan: 3 }; // Regular blocks take 3x3 cells
    };
    const { colSpan, rowSpan } = getSpans();

    const newBlock: BlockData = {
      id: Math.random().toString(36).substr(2, 9),
      type,
      title: type === BlockType.SOCIAL ? 'X' : type === BlockType.SOCIAL_ICON ? '' : type === BlockType.MAP ? 'Location' : type === BlockType.SPACER ? 'Spacer' : 'New Block',
      content: '',
      colSpan,
      rowSpan,
      color: type === BlockType.SPACER ? 'bg-transparent' : type === BlockType.SOCIAL_ICON ? 'bg-gray-100' : 'bg-white',
      textColor: 'text-gray-900',
      gridColumn: gridPosition.col,
      gridRow: gridPosition.row,
      ...(type === BlockType.SOCIAL ? { socialPlatform: 'x' as const, socialHandle: '' } : {}),
      ...(type === BlockType.SOCIAL_ICON ? { socialPlatform: 'instagram' as const, socialHandle: '' } : {}),
    };
    handleSetBlocks([...blocks, newBlock]);
    setEditingBlockId(newBlock.id);
    if (!isSidebarOpen) setIsSidebarOpen(true);
  };

  const updateBlock = (updatedBlock: BlockData) => {
    const oldBlock = blocks.find(b => b.id === updatedBlock.id);
    const sizeChanged = oldBlock && (
      oldBlock.colSpan !== updatedBlock.colSpan ||
      oldBlock.rowSpan !== updatedBlock.rowSpan
    );

    const updatedBlocks = blocks.map(b => b.id === updatedBlock.id ? updatedBlock : b);

    // If size changed, reflow the entire grid to compact it
    if (sizeChanged) {
      handleSetBlocks(reflowGrid(updatedBlocks));
    } else {
      handleSetBlocks(updatedBlocks);
    }
  };

  const deleteBlock = (id: string) => {
    const remaining = blocks.filter(b => b.id !== id);
    // Reflow to compact the grid after deletion
    handleSetBlocks(reflowGrid(remaining));
    if (editingBlockId === id) setEditingBlockId(null);
  };

  const handleExport = () => {
    closeSidebar();
    setHasDownloadedExport(false);
    setExportError(null);
    setShowDeployModal(true);
  };

  // Export current bento as JSON file
  const handleExportJSON = () => {
    if (!activeBento) return;
    // Update bento with current state before exporting
    const currentBento = {
      ...activeBento,
      data: { profile, blocks, gridVersion }
    };
    downloadBentoJSON(currentBento);
  };

  // Import bento from JSON file
  const handleImportJSON = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    e.target.value = '';
    pendingImport.current?.abort();
    const request = new AbortController();
    pendingImport.current = request;
    try {
      const loaded = await loadBentoFromFile(file, request.signal);
      if (!request.signal.aborted) handleBentoChange(loaded);
    } catch (err) {
      if (!request.signal.aborted) alert(err instanceof Error ? err.message : 'Failed to import bento.');
    } finally {
      if (pendingImport.current === request) pendingImport.current = null;
    }
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    avatarReader.current?.abort();
    const reader = new FileReader();
    avatarReader.current = reader;
    reader.onload = () => {
      if (avatarReader.current !== reader || typeof reader.result !== 'string') return;
      avatarReader.current = null;
      setPendingAvatarSrc(reader.result);
      setShowAvatarCropModal(true);
    };
    reader.onerror = () => {
      if (avatarReader.current !== reader) return;
      avatarReader.current = null;
      alert('Could not read the profile photo. Please try again.');
    };
    reader.readAsDataURL(file);
  };

  // Get avatar container classes based on style
  const getAvatarContainerClasses = (style?: AvatarStyle) => {
    const s = style || { shape: 'rounded', shadow: true, border: true };
    const classes: string[] = ['w-24', 'h-24', 'lg:w-40', 'lg:h-40', 'overflow-hidden', 'relative', 'z-10', 'bg-gray-100'];

    // Shape
    if (s.shape === 'circle') classes.push('rounded-full');
    else if (s.shape === 'square') classes.push('rounded-none');
    else classes.push('rounded-3xl');

    // Shadow
    if (s.shadow) classes.push('shadow-2xl');

    return classes.join(' ');
  };

  // Get avatar container style
  const getAvatarContainerStyle = (style?: AvatarStyle): React.CSSProperties => {
    const s = style || { shape: 'rounded', shadow: true, border: true, borderColor: '#ffffff', borderWidth: 4 };
    const styles: React.CSSProperties = {};

    if (s.border) {
      styles.border = `${s.borderWidth ?? 4}px solid ${s.borderColor || '#ffffff'}`;
    }

    return styles;
  };

  // Handle avatar style change
  const handleAvatarStyleChange = (newStyle: AvatarStyle) => {
    handleSetProfile(prev => ({ ...prev, avatarStyle: newStyle }));
  };

  // Start inline editing
  const startEditingName = () => {
    setTempName(profile.name);
    setEditingField('name');
    setTimeout(() => nameInputRef.current?.focus(), 10);
  };

  const startEditingBio = () => {
    setTempBio(profile.bio);
    setEditingField('bio');
    setTimeout(() => bioInputRef.current?.focus(), 10);
  };

  // Save inline edits
  const saveNameEdit = () => {
    if (tempName.trim()) {
      handleSetProfile(prev => ({ ...prev, name: tempName.trim() }));
    }
    setEditingField(null);
  };

  const saveBioEdit = () => {
    handleSetProfile(prev => ({ ...prev, bio: tempBio }));
    setEditingField(null);
  };

  // Handle key events for inline editing
  const handleNameKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveNameEdit();
    } else if (e.key === 'Escape') {
      setEditingField(null);
    }
  };

  const handleBioKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setEditingField(null);
    }
    // Allow Enter for new lines in bio
  };

  useEffect(() => {
    try {
      localStorage.setItem('openbento_deploy_target', deployTarget);
    } catch {
      // ignore
    }
  }, [deployTarget]);

  const downloadExport = useCallback(async () => {
    if (!profile) return;
    setIsExporting(true);
    setExportError(null);

    try {
      const { exportSite } = await import('../services/exportService');
      await exportSite(
        { profile, blocks },
        { siteId: activeBento?.id, deploymentTarget: deployTarget },
      );
      setHasDownloadedExport(true);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Export failed.';
      setExportError(message);
      setHasDownloadedExport(false);
    } finally {
      setIsExporting(false);
    }
  }, [profile, blocks, activeBento?.id, deployTarget]);

  useEffect(() => {
    try {
      sessionStorage.removeItem('openbento_analytics_admin_token');
    } catch {
      // ignore
    }
  }, []);

  const closeSidebar = () => {
      pendingCell.current = null;
      setEditingBlockId(null);
      setIsSidebarOpen(false);
  };

  const getGridCellFromPointer = useCallback((clientX: number, clientY: number) => {
    const grid = gridRef.current;
    if (!grid || window.matchMedia('(width < 768px)').matches) return null;

    const rect = grid.getBoundingClientRect();
    const style = window.getComputedStyle(grid);
    const colGap = parseFloat(style.columnGap || '0') || 0;
    const rowGap = parseFloat(style.rowGap || '0') || 0;
    const rowHeight = 64; // Fixed 64px row height

    const usableWidth = Math.max(0, rect.width - colGap * (GRID_COLS - 1));
    const colWidth = usableWidth / GRID_COLS || 1;

    const x = clientX - rect.left;
    const y = clientY - rect.top;

    // Use ceil for more responsive resizing (resize as soon as pointer enters new cell)
    const col = clamp(Math.ceil(x / (colWidth + colGap)), 1, GRID_COLS);
    const row = Math.max(1, Math.ceil(y / (rowHeight + rowGap))); // No upper limit for rows

    return { col, row };
  }, []);

  const handleDragStart = (id: string, event: React.DragEvent) => {
    setDraggedBlockId(id);

    const grid = gridRef.current;
    if (!grid) {
      dragSessionRef.current = null;
      return;
    }

    const gridRect = grid.getBoundingClientRect();
    const blockRect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const style = window.getComputedStyle(grid);
    const colGap = parseFloat(style.columnGap || '0') || 0;
    const rowGap = parseFloat(style.rowGap || '0') || 0;
    const rowHeight = 64; // Fixed 64px row height

    const usableWidth = Math.max(0, gridRect.width - colGap * (GRID_COLS - 1));
    const colWidth = usableWidth / GRID_COLS || 1;

    dragSessionRef.current = {
      startPointerX: event.clientX,
      startPointerY: event.clientY,
      startLeft: blockRect.left - gridRect.left + grid.scrollLeft,
      startTop: blockRect.top - gridRect.top + grid.scrollTop,
      blockWidth: blockRect.width,
      blockHeight: blockRect.height,
      cellWidth: colWidth + colGap,
      cellHeight: rowHeight + rowGap,
    };
  };

  const getDragTargetFromEvent = (event: React.DragEvent, sourceBlock: BlockData) => {
    const session = dragSessionRef.current;
    if (!session || session.cellWidth <= 0 || session.cellHeight <= 0) return null;

    const dx = event.clientX - session.startPointerX;
    const dy = event.clientY - session.startPointerY;

    const left = session.startLeft + dx;
    const top = session.startTop + dy;

    const movingRight = dx >= 0;
    const movingDown = dy >= 0;

    const edgeX = movingRight ? left + session.blockWidth : left;
    const edgeY = movingDown ? top + session.blockHeight : top;

    const edgeCol = movingRight
      ? Math.ceil(edgeX / session.cellWidth)
      : Math.floor(edgeX / session.cellWidth) + 1;
    const edgeRow = movingDown
      ? Math.ceil(edgeY / session.cellHeight)
      : Math.floor(edgeY / session.cellHeight) + 1;

    const neededCols = Math.min(sourceBlock.colSpan, GRID_COLS);
    const baseCol = movingRight ? edgeCol - neededCols + 1 : edgeCol;
    const baseRow = movingDown ? edgeRow - sourceBlock.rowSpan + 1 : edgeRow;

    const clampedCol = clamp(baseCol, 1, GRID_COLS - neededCols + 1);
    const clampedRow = clamp(baseRow, 1, MAX_GRID_ROW);

    return { col: clampedCol, row: clampedRow };
  };

  const handleDragEnter = (_targetId: string) => {
    if (draggedBlockId) {
      setDragOverBlockId(null);
    }
  };

  const handleDragOverSlot = (event: React.DragEvent) => {
    if (!draggedBlockId) return;
    event.preventDefault();

    const draggedBlock = blocks.find(b => b.id === draggedBlockId);
    if (!draggedBlock) return;

    const target = getDragTargetFromEvent(event, draggedBlock);
    if (!target) return;

    setDragOverSlotIndex(target.row * GRID_COLS + target.col);
    setDragOverBlockId(null);
  };

  const handleDragEnd = () => {
    setDraggedBlockId(null);
    setDragOverBlockId(null);
    setDragOverSlotIndex(null);
    dragSessionRef.current = null;
  };

  const applyDropFromEvent = (event: React.DragEvent) => {
    event.preventDefault();
    if (!draggedBlockId) {
      handleDragEnd();
      return;
    }

    const sourceIndex = blocks.findIndex(b => b.id === draggedBlockId);
    if (sourceIndex === -1) {
      handleDragEnd();
      return;
    }

    const sourceBlock = blocks[sourceIndex];
    const target = getDragTargetFromEvent(event, sourceBlock);
    if (!target) {
      handleDragEnd();
      return;
    }

    // Move source block based on its bounds, not the hovered cell.
    let newBlocks = blocks.map(b => {
      if (b.id === sourceBlock.id) {
        return {
          ...b,
          gridColumn: target.col,
          gridRow: target.row,
        };
      }
      return b;
    });

    // Find all blocks that now conflict with the moved source block
    const movedSource = newBlocks.find(b => b.id === sourceBlock.id)!;

    // Find conflicting blocks and relocate them
    const conflictingBlocks = newBlocks.filter(b =>
      b.id !== movedSource.id && blocksOverlap(movedSource, b)
    );

    if (conflictingBlocks.length > 0) {
      // Relocate each conflicting block one by one
      conflictingBlocks.forEach(conflictBlock => {
        const occupiedCells = getOccupiedCells(newBlocks, [conflictBlock.id]);
        const newPos = findNextAvailablePosition(conflictBlock, occupiedCells);

        newBlocks = newBlocks.map(b => {
          if (b.id === conflictBlock.id) {
            return { ...b, gridColumn: newPos.col, gridRow: newPos.row };
          }
          return b;
        });
      });
    }

    handleSetBlocks(newBlocks);
    handleDragEnd();
  };

  const handleDrop = (_targetId: string, event: React.DragEvent) => {
    applyDropFromEvent(event);
  };

  const handleResizeStart = useCallback(
    (block: BlockData, e: React.PointerEvent<HTMLButtonElement>) => {
      if (viewMode !== 'desktop') return;
      if (!block.gridColumn || !block.gridRow) return;

      setResizingBlockId(block.id);
      handleDragEnd();

      resizeSessionRef.current = {
        blockId: block.id,
        startCol: block.gridColumn,
        startRow: block.gridRow,
        lastColSpan: block.colSpan,
        lastRowSpan: block.rowSpan,
      };

      // Disable native drag immediately on the block element.
      const blockEl = (e.currentTarget as HTMLElement).closest('[data-block-id]') as HTMLElement | null;
      if (blockEl) blockEl.setAttribute('draggable', 'false');

      const previousCursor = document.body.style.cursor;
      const previousSelect = document.body.style.userSelect;
      document.body.style.cursor = 'nwse-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: PointerEvent) => {
        const session = resizeSessionRef.current;
        if (!session) return;
        ev.preventDefault();

        const cell = getGridCellFromPointer(ev.clientX, ev.clientY);
        if (!cell) return;

        const nextColSpan = cell.col - session.startCol + 1;
        const nextRowSpan = cell.row - session.startRow + 1;

        if (nextColSpan === session.lastColSpan && nextRowSpan === session.lastRowSpan) return;

        session.lastColSpan = nextColSpan;
        session.lastRowSpan = nextRowSpan;

        handleSetBlocks((prev) => resizeBlockAndResolve(prev, session.blockId, nextColSpan, nextRowSpan));
      };

      const onEnd = () => {
        window.removeEventListener('pointermove', onMove as any);
        window.removeEventListener('pointerup', onEnd as any);
        window.removeEventListener('pointercancel', onEnd as any);
        resizeSessionRef.current = null;
        setResizingBlockId(null);
        document.body.style.cursor = previousCursor;
        document.body.style.userSelect = previousSelect;
      };

      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onEnd, { passive: true });
      window.addEventListener('pointercancel', onEnd, { passive: true });

      // Ensure we receive pointer events even if the cursor leaves the handle.
      try {
        (e.currentTarget as any).setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
    },
    [getGridCellFromPointer, handleSetBlocks, viewMode],
  );

  const editingBlock = blocks.find(b => b.id === editingBlockId) || null;

  // Loading state
  if (!isLoading && !profile) {
    return (
      <div role="alert" className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
        <p>Could not load your bentos. Check browser storage access and available space. Your stored data was left intact.</p>
        <button className="underline" onClick={() => window.location.reload()}>Retry</button>
      </div>
    );
  }
  if (isLoading || !profile) {
    return (
      <div className="min-h-screen bg-[#F7F7F7] flex items-center justify-center">
        <div className="animate-pulse text-gray-400">Loading...</div>
      </div>
    );
  }

  const avatar = avatarSource(profile.avatarUrl);
  const initial = Array.from(profile.name)[0];

  // Background style from profile settings
  const backgroundStyle: React.CSSProperties = profile.backgroundImage
    ? {
        backgroundImage: `url(${profile.backgroundImage})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundAttachment: 'fixed',
      }
    : profile.backgroundColor
      ? { backgroundColor: profile.backgroundColor }
      : { backgroundColor: '#f9fafb' }; // default gray-50

  return (
    <div className="relative flex min-h-screen overflow-x-clip font-sans" style={backgroundStyle}>
      {/* Background blur overlay */}
      {profile.backgroundImage && profile.backgroundBlur && profile.backgroundBlur > 0 && (
        <div
          className="absolute inset-0 z-0"
          style={{
            backdropFilter: `blur(${profile.backgroundBlur}px)`,
            WebkitBackdropFilter: `blur(${profile.backgroundBlur}px)`,
          }}
        />
      )}

      {/* 1. MAIN PREVIEW CANVAS */}
      <div className="relative min-h-screen min-w-0 flex-1">
        
        {/* Floating Navbar */}
        <nav aria-label="Builder" className="sticky top-0 z-40 w-full bg-gray-50/95 p-2 backdrop-blur lg:pointer-events-none lg:bg-transparent lg:p-4 lg:backdrop-blur-none lg:[&>div>div]:pointer-events-auto">
          <div className="mx-auto flex max-w-[1800px] flex-col items-center justify-between gap-2 lg:flex-row">
            <div className="relative z-10 flex min-w-0 w-full items-center gap-1 rounded-2xl border border-gray-200 bg-white p-1 shadow-sm sm:gap-2 sm:px-2 lg:w-auto">
              {onBack && (
                <button onClick={onBack} disabled={unsaved} className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gray-900 text-white" title="Back to Home">
                  <Home size={16} />
                </button>
              )}
              <span className="hidden px-1 font-bold tracking-tight text-gray-800 sm:inline">OpenBento</span>
              {activeBento && (
                <ProfileDropdown
                  activeBentoId={activeBento.id}
                  activeBentoName={activeBento.name}
                  onBentoChange={handleBentoChange}
                  disabled={unsaved}
                />
              )}
              <div role="group" aria-label="Layout" className="ml-auto flex shrink-0 gap-0.5 rounded-xl bg-gray-100 p-1">
                <button type="button" aria-label="Desktop layout" title="Desktop layout" aria-pressed={viewMode === 'desktop'}
                  onClick={() => setViewMode('desktop')}
                  className="rounded-lg p-2 text-gray-600 hover:bg-white/60 aria-pressed:bg-white aria-pressed:text-gray-900 aria-pressed:shadow-sm">
                  <Monitor size={16} />
                </button>
                <button type="button" aria-label="Mobile layout" title="Mobile layout" aria-pressed={viewMode === 'mobile'}
                  onClick={() => setViewMode('mobile')}
                  className="rounded-lg p-2 text-gray-600 hover:bg-white/60 aria-pressed:bg-white aria-pressed:text-gray-900 aria-pressed:shadow-sm">
                  <Smartphone size={16} />
                </button>
              </div>
            </div>

            <div className="flex min-w-0 w-full items-center justify-between gap-1 sm:justify-end sm:gap-2 lg:w-auto">
              <button type="button" id="toggle-editor" aria-controls="block-editor" aria-expanded={isSidebarOpen}
                aria-label={isSidebarOpen ? 'Close editor' : 'Edit'} title={isSidebarOpen ? 'Close editor' : 'Edit'}
                onClick={() => isSidebarOpen ? closeSidebar() : setIsSidebarOpen(true)}
                className="builder-tool">
                {isSidebarOpen ? <Eye size={16} /> : <Layout size={16} />}
                <span className="hidden sm:inline">{isSidebarOpen ? 'Close editor' : 'Edit'}</span>
              </button>
              <button type="button" onClick={() => {
                pendingImport.current?.abort();
                closeSidebar();
                setShowSettingsModal(true);
              }}
                className="builder-tool" aria-label="Open settings" title="Open settings">
                <Settings size={16} /><span className="hidden sm:inline">Settings</span>
              </button>
              {import.meta.env.DEV && (
                <>
                  <a className="builder-tool" title="Open preview page" href={import.meta.env.BASE_URL + 'preview/'}
                    target="_blank" rel="noopener noreferrer">
                    <Globe size={16} /><span className="hidden sm:inline">Preview</span>
                  </a>
                  <a className="builder-tool" title="View analytics dashboard" href={import.meta.env.BASE_URL + 'analytics/'}>
                    <BarChart3 size={16} /><span className="hidden sm:inline">Analytics</span>
                  </a>
                </>
              )}
              <button type="button" className="builder-tool" onClick={handleExportJSON} title="Export as JSON">
                <FileDown size={16} />
              </button>
              <button type="button" className="builder-tool" disabled={unsaved} title="Import JSON"
                onClick={() => importInput.current?.click()}>
                <Upload size={16} />
              </button>
              <input ref={importInput} type="file" accept=".json,application/json" onChange={handleImportJSON} hidden />
              <button type="button" onClick={handleExport} aria-label="Deploy" title="Deploy"
                className="builder-tool border-gray-900 bg-gray-900 text-white hover:bg-black">
                <Download size={16} /><span className="hidden sm:inline">Deploy</span>
              </button>
            </div>
          </div>
        </nav>

        {/* LEFT: Profile Header (Fixed on Desktop) */}
        {viewMode === 'desktop' && (
          <div className="relative z-10 flex min-w-0 flex-col items-center px-4 py-6 lg:fixed lg:bottom-0 lg:left-0 lg:top-24 lg:w-[clamp(300px,30vw,420px)] lg:items-start lg:overflow-y-auto lg:px-8">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
              className="my-auto flex w-full min-w-0 flex-col items-center text-center [overflow-wrap:anywhere] lg:items-start lg:text-left"
            >
              {/* Avatar with inline upload and style options */}
              <div className="relative group mb-4 lg:mb-8">
                <motion.div
                  whileHover={{ scale: 1.02 }}
                  className={getAvatarContainerClasses(profile.avatarStyle)}
                  style={getAvatarContainerStyle(profile.avatarStyle)}
                >
                  {avatar ? (
                    <img src={avatar} alt={profile.name} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-violet-100 text-violet-700 text-4xl font-bold">{initial}</div>
                  )}
                  {/* Overlay with action icons */}
                  <div className="absolute inset-0 flex items-center justify-center gap-1 bg-black/50 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 lg:gap-3">
                    {/* Upload/Change image button */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        avatarInputRef.current?.click();
                      }}
                      className="w-12 h-12 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center hover:bg-white/30 transition-colors"
                      title="Change image"
                    >
                      <Camera size={22} className="text-white" />
                    </button>
                    {/* Style button */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowAvatarStyleModal(true);
                      }}
                      className="w-12 h-12 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center hover:bg-white/30 transition-colors"
                      title="Edit style"
                    >
                      <Palette size={22} className="text-white" />
                    </button>
                  </div>
                </motion.div>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
              </div>

              <div className="space-y-3 w-full max-w-xs">
                {/* Inline Name Editing */}
                {editingField === 'name' ? (
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={tempName}
                    onChange={(e) => setTempName(e.target.value)}
                    onBlur={saveNameEdit}
                    onKeyDown={handleNameKeyDown}
                    className="text-xl font-bold tracking-tight text-gray-900 bg-transparent border-b-2 border-violet-500 outline-none w-full leading-[1.1]"
                    placeholder="Your name" aria-label="Your name"
                  />
                ) : (
                  <h1 className="text-xl font-bold tracking-tight text-gray-900">
                    <button type="button" onClick={startEditingName} title="Edit name"
                      className="group flex w-full items-center justify-center gap-2 text-center leading-tight hover:text-violet-600 lg:justify-start lg:text-left">
                      <span className="min-w-0">{profile.name || 'Your name'}</span>
                      <Pencil aria-hidden="true" size={16} className="shrink-0 text-gray-400 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-visible:opacity-100" />
                    </button>
                  </h1>
                )}

                {/* Inline Bio Editing */}
                {editingField === 'bio' ? (
                  <textarea
                    ref={bioInputRef}
                    value={tempBio}
                    onChange={(e) => setTempBio(e.target.value)}
                    onBlur={saveBioEdit}
                    onKeyDown={handleBioKeyDown}
                    className="text-sm text-gray-600 font-medium leading-relaxed bg-transparent border-b-2 border-violet-500 outline-none w-full resize-none"
                    rows={3}
                    placeholder="Write something about yourself..." aria-label="Bio"
                  />
                ) : (
                  <button type="button" title="Edit bio"
                    className="group flex w-full items-start gap-2 whitespace-pre-wrap text-center text-sm font-medium leading-relaxed text-gray-600 transition-colors hover:text-gray-900 lg:text-left"
                    onClick={startEditingBio}
                  >
                    <span className="flex-1">{profile.bio || 'Click to add bio...'}</span>
                    <Pencil aria-hidden="true" size={14} className="mt-1 shrink-0 text-gray-400 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-visible:opacity-100" />
                  </button>
                )}

                {/* Social icons row */}
                {profile.showSocialInHeader && profile.socialAccounts && profile.socialAccounts.length > 0 && (
                  <div className="flex flex-wrap gap-3 mt-4">
                    {profile.socialAccounts.map((account) => {
                      const option = getSocialPlatformOption(account.platform);
                      if (!option) return null;
                      const BrandIcon = option.brandIcon;
                      const FallbackIcon = option.icon;
                      const url = buildSocialUrl(account.platform, account.handle);
                      const showCount = profile.showFollowerCount && account.followerCount != null;
                      return (
                        <a
                          key={account.platform}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${showCount ? 'px-3 py-2 rounded-full' : 'w-10 h-10 rounded-full'} bg-white shadow-md flex items-center justify-center gap-2 hover:scale-105 hover:shadow-lg transition-all`}
                          title={option.label}
                        >
                          {BrandIcon ? (
                            <BrandIcon size={20} style={{ color: option.brandColor }} />
                          ) : (
                            <FallbackIcon size={20} className="text-gray-600" />
                          )}
                          {showCount && (
                            <span className="text-sm font-semibold text-gray-700">{formatFollowerCount(account.followerCount)}</span>
                          )}
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}

        {/* Content Area */}
        <div className="w-full min-h-screen">
            
            <div className={`max-w-[1600px] mx-auto`}>

                {/* RIGHT: Grid (Scrollable or Mobile Frame) */}
                <div className={`p-4 lg:p-8 transition-all duration-300 ${viewMode === 'desktop' ? 'lg:ml-[clamp(300px,30vw,420px)]' : ''} ${viewMode === 'mobile' ? 'flex justify-center items-start min-h-screen bg-gray-100/50' : ''}`}>
                    
                    {viewMode === 'mobile' ? (
                        /* MOBILE FRAME */
                        (() => {
                            // Sort blocks by grid position (row first, then column) for correct visual order
                            const sortedMobileBlocks = [...blocks].sort(byPosition);

                            return (
                                <div className="mockup-phone border-gray-800 border-[14px] rounded-[3rem] h-[min(800px,calc(100dvh-10rem))] min-h-60 w-full max-w-[375px] shadow-2xl bg-white overflow-hidden relative">
                                     <div className="absolute top-0 left-1/2 -translate-x-1/2 w-32 h-6 bg-gray-800 rounded-b-xl z-20"></div>
                                     <div className="h-full w-full overflow-y-auto pb-20 bg-[#F7F7F7]">
                                        <div className="p-6 flex flex-col items-center text-center mt-8">
                                            {avatar ? (
                                              <img src={avatar} alt="" className="w-24 h-24 rounded-full mb-4 object-cover ring-2 ring-white shadow-lg"/>
                                            ) : (
                                              <div className="mb-4 grid size-24 place-items-center rounded-full bg-violet-100 text-3xl font-bold text-violet-700">{initial}</div>
                                            )}
                                            <h1 className="text-lg font-bold text-gray-900 leading-tight">{profile.name}</h1>
                                            <p className="text-xs text-gray-500 mt-1.5">{profile.bio}</p>
                                            {/* Social icons row in mobile */}
                                            {profile.showSocialInHeader && profile.socialAccounts && profile.socialAccounts.length > 0 && (
                                              <div className="flex flex-wrap justify-center gap-2 mt-4">
                                                {profile.socialAccounts.map((account) => {
                                                  const option = getSocialPlatformOption(account.platform);
                                                  if (!option) return null;
                                                  const BrandIcon = option.brandIcon;
                                                  const FallbackIcon = option.icon;
                                                  const url = buildSocialUrl(account.platform, account.handle);
                                                  const showCount = profile.showFollowerCount && account.followerCount != null;
                                                  return (
                                                    <a
                                                      key={account.platform}
                                                      href={url}
                                                      target="_blank"
                                                      rel="noopener noreferrer"
                                                      className={`${showCount ? 'px-2 py-1 rounded-full' : 'w-8 h-8 rounded-full'} bg-white shadow-sm flex items-center justify-center gap-1`}
                                                      title={option.label}
                                                    >
                                                      {BrandIcon ? (
                                                        <BrandIcon size={16} style={{ color: option.brandColor }} />
                                                      ) : (
                                                        <FallbackIcon size={16} className="text-gray-600" />
                                                      )}
                                                      {showCount && (
                                                        <span className="text-xs font-semibold text-gray-700">{formatFollowerCount(account.followerCount)}</span>
                                                      )}
                                                    </a>
                                                  );
                                                })}
                                              </div>
                                            )}
                                        </div>
                                        <div className="p-3 grid grid-cols-9 gap-1" style={{ gridAutoRows: '28px' }}>
                                            {sortedMobileBlocks.map(block => {
                                                // Use exact grid positions scaled for mobile view
                                                const col = block.gridColumn ?? 1;
                                                const row = block.gridRow ?? 1;
                                                return (
                                                  <div
                                                    key={block.id}
                                                    className="pointer-events-none"
                                                    style={{
                                                      gridColumn: `${col} / span ${block.colSpan}`,
                                                      gridRow: `${row} / span ${block.rowSpan}`,
                                                    }}
                                                  >
                                                    <Block
                                                        readOnly
                                                        block={block}
                                                        isSelected={false}
                                                        onEdit={() => {}}
                                                        onDelete={() => {}}
                                                        onDragStart={(_id, _event) => {}}
                                                        onDragEnter={() => {}}
                                                        onDragEnd={() => {}}
                                                        onDrop={(_id, _event) => {}}
                                                        enableTiltEffect={true}
                                                    />
                                                  </div>
                                                );
                                            })}
                                        </div>
                                     </div>
                                </div>
                            );
                        })()
                    ) : (
                        /* DESKTOP GRID - Fixed grid with explicit positioning */
                        <>
                            {(() => {
                                // All state updates go through ensureBlocksHavePositions.
                                const finalBlocks = stacked ? [...blocks].sort(byPosition) : blocks;
                                const maxRow = blocks.reduce((last, block) =>
                                  Math.max(last, (block.gridRow ?? 1) + block.rowSpan - 1), 3);
                                const displayRows = Math.min(MAX_GRID_ROW, maxRow + 3 + extraRows);
                                const atLimit = displayRows === MAX_GRID_ROW;

                                const handleClickEmptyCell = (col: number, row: number) => {
                                    if (draggedBlockId) return;
                                    setEditingBlockId(null);
                                    setIsSidebarOpen(true);
                                    pendingCell.current = { col, row };
                                };

                                return (
                                    <motion.main
                                        ref={gridRef}
                                        layout
                                        className="editor-grid relative isolate grid grid-cols-1 gap-2 md:grid-cols-9"
                                        style={{
                                            gridAutoRows: stacked ? 'auto' : '64px',
                                        }}
                                    >
                                        {/* Render blocks with positions - later blocks have higher z-index for overlapping */}
                                        <AnimatePresence>
                                        {finalBlocks.map((block, index) => (
                                            <Block
                                                key={block.id}
                                                block={{ ...block, zIndex: index + 1 }}
                                                isSelected={editingBlockId === block.id}
                                                isDragTarget={dragOverBlockId === block.id}
                                                isDragging={draggedBlockId === block.id}
                                                enableResize={!stacked}
                                                isResizing={resizingBlockId === block.id}
                                                onResizeStart={handleResizeStart}
                                                onEdit={(b) => { pendingCell.current = null; setEditingBlockId(b.id); setIsSidebarOpen(true); }}
                                                onDelete={deleteBlock}
                                                onDragStart={handleDragStart}
                                                onDragEnter={handleDragEnter}
                                                onDragOver={handleDragOverSlot}
                                                onDragEnd={handleDragEnd}
                                                onDrop={handleDrop}
                                                onInlineUpdate={updateBlock}
                                            />
                                        ))}
                                        </AnimatePresence>

                                        <GridGaps
                                            grid={gridRef}
                                            blocks={blocks}
                                            fromRow={stacked ? maxRow + 1 : 1}
                                            lastRow={displayRows}
                                            stacked={stacked}
                                            dragging={!!draggedBlockId}
                                            highlighted={dragOverSlotIndex}
                                            onSelect={handleClickEmptyCell}
                                            onDragOver={handleDragOverSlot}
                                            onDrop={applyDropFromEvent}
                                        />

                                        {/* Add more rows button - spans full width at bottom */}
                                        <motion.button
                                            type="button"
                                            disabled={atLimit}
                                            onClick={() => setExtraRows(prev => prev + 3)}
                                            style={{
                                                gridColumn: '1 / -1',
                                                gridRow: stacked ? 'auto' : Math.max(maxRow, displayRows) + 1,
                                            }}
                                            className="h-12 border-2 border-dashed border-gray-200 rounded-xl flex items-center justify-center gap-2 text-gray-400 hover:border-violet-400 hover:text-violet-500 hover:bg-violet-50/50 transition-all group"
                                            whileHover={{ scale: 1.01 }}
                                            whileTap={{ scale: 0.99 }}
                                        >
                                            {!atLimit && <Plus size={18} className="group-hover:rotate-90 transition-transform" />}
                                            <span className="text-sm font-medium">{atLimit ? 'Row limit reached' : 'Add more rows'}</span>
                                        </motion.button>
                                    </motion.main>
                                );
                            })()}
                        </>
                    )}
                </div>

            </div>
        </div>
        
        {/* Footer - Centered on full width */}
        {viewMode === 'desktop' && profile.showBranding !== false && (
          <footer className="w-full py-10 text-center">
            <p className="text-sm text-gray-400 font-medium">
              Made with <span className="text-red-400">♥</span> using{' '}
              <a 
                href="https://github.com/yoanbernabeu/openbento" 
                target="_blank" 
                rel="noopener noreferrer"
                className="text-gray-400 font-semibold hover:text-violet-500 transition-colors"
              >
                OpenBento
              </a>
            </p>
          </footer>
        )}
      </div>

      {/* SAVE STATUS INDICATOR */}
      <AnimatePresence>
        {saveStatus !== 'idle' && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.9 }}
            className={'fixed bottom-3 right-3 z-50 flex max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-2xl border border-gray-100 bg-white px-4 py-2.5 shadow-lg' +
              (unsaved ? '' : ' pointer-events-none')}
          >
            {unsaved ? (
              <div role="alert" className="text-sm text-red-700">
                <p className="flex items-center gap-2">
                  <AlertTriangle size={16} className="shrink-0" />
                  {saveStatus === 'conflict'
                    ? 'This bento changed or was deleted in another tab. Your edits are still here.'
                    : 'Not saved. Check browser storage.'}
                </p>
                <div className="mt-1 flex flex-wrap gap-x-4 font-medium">
                  {saveStatus === 'conflict' ? (
                    <button className="min-h-9 underline" onClick={saveCopy}>Save as copy</button>
                  ) : (
                    <button className="min-h-9 underline" onClick={() => setSaveAttempt(n => n + 1)}>Retry save</button>
                  )}
                  <button className="min-h-9 underline" onClick={handleExportJSON}>Download JSON</button>
                </div>
              </div>
            ) : (
              <>
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  className="w-4 h-4 bg-green-500 rounded-full flex items-center justify-center"
                >
                  <Check size={10} className="text-white" />
                </motion.div>
                <span role="status" className="text-sm font-medium text-gray-600">Saved</span>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 2. SIDEBAR EDITOR */}
      <EditorSidebar
         key={activeBento?.id}
         onMediaReady={(original, patch) => {
           if (lastSaved.current?.id !== activeBento?.id) return;
           setBlocks(current => applyMediaPatch(current, original, patch));
         }}
         isOpen={isSidebarOpen}
         profile={profile}
         addBlock={addBlock}
         editingBlock={editingBlock}
         updateBlock={updateBlock}
         onDelete={deleteBlock}
         closeEdit={closeSidebar}
      />

      {/* 3. SETTINGS MODAL */}
      {showSettingsModal && (
        <React.Suspense fallback={<div role="status">Loading settings...</div>}>
          <SettingsModal
            key={activeBento?.id}
            isOpen
            onClose={() => setShowSettingsModal(false)}
            profile={profile}
            setProfile={handleSetProfile}
            bentoName={activeBento?.name}
            onBentoNameChange={(name) => {
              if (activeBento) setActiveBento({ ...activeBento, name });
            }}
            blocks={blocks}
            onBlocksChange={handleSetBlocks}
          />
        </React.Suspense>
      )}

      {/* 4. AVATAR CROP MODAL */}
      <ImageCropModal
        isOpen={showAvatarCropModal && !!pendingAvatarSrc}
        src={pendingAvatarSrc || ''}
        title="Crop profile photo"
        onCancel={() => {
          setShowAvatarCropModal(false);
          setPendingAvatarSrc(null);
        }}
        onConfirm={(dataUrl) => {
          handleSetProfile(prev => ({ ...prev, avatarUrl: dataUrl }));
          setShowAvatarCropModal(false);
          setPendingAvatarSrc(null);
        }}
      />

      {/* 5. AVATAR STYLE MODAL */}
      <AvatarStyleModal
        isOpen={showAvatarStyleModal}
        onClose={() => setShowAvatarStyleModal(false)}
        avatarUrl={avatar}
        initial={initial}
        style={profile.avatarStyle || { shape: 'rounded', shadow: true, border: true, borderColor: '#ffffff', borderWidth: 4 }}
        onStyleChange={handleAvatarStyleChange}
      />

      {/* Export modal. Native dialog keeps tab focus and Escape in the active window. */}
      <dialog ref={deployDialog} aria-labelledby="deploy-title" onCancel={() => setShowDeployModal(false)}
        className="m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto rounded-2xl bg-white text-gray-900 shadow-2xl backdrop:bg-black/60">
        {showDeployModal && (
          <div>
            <div className="p-4 sm:p-6 pb-4 flex justify-between items-start">
               <div>
                   <div className="w-9 h-9 bg-green-100 rounded-full flex items-center justify-center text-green-700 mb-3">
                       <Share2 size={18}/>
                   </div>
                   <h2 id="deploy-title" className="text-base font-bold text-gray-900">Deploy</h2>
                   <p className="text-gray-500 mt-1 text-xs">
                     Download the package, then follow <code>DEPLOY.md</code> inside.
                   </p>
               </div>
               <button aria-label="Close deployment dialog" onClick={() => setShowDeployModal(false)} className="p-2 hover:bg-gray-100 rounded-full text-gray-500 transition-colors"><X size={20}/></button>
            </div>

            <div className="px-6 space-y-4 pb-2">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-gray-50 border border-gray-100 rounded-xl p-3 space-y-2">
                  <label htmlFor="deploy-target" className="text-xs font-bold uppercase tracking-wider text-gray-600">
                    Deployment target
                  </label>
                  <select id="deploy-target"
                    value={deployTarget}
                    onChange={(e) => {
                      setDeployTarget(e.target.value as ExportDeploymentTarget);
                      setHasDownloadedExport(false);
                      setExportError(null);
                    }}
                    className="min-w-0 w-full bg-white border border-gray-200 rounded-xl px-3 py-2.5 focus:ring-2 focus:ring-black/5 focus:border-black focus:outline-none transition-all font-semibold text-gray-800"
                  >
                    <option value="vercel">Vercel</option>
                    <option value="netlify">Netlify</option>
                    <option value="docker">Docker (nginx)</option>
                    <option value="vps">VPS (nginx)</option>
                    <option value="heroku">Heroku</option>
                    <option value="github-pages">GitHub Pages</option>
                  </select>
                </div>

                <div className="bg-gray-50 p-3 rounded-xl border border-gray-100 flex gap-3 items-center">
                  <div className="bg-white p-2 rounded-full shadow-sm border border-gray-100 text-gray-700">
                    {isExporting ? (
                      <RefreshCw size={20} className="animate-spin" />
                    ) : hasDownloadedExport ? (
                      <Check size={20} className="text-green-600" />
                    ) : (
                      <Download size={20} />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 text-sm leading-tight">
                      {isExporting ? 'Packaging…' : hasDownloadedExport ? 'Package downloaded' : 'Download package'}
                    </p>
                    <p className="text-gray-500 text-xs break-all">
                      <code>{`${profile.name.replace(/\s+/g, '-').toLowerCase()}-bento-${deployTarget}.zip`}</code>
                    </p>
                  </div>
                </div>
              </div>

              {exportError && (
                <div role="alert" className="bg-red-50 border border-red-100 rounded-xl p-3 text-sm text-red-700 font-semibold">
                  {exportError}
                </div>
              )}
            </div>

            <div className="p-4 sm:p-6 pt-4 border-t border-gray-100">
              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  onClick={downloadExport}
                  disabled={isExporting}
                  className="w-full sm:flex-1 py-3 bg-gray-900 text-white rounded-xl font-bold hover:bg-black transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {isExporting ? <RefreshCw size={16} className="animate-spin" /> : <Download size={16} />}
                  {hasDownloadedExport ? 'Download again' : 'Download package'}
                </button>
                <button
                  onClick={() => setShowDeployModal(false)}
                  className="w-full sm:flex-1 py-3 bg-white text-gray-900 rounded-xl font-bold border border-gray-200 hover:bg-gray-50 transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </dialog>

    </div>
  );
};

export default Builder;
