import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { compareRows, formatName, type Row, type Status, type View } from './imageComparison'
import { ComparisonDetail } from './ComparisonDetail'
import { Pagination, StatusLabel, pageSize } from './comparisonDisplay'
import { desktop } from './desktop'
import type { ComparisonSide, DocumentInfo } from './inspection'
import { byteCount, offsetHex } from './inspectionDisplay'
import { Preview } from './Preview'

const sides = ['left', 'right'] as const
const names = { left: '左', right: '右' }
const loadPreview = {
  left: (id: number) => desktop.preview(id, 'left'),
  right: (id: number) => desktop.preview(id, 'right'),
}

type Documents = Partial<Record<ComparisonSide, DocumentInfo>>

export function Comparison({ onPicking }: { onPicking: (busy: boolean) => void }) {
  const [documents, setDocuments] = useState<Documents>({})
  const [errors, setErrors] = useState<Partial<Record<ComparisonSide, string>>>({})
  const [busy, setBusy] = useState<ComparisonSide>()
  const active = useRef<Documents | null>(null)
  const picking = useRef(false)
  useEffect(() => {
    const session: Documents = {}
    active.current = session
    return () => {
      active.current = null
      for (const side of sides) {
        const open = session[side]
        if (open) close(side, open.id)
      }
    }
  }, [])

  async function pick(side: ComparisonSide) {
    const session = active.current
    if (!session || picking.current) return
    picking.current = true
    onPicking(true)
    setBusy(side)
    setErrors((previous) => ({ ...previous, [side]: undefined }))
    try {
      const selected = await desktop.pick(side)
      if (!selected) return
      if (active.current !== session) {
        close(side, selected.id)
        return
      }
      session[side] = selected
      setDocuments({ ...session })
    } catch (error) {
      if (active.current === session) setErrors((previous) => ({ ...previous, [side]: String(error) }))
    } finally {
      picking.current = false
      onPicking(false)
      if (active.current === session) setBusy(undefined)
    }
  }

  const { left, right } = documents
  return <>
    <div className="comparison-pair">
      {sides.map((side) => {
        const doc = documents[side]
        return <section className="comparison-side" key={side} aria-labelledby={`compare-${side}`}>
          <div className="comparison-side-title">
            <h2 id={`compare-${side}`}>{names[side]}の画像</h2>
            <button className="primary" disabled={busy !== undefined} onClick={() => void pick(side)}>{names[side]}の画像を開く</button>
          </div>
          {busy === side && <p role="status" className="muted">画像を読み込み中…</p>}
          {errors[side] && <p role="alert" className="message problem">画像を開けませんでした。{errors[side]}</p>}
          {doc ? <>
            <div className="file-id"><span className="file-tag">{formatName(doc.report)}</span><strong title={doc.name}>{doc.name}</strong></div>
            <Preview key={`preview-${doc.id}`} document={doc} loadPreview={loadPreview[side]} />
            <Diagnostics key={`diagnostics-${doc.id}`} doc={doc} />
          </> : <p className="panel panel-body muted">画像が選択されていません</p>}
        </section>
      })}
    </div>
    {left && right && <ComparisonResults key={`${left.id}:${right.id}`} left={left} right={right} />}
  </>
}

function close(side: ComparisonSide, id: number) {
  void desktop.closeComparison(side, id).catch(console.error)
}

function Diagnostics({ doc: { report } }: { doc: DocumentInfo }) {
  const warnings = useMemo(() => [
    ...report.issues,
    ...report.chunks.flatMap((chunk) => {
      const issues = [...chunk.issues ?? []]
      if (chunk.storedCrc !== chunk.computedCrc) issues.push('CRC 不一致')
      return issues.map((issue) => `${chunk.name} (${offsetHex(chunk.offset)}) — ${issue}`)
    }),
  ], [report])
  const [page, setPage] = useState(0)
  return <div>
    {!report.complete && <p className="message problem">走査が途中で終了しました。未検出項目の有無は取得不能です。</p>}
    {warnings.length > 0 ? <details className="message problem">
      <summary>構造警告 {warnings.length} 件</summary>
      <ul>{warnings.slice(page * pageSize, (page + 1) * pageSize).map((warning, index) => <li key={index}>{warning}</li>)}</ul>
      <Pagination count={warnings.length} page={page} onPage={setPage} label="構造警告のページ" />
    </details> : <p className="muted">構造警告 0 件</p>}
  </div>
}

