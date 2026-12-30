import { Fragment, useEffect, useMemo, useState } from 'react'
import { isText, structureStatus, type Entry, type Row, type Status } from './imageComparison'
import { Pagination, StatusLabel, pageSize } from './comparisonDisplay'
import { desktop } from './desktop'
import type { ComparisonSide, Detail, DocumentInfo, TextMetadata } from './inspection'
import { byteCount, Facts, offsetHex } from './inspectionDisplay'
import { compareJson, formatJson } from './json'

type Loaded = { detail: Detail; formatted: string | null } | { error: string }
type ReportStatus = (key: string, status: Status) => void

export function ComparisonDetail({ row, left, right, reportStatus }: {
  row: Row; left: DocumentInfo; right: DocumentInfo; reportStatus?: ReportStatus
}) {
  const choose = row.status === '対応未確定' || row.left.length > 1 || row.right.length > 1
  const [l, setLeft] = useState(row.left.length === 1 && row.status !== '対応未確定' ? row.left[0] : undefined)
  const [r, setRight] = useState(row.right.length === 1 && row.status !== '対応未確定' ? row.right[0] : undefined)
  return <section className="comparison-detail" aria-label="比較詳細">
    <div className="panel-title"><h2>比較詳細 · {row.label}</h2></div>
    {choose && <div className="comparison-pair panel-body">
      <EntryPicker title="左" entries={row.left} selection={l} onSelect={setLeft} />
      <EntryPicker title="右" entries={row.right} selection={r} onSelect={setRight} />
    </div>}
    <SelectedPair key={`${l?.index}:${r?.index}`} row={row} left={left} right={right}
      l={l} r={r} reportStatus={reportStatus} />
  </section>
}

function EntryPicker({ title, entries, selection, onSelect }: {
  title: string; entries: Entry[]; selection?: Entry; onSelect: (entry?: Entry) => void
}) {
  const [page, setPage] = useState(0)
  const pageEntries = entries.slice(page * pageSize, (page + 1) * pageSize)
  if (!entries.length) return <p className="muted">{title}の候補なし</p>
  return <div>
    <label className="comparison-picker">{title}の項目
      <select value={selection && pageEntries.includes(selection) ? selection.index : ''}
        onChange={(event) => onSelect(pageEntries.find((entry) => String(entry.index) === event.target.value))}>
        <option value="">{selection && !pageEntries.includes(selection) ? `#${selection.index + 1} を選択中` : '項目を選択'}</option>
        {pageEntries.map(({ chunk, index }) => <option key={index} value={index}>
          #{index + 1} · {offsetHex(chunk.offset)} · {byteCount(chunk.length)}
        </option>)}
      </select>
    </label>
    <Pagination count={entries.length} page={page} onPage={setPage} label={`${title}の候補のページ`} />
  </div>
}

function useDetail(side: ComparisonSide, id: number, entry?: Entry) {
  const [loaded, setLoaded] = useState<Loaded>()
  useEffect(() => {
    if (!entry) return
    let active = true
    void desktop.detail(id, entry.index, side).then((detail) => {
      if (active) setLoaded({ detail, formatted: detail.text ? formatJson(detail.text.text) : null })
    }).catch((error) => { if (active) setLoaded({ error: String(error) }) })
    return () => { active = false }
  }, [side, id, entry])
  return loaded
}

