import { BlockData, BlockType } from '../types';

export const GRID_COLS = 9; // 9 columns for finer control (allows small social icons)
export const MAX_GRID_ROW = 10000; // Maximum starting row in a backup
const MAX_ROW_SPAN = 50; // Allow tall blocks for scrollable content

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// Migrate blocks from old 3-col grid to new 9-col grid
// Old blocks had colSpan 1-3, new blocks use colSpan 1-9
// Regular blocks (not SOCIAL_ICON) should take 3x3 cells minimum
export const migrateBlocksToNewGrid = (blocks: BlockData[]): BlockData[] => {
  const needsMigration = blocks.some(b => {
    // SOCIAL_ICON and SPACER with 9 cols are already new format
    if (b.type === BlockType.SOCIAL_ICON) return false;
    if (b.type === BlockType.SPACER && b.colSpan === 9) return false;
    // If colSpan is 1, 2, or 3 for a regular block, it's old format
    // New format regular blocks have colSpan of 3, 6, or 9
    return b.colSpan <= 3 && b.rowSpan <= 3;
  });

  if (!needsMigration) return blocks;

  return blocks.map(block => {
    // Skip new-format blocks
    if (block.type === BlockType.SOCIAL_ICON) return block;
    if (block.type === BlockType.SPACER && block.colSpan === 9) return block;

    // Migrate old format: multiply dimensions by 3
    const newColSpan = Math.min(block.colSpan * 3, 9);
    const newRowSpan = Math.min(block.rowSpan * 3, MAX_ROW_SPAN);

    // Migrate positions: multiply by 3 and adjust for 1-based indexing
    const newGridColumn = block.gridColumn !== undefined
      ? (block.gridColumn - 1) * 3 + 1
      : undefined;
    const newGridRow = block.gridRow !== undefined
      ? Math.min(MAX_GRID_ROW, (block.gridRow - 1) * 3 + 1)
      : undefined;

    return {
      ...block,
      colSpan: newColSpan,
      rowSpan: newRowSpan,
      gridColumn: newGridColumn,
      gridRow: newGridRow,
    };
  });
};

export const blocksOverlap = (a: BlockData, b: BlockData) => {
  if (a.gridColumn === undefined || a.gridRow === undefined || b.gridColumn === undefined || b.gridRow === undefined) return false;

  const aCols = Math.min(a.colSpan, GRID_COLS);
  const bCols = Math.min(b.colSpan, GRID_COLS);

  const aRight = a.gridColumn + aCols;
  const aBottom = a.gridRow + a.rowSpan;
  const bRight = b.gridColumn + bCols;
  const bBottom = b.gridRow + b.rowSpan;

  return !(aRight <= b.gridColumn || a.gridColumn >= bRight || aBottom <= b.gridRow || a.gridRow >= bBottom);
};

export const byPosition = (a: BlockData, b: BlockData) =>
  (a.gridRow ?? Infinity) - (b.gridRow ?? Infinity) || (a.gridColumn ?? Infinity) - (b.gridColumn ?? Infinity);

const markOccupied = (cells: Set<string>, block: BlockData) => {
  if (block.gridColumn === undefined || block.gridRow === undefined) return;
  const cols = Math.min(block.colSpan, GRID_COLS);
  for (let c = block.gridColumn; c < block.gridColumn + cols; c++) {
    for (let r = block.gridRow; r < block.gridRow + block.rowSpan; r++) {
      cells.add(c + '-' + r);
    }
  }
};

export const getOccupiedCells = (blocks: BlockData[], excludeIds: string[] = []) => {
  const cells = new Set<string>();
  for (const block of blocks) {
    if (!excludeIds.includes(block.id)) markOccupied(cells, block);
  }
  return cells;
};

export const findNextAvailablePosition = (block: BlockData, occupiedCells: Set<string>) => {
  const width = clamp(block.colSpan, 1, GRID_COLS);
  // A finite collection of occupied cells always has a free row below it.
  // Never reuse a hardcoded fallback slot for all blocks after row 200.
  for (let row = 1; ; row++) {
    candidate: for (let col = 1; col <= GRID_COLS - width + 1; col++) {
      for (let c = col; c < col + width; c++) {
        for (let r = row; r < row + block.rowSpan; r++) {
          if (occupiedCells.has(c + '-' + r)) continue candidate;
        }
      }
      return { col, row };
    }
  }
};

