import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { desktop } from './desktop'
import type { Chunk, DocumentInfo } from './inspection'
import { compareJson, formatJson } from './json'

vi.mock('./desktop', () => ({
  desktop: { pick: vi.fn(), detail: vi.fn(), preview: vi.fn(), onDrop: vi.fn(), openDrop: vi.fn(), adjacent: vi.fn(), copy: vi.fn(), closeComparison: vi.fn() },
}))

function chunk(name: string, description: string, offset: number, crcOk = true, textKeyword: string | null = null): Chunk {
  return {
    name, description, offset, code: [...name].reduce((code, char) => (code * 256) + char.charCodeAt(0), 0),
    length: 13, storedCrc: 42, computedCrc: crcOk ? 42 : 43,
    issues: [], textKeyword, attributes: { ancillary: textKeyword !== null, private: false, reservedBitSet: false, safeToCopy: false },
  }
}

const sample: DocumentInfo = {
  id: 1, name: 'sample.png', size: 425,
  report: {
    format: 'PNG',
    complete: true,
    header: { width: 32, height: 24, bitDepth: 8, colorName: 'Truecolor with alpha' },
    issues: [],
    chunks: [chunk('IHDR', 'Image header', 8), chunk('IDAT', 'Compressed image data', 33, false), chunk('IEND', 'End of datastream', 58)],
  },
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(desktop.onDrop).mockResolvedValue(vi.fn())
  vi.mocked(desktop.pick).mockResolvedValue(sample)
  vi.mocked(desktop.detail).mockImplementation(async (_, index) => ({
    fields: index === 0 ? [{ label: 'Width', value: '32' }] : [],
    text: null,
  }))
  vi.mocked(desktop.preview).mockResolvedValue(new ArrayBuffer(8))
  vi.mocked(desktop.closeComparison).mockResolvedValue(undefined)
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:preview'), revokeObjectURL: vi.fn() })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function comparisonPng(name: string, keywords: (string | null)[], complete = true): DocumentInfo {
  return {
    ...sample,
    name,
    report: {
      ...sample.report,
      complete,
      chunks: [sample.report.chunks[0], ...keywords.map((keyword, index) =>
        chunk('tEXt', 'Latin-1 text', 33 + index * 30, true, keyword))],
    },
  }
}

async function openComparison(user: ReturnType<typeof userEvent.setup>, left: DocumentInfo, right: DocumentInfo) {
  vi.mocked(desktop.pick).mockResolvedValueOnce(left).mockResolvedValueOnce(right)
  await user.click(screen.getByRole('button', { name: '2枚を比較' }))
  await user.click(screen.getByRole('button', { name: '左の画像を開く' }))
  await user.click(screen.getByRole('button', { name: '右の画像を開く' }))
}

function metadata(keyword: string, text: string) {
  return { fields: [], text: { keyword, text, languageTag: null, translatedKeyword: null, compressed: false, encoding: 'Latin-1' } }
}

