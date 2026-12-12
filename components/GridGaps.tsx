import React, { useLayoutEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import type { BlockData } from '../types';
import { GRID_COLS, getOccupiedCells } from '../services/grid';

interface GridGapsProps {
  grid: React.RefObject<HTMLElement | null>;
  blocks: BlockData[];
  fromRow: number;
  lastRow: number;
  stacked: boolean;
  dragging: boolean;
  highlighted: number | null;
  onSelect: (column: number, row: number) => void;
  onDragOver: React.DragEventHandler;
  onDrop: React.DragEventHandler;
}

// A sparse import can put a block on row 10,000. The add-rows button
// establishes the full grid height. Only render nearby empty drop targets.
const GridGaps = ({
  grid, blocks, fromRow, lastRow, stacked, dragging, highlighted, onSelect, onDragOver, onDrop,
}: GridGapsProps) => {
  const virtual = !stacked && lastRow > 32;
  const [range, setRange] = useState({ first: 1, last: 32 });
  const occupied = useMemo(() => getOccupiedCells(blocks), [blocks]);

  useLayoutEffect(() => {
    const element = grid.current;
    if (!virtual || !element) return;
    let pending = 0;
    const measure = () => {
      pending = 0;
      const style = window.getComputedStyle(element);
      const step = parseFloat(style.gridAutoRows) + parseFloat(style.rowGap);
      if (!(step > 0)) return;
      const offset = -element.getBoundingClientRect().top;
      const first = Math.max(1, Math.floor(offset / step) - 3);
      const last = Math.min(lastRow, Math.ceil((offset + window.innerHeight) / step) + 4);
      setRange(old => old.first === first && old.last === last ? old : { first, last });
    };
    const schedule = () => {
      if (!pending) pending = window.requestAnimationFrame(measure);
    };
    measure();
    const observer = new ResizeObserver(schedule);
    observer.observe(document.body);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.cancelAnimationFrame(pending);
    };
  }, [grid, virtual, lastRow]);

  const cells: React.ReactElement[] = [];
  const first = virtual ? range.first : fromRow;
  const last = virtual ? Math.min(lastRow, range.last) : lastRow;
  for (let row = first; row <= last; row += stacked ? 3 : 1) {
    for (let col = 1; col <= (stacked ? 1 : GRID_COLS); col++) {
      const key = col + '-' + row;
      if (occupied.has(key)) continue;
      const active = dragging && highlighted === row * GRID_COLS + col;
      cells.push(
        <button
          key={key}
          type="button"
          aria-label={`Add a block in row ${row}, column ${col}`}
          style={{ gridColumnStart: stacked ? 'auto' : col, gridRowStart: stacked ? 'auto' : row }}
          onDragEnter={onDragOver}
          onDragOver={onDragOver}
          onDrop={onDrop}
          onClick={() => onSelect(col, row)}
          className={`min-h-12 border border-dashed rounded-md flex items-center justify-center transition-colors group cursor-pointer ${
            active ? 'border-violet-500 bg-violet-100 text-violet-600' :
              dragging ? 'border-gray-300 bg-gray-50/50 hover:border-violet-400 hover:bg-violet-50' :
                'border-gray-200 bg-gray-50/30 hover:border-gray-300 hover:bg-gray-100/50'
          }`}
        >
          {dragging ? <Plus size={14} /> : (
            <span className="flex items-center gap-2 text-sm text-gray-600 md:opacity-0 md:group-hover:opacity-100 md:group-focus-visible:opacity-100">
              <Plus size={14} />{stacked && 'Add block'}
            </span>
          )}
        </button>
      );
    }
  }
  return <>{cells}</>;
};

export default GridGaps;