export const ensureBlocksHavePositions = (blocks: BlockData[]) => {
  let didChange = false;

  const hasMissing = blocks.some((b) => b.gridColumn === undefined || b.gridRow === undefined);
  const needsClamp = blocks.some((b) => {
    if (b.gridColumn === undefined) return false;
    const col = clamp(b.gridColumn, 1, GRID_COLS);
    const colSpan = clamp(b.colSpan, 1, GRID_COLS);
    return col !== b.gridColumn || colSpan !== b.colSpan || col + colSpan - 1 > GRID_COLS;
  });

  if (!hasMissing && !needsClamp) return blocks;

  const occupiedCells = new Set<string>();

  // First pass: normalize existing positioned blocks and mark occupancy.
  const normalized = blocks.map((block) => {
    if (block.gridColumn === undefined || block.gridRow === undefined) return block;

    const nextGridColumn = clamp(block.gridColumn, 1, GRID_COLS);
    const nextGridRow = Math.max(1, block.gridRow);
    const nextColSpanRaw = clamp(block.colSpan, 1, GRID_COLS);
    const nextColSpan = Math.min(nextColSpanRaw, GRID_COLS - nextGridColumn + 1);
    const nextRowSpan = clamp(block.rowSpan, 1, MAX_ROW_SPAN);

    const changed =
      nextGridColumn !== block.gridColumn ||
      nextGridRow !== block.gridRow ||
      nextColSpan !== block.colSpan ||
      nextRowSpan !== block.rowSpan;

    const nextBlock = changed
      ? { ...block, gridColumn: nextGridColumn, gridRow: nextGridRow, colSpan: nextColSpan, rowSpan: nextRowSpan }
      : block;

    if (changed) didChange = true;
    markOccupied(occupiedCells, nextBlock);
    return nextBlock;
  });

  // Second pass: place missing blocks.
  const placed = normalized.map((block) => {
    if (block.gridColumn !== undefined && block.gridRow !== undefined) return block;

    const nextColSpan = clamp(block.colSpan, 1, GRID_COLS);
    const nextRowSpan = clamp(block.rowSpan, 1, MAX_ROW_SPAN);
    const pos = findNextAvailablePosition({ ...block, colSpan: nextColSpan, rowSpan: nextRowSpan }, occupiedCells);
    const nextBlock = { ...block, gridColumn: pos.col, gridRow: pos.row, colSpan: nextColSpan, rowSpan: nextRowSpan };
    markOccupied(occupiedCells, nextBlock);
    didChange = true;
    return nextBlock;
  });

  return didChange ? placed : blocks;
};

export const resizeBlockAndResolve = (blocks: BlockData[], blockId: string, requestedColSpan: number, requestedRowSpan: number) => {
  const target = blocks.find((b) => b.id === blockId);
  if (!target || target.gridColumn === undefined || target.gridRow === undefined) return blocks;

  // Clamp to grid bounds (9 cols, unlimited rows)
  const colSpan = clamp(requestedColSpan, 1, Math.min(GRID_COLS - target.gridColumn + 1, GRID_COLS));
  const rowSpan = clamp(requestedRowSpan, 1, MAX_ROW_SPAN);

  if (colSpan === target.colSpan && rowSpan === target.rowSpan) return blocks;

  const resized = { ...target, colSpan, rowSpan };
  // Move resized block to end of array (appears on top)
  const nextBlocks = [...blocks.filter((b) => b.id !== blockId), resized];

  return nextBlocks;
};

// Reflow grid: clear all positions and re-place blocks in order (compacts the grid)
export const reflowGrid = (blocks: BlockData[]): BlockData[] => {
  if (blocks.length === 0) return blocks;

  // Sort blocks by their current position (row first, then column)
  const sorted = [...blocks].sort(byPosition);

  // Clear all positions and re-place using auto-placement
  const cleared = sorted.map(b => ({ ...b, gridColumn: undefined, gridRow: undefined }));

  // Use ensureBlocksHavePositions to re-place all blocks
  return ensureBlocksHavePositions(cleared);
};

// Resolve overlaps: check all blocks and move any that overlap
export const resolveOverlaps = (blocks: BlockData[]): BlockData[] => {
  if (blocks.length === 0) return blocks;

  // Sort by position to maintain visual order
  const sorted = [...blocks].sort(byPosition);

  const result: BlockData[] = [];
  const occupiedCells = new Set<string>();

  const hasOverlap = (block: BlockData): boolean => {
    if (block.gridColumn === undefined || block.gridRow === undefined) return false;
    const cols = Math.min(block.colSpan, GRID_COLS);
    for (let c = block.gridColumn; c < block.gridColumn + cols; c++) {
      for (let r = block.gridRow; r < block.gridRow + block.rowSpan; r++) {
        if (occupiedCells.has(`${c}-${r}`)) return true;
      }
    }
    return false;
  };

  for (const block of sorted) {
    if (block.gridColumn === undefined || block.gridRow === undefined || hasOverlap(block)) {
      // Find new position for this block
      const pos = findNextAvailablePosition(block, occupiedCells);
      const movedBlock = { ...block, gridColumn: pos.col, gridRow: pos.row };
      markOccupied(occupiedCells, movedBlock);
      result.push(movedBlock);
    } else {
      // No overlap, keep position
      markOccupied(occupiedCells, block);
      result.push(block);
    }
  }

  return result;
};