describe('image comparison', () => {
  it('pages JSON changes and makes over-depth JSON available as plain text', () => {
    const left = JSON.stringify(Array(201).fill(0))
    const right = JSON.stringify(Array(201).fill(1))
    const first = compareJson(left, right, 0, 200)
    expect(first.changes).toHaveLength(200)
    expect(first.hasNext).toBe(true)
    expect(compareJson(left, right, 1, 200)).toEqual({
      changes: [{ path: '$[200]', left: '0', right: '1' }],
      hasNext: false,
    })
    const deep = '['.repeat(121) + '0' + ']'.repeat(121)
    expect(formatJson(deep)).toBeNull()
  })

  it('identifies equal, changed and one-sided metadata without requesting all bodies', async () => {
    const user = userEvent.setup()
    vi.mocked(desktop.detail).mockImplementation(async (_, index, side) => index === 1
      ? metadata('equal', '') : metadata('changed', side === 'left' ? '日本語の左' : '日本語の右'))
    render(<App />)
    await openComparison(user, comparisonPng('left.png', ['equal', 'changed', 'only left']),
      comparisonPng('right.png', ['equal', 'changed', 'only right']))

    expect(await screen.findByRole('img', { name: 'left.png のプレビュー' })).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: 'right.png のプレビュー' })).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'メタデータの比較' })
    expect(within(table).getByRole('row', { name: /only left/ })).toHaveTextContent('左のみ')
    expect(within(table).getByRole('row', { name: /only right/ })).toHaveTextContent('右のみ')
    expect(desktop.detail).not.toHaveBeenCalled()
    await user.click(within(table).getByRole('button', { name: /equal/ }))
    await waitFor(() => expect(within(table).getByRole('row', { name: /equal/ })).toHaveTextContent('一致'))
    expect(screen.getAllByText('空のテキスト')).toHaveLength(2)
    await user.click(within(table).getByRole('button', { name: /changed/ }))
    await waitFor(() => expect(within(table).getByRole('row', { name: /changed/ })).toHaveTextContent('変更'))
    expect(screen.getByLabelText('左のテキスト本文')).toHaveTextContent('日本語の左')
    expect(screen.getByLabelText('右のテキスト本文')).toHaveTextContent('日本語の右')
    expect(desktop.detail).toHaveBeenLastCalledWith(1, 2, 'right')
  })

  it('keeps reordered duplicate candidates and compares exact JSON values only after selection', async () => {
    const user = userEvent.setup()
    const jsonLeft = '{"id":9007199254740992,"step":0,"step":[1,2],"same":"a"}'
    const jsonRight = '{ "same":"\\u0061","step":0,"step":[1,3],"id":9007199254740993 }'
    vi.mocked(desktop.detail).mockImplementation(async (_, index, side) => metadata('duplicate',
      side === 'left' && index === 2 ? jsonLeft : side === 'right' && index === 1 ? jsonRight : 'other'))
    render(<App />)
    await openComparison(user, comparisonPng('left.png', ['duplicate', 'duplicate', 'duplicate']),
      comparisonPng('right.png', ['duplicate', 'duplicate']))
    const table = screen.getByRole('table', { name: 'メタデータの比較' })
    expect(within(table).getByRole('row', { name: /duplicate/ })).toHaveTextContent('対応未確定')
    await user.click(within(table).getByRole('button', { name: /duplicate/ }))
    expect(desktop.detail).not.toHaveBeenCalled()
    expect(within(screen.getByLabelText('左の項目')).getAllByRole('option')).toHaveLength(4)
    expect(within(screen.getByLabelText('右の項目')).getAllByRole('option')).toHaveLength(3)
    await user.selectOptions(screen.getByLabelText('左の項目'), '2')
    await user.selectOptions(screen.getByLabelText('右の項目'), '1')
    const diff = await screen.findByRole('table', { name: 'JSON の値の差分' })
    expect(within(diff).getByRole('row', { name: /\["id"\]/ })).toHaveTextContent('90071992547409929007199254740993')
    expect(within(diff).getByRole('row', { name: /\["step"\]#2\[1\]/ })).toHaveTextContent('23')
    expect(within(diff).getAllByRole('row')).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: '元のテキスト' }))
    expect(screen.getByLabelText('右のテキスト本文').textContent).toBe(jsonRight)
  })

  it('keeps partial reports, unreadable Keywords and preview errors visible independently', async () => {
    const user = userEvent.setup()
    vi.mocked(desktop.preview).mockRejectedValueOnce('APNG preview is unavailable')
    vi.mocked(desktop.detail).mockRejectedValueOnce('detail exceeds the 4194304-byte limit')
    const left = comparisonPng('left.apng', ['known', null])
    left.report.animated = true
    render(<App />)
    await openComparison(user, left, comparisonPng('right.png', [], false))
    expect(await screen.findByText('APNG preview is unavailable')).toBeInTheDocument()
    expect(screen.getByText(/走査が途中で終了/)).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'メタデータの比較' })
    expect(within(table).getByRole('row', { name: /known/ })).toHaveTextContent('取得不能')
    expect(within(table).getByRole('row', { name: /Keyword 不明/ })).toHaveTextContent('取得不能')
    await user.click(within(table).getByRole('button', { name: /known/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('4194304-byte limit')
    expect(screen.getByRole('img', { name: 'right.png のプレビュー' })).toBeInTheDocument()
  })

  it('leaves a singleton Keyword pair unconfirmed on a partial scan in both views', async () => {
    const user = userEvent.setup()
    vi.mocked(desktop.detail).mockResolvedValue(metadata('shared', 'known content'))
    render(<App />)
    await openComparison(user, comparisonPng('left.png', ['shared'], false),
      comparisonPng('right.png', ['shared']))

    for (const view of ['メタデータ', '構造']) {
      await user.click(screen.getByRole('button', { name: view }))
      const table = screen.getByRole('table', { name: `${view}の比較` })
      const row = within(table).getByRole('row', { name: /shared/ })
      expect(row).toHaveTextContent('対応未確定')
      await user.click(within(row).getByRole('button'))
      expect(desktop.detail).not.toHaveBeenCalled()
      expect(screen.getByLabelText('左の項目')).toHaveValue('')
      expect(screen.getByLabelText('右の項目')).toHaveValue('')
    }
    await user.selectOptions(screen.getByLabelText('左の項目'), '1')
    await user.selectOptions(screen.getByLabelText('右の項目'), '1')
    expect(await screen.findByLabelText('右のテキスト本文')).toHaveTextContent('known content')
    expect(within(screen.getByRole('table', { name: '構造の比較' }))
      .getByRole('row', { name: /shared/ })).toHaveTextContent('対応未確定')
  })

  it('separates matching Exif display fields from overall metadata in both the list and detail', async () => {
    const user = userEvent.setup()
    // Same TIFF header and directory layout, with Orientation values 1 and 3.
    const first = { ...chunk('eXIf', 'Exif profile', 33), length: 26, storedCrc: 0xBD8D1830, computedCrc: 0xBD8D1830 }
    const left = comparisonPng('left.png', [])
    const right = comparisonPng('right.png', [])
    left.report.chunks.push(first)
    right.report.chunks.push({ ...first, storedCrc: 0xFFA81F4D, computedCrc: 0xFFA81F4D })
    vi.mocked(desktop.detail).mockResolvedValue({
      fields: [
        { label: 'Byte Order', value: 'Little-endian (II)' },
        { label: 'First IFD Offset', value: '8' },
        { label: 'First IFD Entries', value: '1' },
      ],
      text: null,
    })
    render(<App />)
    await openComparison(user, left, right)
    const exifRow = () => within(screen.getByRole('table', { name: 'メタデータの比較' })).getByRole('row', { name: /eXIf/ })
    const changed = exifRow()
    await user.click(within(changed).getByRole('button'))
    await waitFor(() => expect(within(changed).getAllByRole('cell').at(-1)).toHaveTextContent(/^変更$/))
    const detail = screen.getByRole('region', { name: '比較詳細' })
    expect(within(detail).getByText('Exif データ')).toHaveTextContent('変更')
    expect(within(detail).getByText('表示項目一致')).toBeInTheDocument()

    const withDamagedChecksum = comparisonPng('right-crc.png', [])
    withDamagedChecksum.report.chunks.push({ ...first, storedCrc: 0 })
    vi.mocked(desktop.pick).mockResolvedValueOnce({ ...withDamagedChecksum, id: 2 })
    await user.click(screen.getByRole('button', { name: '右の画像を開く' }))
    expect(await screen.findByText('right-crc.png')).toBeInTheDocument()
    const unknown = exifRow()
    await user.click(within(unknown).getByRole('button'))
    await waitFor(() => expect(within(unknown).getAllByRole('cell').at(-1)).toHaveTextContent(/^表示項目一致$/))
    expect(within(screen.getByRole('region', { name: '比較詳細' })).getByText('Exif データ')).toHaveTextContent('未比較')
  })

  it('reveals complete JSON values when their shortened previews are identical', async () => {
    const user = userEvent.setup()
    const left = 'a'.repeat(1024) + 'left'
    const right = 'a'.repeat(1024) + 'right'
    vi.mocked(desktop.detail).mockImplementation(async (_, _index, side) =>
      metadata('long', JSON.stringify({ value: side === 'left' ? left : right })))
    render(<App />)
    await openComparison(user, comparisonPng('left.png', ['long']), comparisonPng('right.png', ['long']))
    await user.click(screen.getByRole('button', { name: /tEXt · long/ }))
    const diff = await screen.findByRole('table', { name: 'JSON の値の差分' })
    const row = within(diff).getAllByRole('row')[1]
    const [, leftCell, rightCell] = within(row).getAllByRole('cell')
    expect(leftCell).toHaveTextContent(/…$/)
    expect(rightCell.textContent).toBe(leftCell.textContent)
    await user.click(within(row).getByRole('button', { name: '完全な値を表示 $["value"]' }))
    expect(screen.getByLabelText('左の完全な JSON 値').textContent).toBe(JSON.stringify(left))
    expect(screen.getByLabelText('右の完全な JSON 値').textContent).toBe(JSON.stringify(right))
    await user.click(within(row).getByRole('button', { name: '完全な値を閉じる $["value"]' }))
    expect(screen.queryByLabelText('左の完全な JSON 値')).not.toBeInTheDocument()
  })

  it('lists JPEG application types separately when comparing PNG with JPEG', async () => {
    const user = userEvent.setup()
    const jpeg: DocumentInfo = {
      ...sample,
      name: 'synthetic.jpg',
      report: {
        ...sample.report,
        format: 'JPEG',
        chunks: ['XMP', 'Exif'].map((application, index) => ({
          name: 'APP1', application, code: 0xE1, offset: index * 30 + 2, length: 28, description: 'Application data',
        })),
      },
    }
    render(<App />)
    await openComparison(user, comparisonPng('plain.png', []), jpeg)
    const table = screen.getByRole('table', { name: 'メタデータの比較' })
    expect(within(table).getByRole('row', { name: /APP1.*XMP/ })).toHaveTextContent('右のみ')
    expect(within(table).getByRole('row', { name: /APP1.*Exif/ })).toHaveTextContent('右のみ')
    await user.click(screen.getByRole('button', { name: '構造' }))
    expect(within(screen.getByRole('table', { name: '構造の比較' })).getByRole('row', { name: /IHDR/ })).toHaveTextContent('左のみ')
  })

  it('keeps the loaded side on cancel or failure and ignores the old detail after replacement', async () => {
    const user = userEvent.setup()
    let resolve: (value: ReturnType<typeof metadata>) => void = () => {}
    vi.mocked(desktop.detail).mockImplementation((_, index, side) => side === 'left'
      ? new Promise((done) => { resolve = done }) : Promise.resolve(metadata('paired', String(index))))
    render(<App />)
    await openComparison(user, comparisonPng('left.png', ['paired']), comparisonPng('right.png', ['paired']))
    await user.click(screen.getByRole('button', { name: /paired/ }))
    expect(await screen.findByLabelText('右のテキスト本文')).toHaveTextContent('1')
    const replace = screen.getByRole('button', { name: '左の画像を開く' })
    vi.mocked(desktop.pick).mockResolvedValueOnce(null)
    await user.click(replace)
    expect(screen.getByText('left.png')).toBeInTheDocument()
    vi.mocked(desktop.pick).mockRejectedValueOnce('Invalid image')
    await user.click(replace)
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid image')
    expect(screen.getByText('left.png')).toBeInTheDocument()
    vi.mocked(desktop.pick).mockResolvedValueOnce({ ...comparisonPng('empty.png', []), id: 2 })
    await user.click(replace)
    await act(async () => { resolve(metadata('paired', 'old detail')) })
    expect(screen.queryByText('old detail')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '比較詳細' })).not.toBeInTheDocument()
    vi.mocked(desktop.pick).mockResolvedValueOnce({ ...comparisonPng('also-empty.png', []), id: 2 })
    await user.click(screen.getByRole('button', { name: '右の画像を開く' }))
    expect(await screen.findByText('メタデータの項目はありません')).toBeInTheDocument()
  })

  it('discards a file selected after leaving comparison and keeps single-image navigation', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '画像を開く' }))
    expect(await screen.findByText('sample.png')).toBeInTheDocument()
    let resolve: (value: DocumentInfo) => void = () => {}
    vi.mocked(desktop.pick).mockReturnValueOnce(new Promise((done) => { resolve = done }))
    await user.click(screen.getByRole('button', { name: '2枚を比較' }))
    await user.click(screen.getByRole('button', { name: '左の画像を開く' }))
    await user.keyboard('{ArrowRight}')
    expect(desktop.adjacent).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '単一画像に戻る' }))
    expect(screen.getByRole('button', { name: '2枚を比較' })).toBeDisabled()
    await act(async () => { resolve(comparisonPng('late.png', [])) })
    expect(desktop.closeComparison).toHaveBeenCalledWith('left', 1)
    expect(screen.getByText('sample.png')).toBeInTheDocument()
    expect(screen.queryByText('late.png')).not.toBeInTheDocument()
    vi.mocked(desktop.adjacent).mockResolvedValueOnce(null)
    await user.keyboard('{ArrowRight}')
    expect(desktop.adjacent).toHaveBeenCalledWith(1, 'next')
    expect(screen.getByText('sample.png')).toBeInTheDocument()
  })
})

