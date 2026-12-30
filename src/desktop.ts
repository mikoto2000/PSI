import { listen } from '@tauri-apps/api/event'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { invoke } from '@tauri-apps/api/core'

import type { ComparisonSide, Detail, DocumentInfo } from './inspection'

export const desktop = {
  onDrop: (handler: () => void) => listen('png-drop', handler),
  openDrop: () => invoke<DocumentInfo | null>('open_drop'),
  copy: (text: string) => writeText(text),
  pick: (side?: ComparisonSide) => invoke<DocumentInfo | null>('pick_png', { side }),
  closeComparison: (side: ComparisonSide, id: number) => invoke<void>('close_comparison', { side, id }),
  adjacent: (id: number, direction: 'previous' | 'next') => invoke<DocumentInfo | null>('adjacent_png', { id, direction }),
  detail: (id: number, index: number, side?: ComparisonSide) => invoke<Detail>('chunk_detail', { id, index, side }),
  preview: (id: number, side?: ComparisonSide) => invoke<ArrayBuffer>('png_preview', { id, side }),
}