function ComparisonResults({ left, right }: { left: DocumentInfo; right: DocumentInfo }) {
  const [view, setView] = useState<View>('metadata')
  return <>
    <section className="panel">
      <div className="panel-title"><h2>基本情報の比較</h2></div>
      <table aria-label="基本情報の比較">
        <ComparisonHead />
        <tbody>
          {[
            ['形式', formatName(left.report), formatName(right.report)],
            ['画像サイズ', dimensions(left), dimensions(right)],
            ['ビット深度', left.report.header?.bitDepth, right.report.header?.bitDepth],
            ['色形式', left.report.header?.colorName, right.report.header?.colorName],
            ['ファイルサイズ', byteCount(left.size), byteCount(right.size)],
          ].map(([label, a, b]) => <tr key={label}>
            <th scope="row">{label}</th><td>{a ?? '取得不能'}</td><td>{b ?? '取得不能'}</td>
            <td><StatusLabel status={a == null || b == null ? '取得不能' : a === b ? '一致' : '変更'} /></td>
          </tr>)}
        </tbody>
      </table>
    </section>
    <section className="panel" aria-label="画像の差分">
      <div className="panel-title"><h2>画像の差分</h2></div>
      <div className="view-switch" role="group" aria-label="比較対象">
        <button aria-pressed={view === 'metadata'} onClick={() => setView('metadata')}>メタデータ</button>
        <button aria-pressed={view === 'structure'} onClick={() => setView('structure')}>構造</button>
      </div>
      <Rows key={view} view={view} left={left} right={right} />
    </section>
  </>
}

function dimensions({ report: { header } }: DocumentInfo) {
  if (header) return `${header.width} × ${header.height}`
}

function ComparisonHead() {
  return <thead><tr><th scope="col">項目</th><th scope="col">左</th><th scope="col">右</th><th scope="col">判定</th></tr></thead>
}

function Rows({ left, right, view }: { left: DocumentInfo; right: DocumentInfo; view: View }) {
  const rows = useMemo(() => compareRows(left, right, view), [left, right, view])
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<Row>()
  const [checked, setChecked] = useState<Record<string, Status>>({})
  const reportStatus = useCallback((key: string, status: Status) => {
    setChecked((previous) => previous[key] === status ? previous : { ...previous, [key]: status })
  }, [])
  const kind = view === 'structure' ? '構造' : 'メタデータ'
  return <>
    <div className="panel-body muted">
      {left.report.format !== right.report.format && <p>形式が異なるため、形式固有の項目は左右別々に表示します。</p>}
      <p>{view === 'structure'
        ? '判定は順序・サイズ・オフセット・CRC の比較です。反復項目は型内のファイル順で対応し、PNG テキストは型と Keyword で分けます。'
        : '本文と既知の項目は行を選ぶと読み込みます。同じ型・同じ Keyword が複数ある場合は、比較する項目を左右で選んでください。'}</p>
    </div>
    {rows.length ? <div className="table-scroll">
      <table className="comparison-table" aria-label={`${kind}の比較`}>
        <ComparisonHead />
        <tbody>{rows.slice(page * pageSize, (page + 1) * pageSize).map((row) =>
          <tr key={row.key} className={selected?.key === row.key ? 'selected' : ''}>
            <td><button className="chunk-button" aria-pressed={selected?.key === row.key} onClick={() => setSelected(row)}>{row.label}</button></td>
            <td><EntrySummary entries={row.left} /></td>
            <td><EntrySummary entries={row.right} /></td>
            <td><StatusLabel status={checked[row.key] ?? row.status} /></td>
          </tr>)}</tbody>
      </table>
    </div> : <p className="panel-body muted">{left.report.complete && right.report.complete
      ? `${kind}の項目はありません` : `読み取れた${kind}の項目はありません`}</p>}
    <Pagination count={rows.length} page={page} onPage={(next) => { setPage(next); setSelected(undefined) }} label={`${kind}一覧のページ`} />
    {selected && <ComparisonDetail key={selected.key} row={selected} left={left} right={right}
      reportStatus={view === 'metadata' && selected.status === '未比較' ? reportStatus : undefined} />}
  </>
}

function EntrySummary({ entries }: { entries: Row['left'] }) {
  if (!entries.length) return '—'
  if (entries.length > 1) return `${entries.length} 件`
  const [{ chunk, index }] = entries
  return <>#{index + 1} · {offsetHex(chunk.offset)}<small>{byteCount(chunk.length)}</small></>
}