describe('PNG inspection', () => {
  it('shows the empty state before a file is chosen', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'PNG Structure Inspector' })).toBeInTheDocument()
    expect(screen.getByText('PNG または JPEG を選択してください')).toBeInTheDocument()
  })

  it('opens a PNG, lists chunks in file order and changes details when selected', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '画像を開く' }))
    expect(await screen.findByText('sample.png')).toBeInTheDocument()
    expect(screen.getByText('32 × 24')).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: 'sample.png のプレビュー' })).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'チャンク一覧' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((row) => within(row).getByRole('button').textContent)).toEqual(['IHDR', 'IDAT', 'IEND'])
    expect(await screen.findByText('Width')).toBeInTheDocument()
    await user.click(within(table).getByRole('button', { name: 'IDAT' }))
    const detail = screen.getByRole('region', { name: 'チャンク詳細' })
    expect(within(detail).getByText('Compressed image data')).toBeInTheDocument()
    expect(within(detail).getByText('CRC 不一致')).toBeInTheDocument()
    expect(screen.queryByText('Width')).not.toBeInTheDocument()
    expect(vi.mocked(desktop.detail)).toHaveBeenLastCalledWith(1, 1)
  })

  it('reports an open failure and allows retry', async () => {
    vi.mocked(desktop.pick).mockRejectedValueOnce('Invalid PNG signature')
    const user = userEvent.setup()
    render(<App />)
    const open = screen.getByRole('button', { name: '画像を開く' })
    await user.click(open)
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid PNG signature')
    await user.click(open)
    expect(await screen.findByText('sample.png')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps the chunk list when the image cannot be displayed', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '画像を開く' }))
    fireEvent.error(await screen.findByRole('img', { name: 'sample.png のプレビュー' }))
    expect(screen.getByText('画像をプレビューできませんでした')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'チャンク一覧' })).toBeInTheDocument()
  })
})