function SelectedPair({ row, left, right, l, r, reportStatus }: {
  row: Row; left: DocumentInfo; right: DocumentInfo; l?: Entry; r?: Entry; reportStatus?: ReportStatus
}) {
  const a = useDetail('left', left.id, l)
  const b = useDetail('right', right.id, r)
  const [raw, setRaw] = useState(false)
  const [jsonPage, setJsonPage] = useState(0)
  const [expandedJson, setExpandedJson] = useState<number>()
  const af = a && 'detail' in a ? a.formatted : null
  const bf = b && 'detail' in b ? b.formatted : null
  const json = useMemo(() => af !== null && bf !== null ? compareJson(af, bf, jsonPage, pageSize) : null, [af, bf, jsonPage])
  const { label, status, payloadStatus, fieldsStatus } = detailStatus(row, a, b, json, l, r)
  useEffect(() => {
    if (a && b) reportStatus?.(row.key, status)
  }, [a, b, reportStatus, row.key, status])

  function changeJsonPage(page: number) {
    setExpandedJson(undefined)
    setJsonPage(page)
  }

  return <div className="panel-body">
    <div className="comparison-detail-status" aria-live="polite">
      {l && r && <span>構造 <StatusLabel status={structureStatus(l, r)} /></span>}
      <span>{label} <StatusLabel status={payloadStatus ?? status} /></span>
      {fieldsStatus && <span>{fieldsStatus === '変更' && '表示項目 '}<StatusLabel status={fieldsStatus} /></span>}
    </div>
    {(af !== null || bf !== null) && <div className="view-switch text-switch" role="group" aria-label="比較本文の表示形式">
      <button aria-pressed={!raw} onClick={() => setRaw(false)}>整形 JSON</button>
      <button aria-pressed={raw} onClick={() => setRaw(true)}>元のテキスト</button>
    </div>}
    <div className="comparison-pair">
      <DetailSide title="左" entry={l} loaded={a} raw={raw} hasCandidates={row.left.length > 0} />
      <DetailSide title="右" entry={r} loaded={b} raw={raw} hasCandidates={row.right.length > 0} />
    </div>
    {json && <div className="text-detail">
      <h3 className="text-toolbar">JSON の値の差分</h3>
      {json.changes.length ? <>
        <div className="table-scroll">
          <table className="comparison-table json-changes" aria-label="JSON の値の差分">
            <thead><tr><th scope="col">パス</th><th scope="col">左の値</th><th scope="col">右の値</th></tr></thead>
            <tbody>{json.changes.map(({ path, left, right, fullValues }, index) => {
              const expanded = expandedJson === index
              const action = expanded ? '完全な値を閉じる' : '完全な値を表示'
              return <Fragment key={index}>
                <tr>
                  <td>{path}
                    {fullValues && <div><button className="secondary" aria-expanded={expanded}
                      aria-label={`${action} ${path}`} onClick={() => setExpandedJson(expanded ? undefined : index)}>{action}</button></div>}
                  </td>
                  <td>{left ?? '項目なし'}</td><td>{right ?? '項目なし'}</td>
                </tr>
                {expanded && fullValues && <tr><td colSpan={3}><div className="comparison-pair">
                  <div>左の完全な値<pre className="metadata-body" aria-label="左の完全な JSON 値" tabIndex={0}>{fullValues.left ?? '項目なし'}</pre></div>
                  <div>右の完全な値<pre className="metadata-body" aria-label="右の完全な JSON 値" tabIndex={0}>{fullValues.right ?? '項目なし'}</pre></div>
                </div></td></tr>}
              </Fragment>
            })}</tbody>
          </table>
        </div>
        {(jsonPage > 0 || json.hasNext) && <nav className="pagination" aria-label="JSON 差分のページ">
          <button className="secondary" disabled={jsonPage === 0} onClick={() => changeJsonPage(jsonPage - 1)}>前のページ</button>
          <span aria-live="polite">{jsonPage + 1} ページ</span>
          <button className="secondary" disabled={!json.hasNext} onClick={() => changeJsonPage(jsonPage + 1)}>次のページ</button>
        </nav>}
      </> : <p className="muted">JSON の値は一致しています。</p>}
    </div>}
  </div>
}

function comparableFields(detail: Detail) {
  return detail.fields.filter(({ label }) => label !== 'Marker code' && label !== 'Metadata')
}

