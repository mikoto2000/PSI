import type { Status } from './imageComparison'

export const pageSize = 200

export function StatusLabel({ status }: { status: Status }) {
  const tone = status === '一致' ? 'ok' : status === '未比較' || status === '表示項目一致' ? '' : 'bad'
  return <span className={`pill ${tone}`}>{status}</span>
}

export function Pagination({ count, page, onPage, label }: {
  count: number; page: number; onPage: (page: number) => void; label: string
}) {
  const pages = Math.ceil(count / pageSize)
  if (pages <= 1) return null
  return <nav className="pagination" aria-label={label}>
    <button className="secondary" disabled={page === 0} onClick={() => onPage(page - 1)}>前のページ</button>
    <span aria-live="polite">{page + 1} / {pages}</span>
    <button className="secondary" disabled={page + 1 === pages} onClick={() => onPage(page + 1)}>次のページ</button>
  </nav>
}