it('shows JPEG markers and uses the JPEG preview MIME type', async () => {
  vi.mocked(desktop.pick).mockResolvedValueOnce({
    ...sample,
    name: 'sample.jpg',
    report: {
      ...sample.report,
      format: 'JPEG',
      chunks: [{ name: 'SOI', code: 0xD8, description: 'Start of image', offset: 0, length: 0 }],
    },
  })
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: '画像を開く' }))
  const table = await screen.findByRole('table', { name: 'マーカー一覧' })
  expect(within(table).getByRole('button', { name: 'SOI' })).toBeInTheDocument()
  expect(screen.queryByText(/CRC/)).not.toBeInTheDocument()
  expect(await screen.findByRole('img', { name: 'sample.jpg のプレビュー' })).toBeInTheDocument()
  expect(vi.mocked(URL.createObjectURL).mock.calls[0][0]).toMatchObject({ type: 'image/jpeg' })
})

describe('text metadata', () => {
  const metadataSample: DocumentInfo = {
    ...sample,
    report: {
      ...sample.report,
      chunks: [
        sample.report.chunks[0],
        chunk('tEXt', 'Latin-1 text', 33, true, 'prompt'),
        chunk('iTXt', 'International text', 58, true, 'prompt'),
        ...sample.report.chunks.slice(1).map((item) => ({ ...item, offset: item.offset + 50 })),
      ],
    },
  }
  const raw = '{"id":9007199254740993,"nodes":[{"key":"a","key":"b"}]}'
  const formatted = '{\n  "id": 9007199254740993,\n  "nodes": [\n    {\n      "key": "a",\n      "key": "b"\n    }\n  ]\n}'
  const text = { keyword: 'prompt', languageTag: 'ja', translatedKeyword: '指示', compressed: true, encoding: 'UTF-8' }

  beforeEach(() => {
    vi.mocked(desktop.pick).mockResolvedValue(metadataSample)
    vi.mocked(desktop.detail).mockImplementation(async (_, index) => ({
      fields: [],
      text: index === 1 || index === 2 ? { ...text, text: index === 1 ? raw : '日本語 {broken' } : null,
    }))
  })

  it('shows each duplicate keyword, opens details and falls back to plain text', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '画像を開く' }))
    await user.click(await screen.findByRole('button', { name: /テキストメタデータ/ }))
    const table = screen.getByRole('table', { name: 'テキストメタデータ一覧' })
    expect(within(table).getAllByText('prompt')).toHaveLength(2)
    expect(within(table).queryByText('IHDR')).not.toBeInTheDocument()
    await user.click(within(table).getByRole('button', { name: 'iTXt' }))
    expect(await screen.findByText('日本語 {broken')).toBeInTheDocument()
    expect(screen.getByText('指示')).toBeInTheDocument()
    expect(screen.getByText('ja')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '整形 JSON' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /すべてのチャンク/ }))
    expect(screen.getByRole('table', { name: 'チャンク一覧' })).toBeInTheDocument()
  })

  it('formats nested JSON without changing numbers or duplicate keys and copies the active view', async () => {
    const user = userEvent.setup()
    const copy = vi.mocked(desktop.copy)
    render(<App />)
    await user.click(screen.getByRole('button', { name: '画像を開く' }))
    await user.click(await screen.findByRole('button', { name: 'tEXt' }))
    const body = await screen.findByLabelText('テキスト本文')
    expect(body.textContent).toBe(formatted)
    await user.click(screen.getByRole('button', { name: 'JSON をコピー' }))
    expect(copy).toHaveBeenLastCalledWith(formatted)
    expect(screen.getByText('コピーしました')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '元のテキスト' }))
    expect(body.textContent).toBe(raw)
    await user.click(screen.getByRole('button', { name: 'テキストをコピー' }))
    expect(copy).toHaveBeenLastCalledWith(raw)
  })
})