function detailStatus(row: Row, a: Loaded | undefined, b: Loaded | undefined, json: ReturnType<typeof compareJson> | null,
  leftEntry?: Entry, rightEntry?: Entry): {
  label: string; status: Status; fieldsStatus?: Status; payloadStatus?: Status
} {
  if (a && 'error' in a || b && 'error' in b) return { label: '詳細', status: '取得不能' }
  if (!a || !b) return { label: '詳細', status: row.left.length && row.right.length
    ? row.status === '対応未確定' ? '対応未確定' : '未比較'
    : row.status }
  const l = a.detail.text
  const r = b.detail.text
  if (l && r) {
    const sameBody = json ? !json.changes.length : l.text === r.text
    const sameProperties = l.keyword === r.keyword && l.encoding === r.encoding && l.compressed === r.compressed &&
      l.languageTag === r.languageTag && l.translatedKeyword === r.translatedKeyword
    return { label: json ? 'JSON の値・属性' : '本文・属性', status: sameBody && sameProperties ? '一致' : '変更' }
  }
  const left = comparableFields(a.detail)
  const right = comparableFields(b.detail)
  const leftChunk = leftEntry?.chunk
  const rightChunk = rightEntry?.chunk
  const exif = leftChunk?.name === 'eXIf' || leftChunk?.application === 'Exif'
  const label = exif ? 'Exif データ' : '本文'
  const hasFields = left.length > 0 || right.length > 0
  const fieldsMatch = JSON.stringify(left) === JSON.stringify(right)
  if (hasFields && leftChunk?.code === 0xFE) return { label, status: fieldsMatch ? '一致' : '変更' }
  if (!leftChunk || !rightChunk || (!hasFields && !exif)) return { label, status: '未比較' }

  // Equal lengths and computed CRCs do not establish equality of opaque data.
  const crcDiffers = leftChunk.computedCrc !== undefined && rightChunk.computedCrc !== undefined &&
    leftChunk.computedCrc !== rightChunk.computedCrc
  const payloadStatus = !fieldsMatch || crcDiffers || leftChunk.length !== rightChunk.length ? '変更' : '未比較'
  const fieldsStatus = hasFields ? fieldsMatch ? '表示項目一致' : '変更' : undefined
  return {
    label,
    status: payloadStatus === '変更' ? '変更' : fieldsStatus ?? '未比較',
    payloadStatus,
    fieldsStatus,
  }
}

function textFacts(text: TextMetadata): [string, string][] {
  return [
    ['Keyword', text.keyword],
    ['Encoding', text.encoding],
    ['Compression', text.compressed ? 'Deflate (zlib)' : 'なし'],
    ...(text.languageTag === null ? [] : [['Language Tag', text.languageTag || '空'] as [string, string]]),
    ...(text.translatedKeyword === null ? [] : [['Translated Keyword', text.translatedKeyword || '空'] as [string, string]]),
  ]
}

function crc(value: number) {
  return '0x' + value.toString(16).toUpperCase().padStart(8, '0')
}

function DetailSide({ title, entry, loaded, raw, hasCandidates }: {
  title: string; entry?: Entry; loaded?: Loaded; raw: boolean; hasCandidates: boolean
}) {
  if (!entry) return <section className="comparison-side">
    <h3>{title}</h3><p className="muted">{hasCandidates ? '項目を選択してください' : '読み取れた項目なし'}</p>
  </section>
  const { chunk, index } = entry
  const detail = loaded && 'detail' in loaded ? loaded.detail : null
  const text = detail?.text
  const body = text && !raw && loaded && 'formatted' in loaded ? loaded.formatted ?? text.text : text?.text
  return <section className="comparison-side">
    <h3>{title} · #{index + 1}</h3>
    <p className="muted">{chunk.description}</p>
    <Facts fields={[
      ['データサイズ', byteCount(chunk.length)],
      ['オフセット', `${offsetHex(chunk.offset)} (${chunk.offset})`],
      ...(chunk.storedCrc !== undefined && chunk.computedCrc !== undefined ? [
        ['保存された CRC', crc(chunk.storedCrc)],
        ['計算した CRC', crc(chunk.computedCrc)],
        ['CRC の検証', chunk.storedCrc === chunk.computedCrc ? '一致' : '不一致'],
      ] as [string, string][] : []),
    ]} />
    {!!chunk.issues?.length && <ul className="detail-warnings">{chunk.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>}
    {!loaded && <p className="muted" role="status">詳細を読み込み中…</p>}
    {loaded && 'error' in loaded && <p className="message problem" role="alert">取得不能 · {loaded.error}</p>}
    {detail && <Facts fields={detail.fields.map(({ label, value }) => [label, value || '空'])} />}
    {detail && !text && !comparableFields(detail).length && !isText(chunk) && <p className="muted">本文の比較表示に未対応</p>}
    {text && <>
      <Facts fields={textFacts(text)} />
      <pre className="metadata-body" aria-label={`${title}のテキスト本文`} tabIndex={0}>{body}</pre>
      {body === '' && <p className="muted">空のテキスト</p>}
    </>}
  </section>
}
