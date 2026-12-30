import type { Chunk, DocumentInfo } from './inspection'

export type Status = '一致' | '表示項目一致' | '変更' | '左のみ' | '右のみ' | '取得不能' | '未比較' | '対応未確定'
export type View = 'metadata' | 'structure'
export type Entry = { chunk: Chunk; index: number }
export type Row = {
  key: string
  label: string
  left: Entry[]
  right: Entry[]
  status: Status
}

const pngText = new Set(['tEXt', 'zTXt', 'iTXt'])
const pngMetadata = new Set(['PLTE', 'pHYs', 'gAMA', 'sRGB', 'cHRM', 'tIME', 'iCCP', 'eXIf'])

export function isText(chunk: Chunk) {
  return pngText.has(chunk.name)
}

export function formatName(report: DocumentInfo['report']) {
  return report.animated ? 'APNG' : report.format
}

function inMetadata(chunk: Chunk, format: string) {
  return format === 'PNG' ? isText(chunk) || pngMetadata.has(chunk.name)
    : chunk.code === 0xFE || chunk.code >= 0xE0 && chunk.code <= 0xEF
}

export function identify(chunk: Chunk, format: string) {
  if (format === 'JPEG') {
    return `${chunk.name} (FF ${chunk.code.toString(16).toUpperCase().padStart(2, '0')})` +
      (chunk.application ? ` · ${chunk.application}` : '')
  }
  if (isText(chunk)) return `${chunk.name} · ${chunk.textKeyword ?? 'Keyword 不明'}`
  if (!chunk.attributes) return `${chunk.name} (0x${chunk.code.toString(16).toUpperCase().padStart(8, '0')})`
  return chunk.name
}

function groups({ report }: DocumentInfo, view: View) {
  const result = new Map<string, Entry[]>()
  report.chunks.forEach((chunk, index) => {
    const text = report.format === 'PNG' && isText(chunk)
    if (view === 'metadata' && !inMetadata(chunk, report.format)) return
    // Text always uses Keyword identity, even when browsing the full structure.
    const key = JSON.stringify([report.format, chunk.code, chunk.application,
      text ? chunk.textKeyword ?? index : null])
    const group = result.get(key)
    const entry = { chunk, index }
    if (group) group.push(entry)
    else result.set(key, [entry])
  })
  return result
}

function unreadableKeywords({ report }: DocumentInfo) {
  return new Set(report.chunks.filter((chunk) => isText(chunk) && chunk.textKeyword == null)
    .map((chunk) => chunk.code))
}

export function compareRows(left: DocumentInfo, right: DocumentInfo, view: View): Row[] {
  const leftGroups = groups(left, view)
  const rightGroups = groups(right, view)
  const leftUnreadable = unreadableKeywords(left)
  const rightUnreadable = unreadableKeywords(right)
  const sameFormat = left.report.format === right.report.format
  const rows: Row[] = []
  for (const key of new Set([...leftGroups.keys(), ...rightGroups.keys()])) {
    const a = leftGroups.get(key) ?? []
    const b = rightGroups.get(key) ?? []
    const chunk = (a[0] ?? b[0]).chunk
    const format = (a.length ? left : right).report.format
    const label = identify(chunk, format)
    function missing(leftPresent: boolean): Status {
      const other = leftPresent ? right.report : left.report
      const unreadable = leftPresent ? rightUnreadable : leftUnreadable
      if (sameFormat && (!other.complete || isText(chunk) && unreadable.has(chunk.code))) return '取得不能'
      return leftPresent ? '左のみ' : '右のみ'
    }

    if (isText(chunk) && chunk.textKeyword == null) {
      // An unreadable Keyword cannot be matched to any entry on the opposite side.
      if (a.length) rows.push({ key: key + 'left', label, left: a, right: [], status: '取得不能' })
      if (b.length) rows.push({ key: key + 'right', label, left: [], right: b, status: '取得不能' })
    } else if (isText(chunk)) {
      const ambiguous = a.length > 0 && b.length > 0 &&
        (!left.report.complete || !right.report.complete || a.length > 1 || b.length > 1 ||
          leftUnreadable.has(chunk.code) || rightUnreadable.has(chunk.code))
      const status = ambiguous ? '対応未確定' : a.length && b.length
        ? view === 'metadata' ? '未比較' : structureStatus(a[0], b[0])
        : missing(Boolean(a.length))
      rows.push({ key, label, left: a, right: b, status })
    } else {
      for (let occurrence = 0; occurrence < Math.max(a.length, b.length); occurrence++) {
        const l = a[occurrence]
        const r = b[occurrence]
        const status = l && r ? view === 'metadata' ? '未比較' : structureStatus(l, r) : missing(Boolean(l))
        rows.push({ key: `${key}:${occurrence}`, label, left: l ? [l] : [], right: r ? [r] : [], status })
      }
    }
  }
  return rows.sort((a, b) =>
    (a.left[0]?.index ?? Infinity) - (b.left[0]?.index ?? Infinity) ||
    (a.right[0]?.index ?? Infinity) - (b.right[0]?.index ?? Infinity))
}

export function structureStatus(a: Entry, b: Entry): Status {
  return a.index === b.index && a.chunk.length === b.chunk.length && a.chunk.offset === b.chunk.offset &&
    a.chunk.storedCrc === b.chunk.storedCrc && a.chunk.computedCrc === b.chunk.computedCrc ? '一致' : '変更'
}