it('opens a dropped PNG and replaces the previous document', async () => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: '画像を開く' }))
  expect(await screen.findByText('sample.png')).toBeInTheDocument()
  vi.mocked(desktop.openDrop).mockResolvedValue({ ...sample, id: 2, name: 'dropped.png' })
  const onDrop = vi.mocked(desktop.onDrop).mock.lastCall?.[0]
  expect(onDrop).toBeTypeOf('function')
  await act(async () => { onDrop?.() })
  expect(await screen.findByText('dropped.png')).toBeInTheDocument()
  expect(screen.queryByText('sample.png')).not.toBeInTheDocument()
})

it('pages through large chunk lists in file order', async () => {
  const user = userEvent.setup()
  const firstPage = Array.from({ length: 200 }, (_, index) => chunk('vpAg', 'Unknown chunk', 8 + index * 25))
  const chunks = [...firstPage, chunk('tEXt', 'Latin-1 text', 5008, true, 'Title'), chunk('IEND', 'End of datastream', 5033)]
  vi.mocked(desktop.pick).mockResolvedValue({ ...sample, report: { ...sample.report, chunks } })
  vi.mocked(desktop.detail).mockImplementation(async (_, index) => ({
    fields: [],
    text: index === 200
      ? { keyword: 'Title', text: 'Café', languageTag: null, translatedKeyword: null, compressed: false, encoding: 'Latin-1' }
      : null,
  }))

  function displayedOffsets(table: HTMLElement) {
    return within(table).getAllByRole('row').slice(1)
      .map((row) => Number(within(row).getAllByRole('cell')[2].textContent))
  }

  render(<App />)
  await user.click(screen.getByRole('button', { name: '画像を開く' }))
  const table = await screen.findByRole('table', { name: 'チャンク一覧' })
  expect(displayedOffsets(table)).toEqual(firstPage.map(({ offset }) => offset))
  await user.click(screen.getByRole('button', { name: '次のページ' }))
  const nextTable = screen.getByRole('table', { name: 'チャンク一覧' })
  expect(displayedOffsets(nextTable)).toEqual([5008, 5033])

  await user.click(within(nextTable).getByRole('button', { name: 'tEXt' }))
  const detail = within(screen.getByRole('region', { name: 'チャンク詳細' }))
  expect(detail.getByRole('heading', { name: 'tEXt' })).toBeInTheDocument()
  const body = await detail.findByLabelText('テキスト本文')
  expect(body.textContent).toBe('Café')
})

it('opens the latest dropped file after the current open finishes', async () => {
  const user = userEvent.setup()
  let finishPick: (document: DocumentInfo) => void = () => {}
  vi.mocked(desktop.pick).mockImplementationOnce(() => new Promise((resolve) => { finishPick = resolve }))
  vi.mocked(desktop.openDrop).mockResolvedValue({ ...sample, id: 2, name: 'dropped.png' })
  render(<App />)
  await user.click(screen.getByRole('button', { name: '画像を開く' }))
  const onDrop = vi.mocked(desktop.onDrop).mock.lastCall![0]

  onDrop()
  onDrop()
  expect(desktop.openDrop).not.toHaveBeenCalled()

  await act(async () => { finishPick(sample) })
  expect(await screen.findByText('dropped.png')).toBeInTheDocument()
  expect(desktop.openDrop).toHaveBeenCalledTimes(1)
})

it('uses left and right to navigate from the current document', async () => {
  const user = userEvent.setup()
  const adjacent = vi.mocked(desktop.adjacent)
  adjacent.mockResolvedValueOnce({ ...sample, id: 2, name: 'next.png' }).mockResolvedValueOnce(null)
  render(<App />)
  await user.keyboard('{ArrowRight}')
  expect(adjacent).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: '画像を開く' }))
  await screen.findByText('sample.png')
  await user.keyboard('{ArrowRight}')
  expect(await screen.findByText('next.png')).toBeInTheDocument()
  expect(adjacent).toHaveBeenLastCalledWith(1, 'next')
  await user.keyboard('{ArrowLeft}')
  expect(adjacent).toHaveBeenLastCalledWith(2, 'previous')
  expect(screen.getByText('next.png')).toBeInTheDocument()
})
