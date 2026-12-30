const maxFormattedLength = 8 * 1024 * 1024
const maxDepth = 120

function whitespace(char: string | undefined) {
  return char === ' ' || char === '\n' || char === '\r' || char === '\t'
}

function tokenEnd(source: string, start: number) {
  let index = start + 1
  if (source[start] === '"') {
    while (index < source.length) {
      const char = source[index++]
      if (char === '"') break
      if (char === '\\') index++
    }
  } else {
    while (index < source.length && !whitespace(source[index]) && !',]}'.includes(source[index])) index++
  }
  return index
}

export function formatJson(source: string): string | null {
  try {
    JSON.parse(source)
  } catch {
    return null
  }

  // Keep the original tokens, including number spellings and repeated object keys.
  let output = ''
  let depth = 0
  let index = 0
  const newline = () => '\n' + '  '.repeat(depth)

  while (index < source.length) {
    const char = source[index++]
    if (whitespace(char)) continue
    if (char === '{' || char === '[') {
      while (whitespace(source[index])) index++
      if (source[index] === (char === '{' ? '}' : ']')) {
        output += char + source[index++]
      } else {
        if (++depth > maxDepth) return null
        output += char + newline()
      }
    } else if (char === '}' || char === ']') {
      depth--
      output += newline() + char
    } else if (char === ',') {
      output += char + newline()
    } else if (char === ':') {
      output += ': '
    } else {
      const start = index - 1
      index = tokenEnd(source, start)
      output += source.slice(start, index)
    }
    if (output.length > maxFormattedLength) return null
  }
  return output
}

type Value = { source: string; start: number; end: number }
type JsonValues = { left?: string; right?: string }
type JsonChange = JsonValues & { path: string; fullValues?: JsonValues }

function nextToken(source: string, index: number) {
  while (whitespace(source[index])) index++
  return index
}

function valueAt(source: string, start: number): Value {
  if (source[start] !== '{' && source[start] !== '[') return { source, start, end: tokenEnd(source, start) }
  let depth = 1
  let end = start + 1
  while (depth) {
    const char = source[end]
    if (char === '"') {
      end = tokenEnd(source, end)
      continue
    }
    if (char === '{' || char === '[') depth++
    if (char === '}' || char === ']') depth--
    end++
  }
  return { source, start, end }
}

function* members({ source, start, end }: Value) {
  let index = nextToken(source, start + 1)
  while (index < end - 1) {
    let key = ''
    if (source[start] === '{') {
      const keyEnd = tokenEnd(source, index)
      key = JSON.parse(source.slice(index, keyEnd)) as string
      index = nextToken(source, nextToken(source, keyEnd) + 1)
    }
    const value = valueAt(source, index)
    yield { key, value }
    index = nextToken(source, nextToken(source, value.end) + 1)
  }
}

function byKey(value: Value) {
  const groups = new Map<string, Value[]>()
  for (const { key, value: child } of members(value)) {
    const group = groups.get(key)
    if (group) group.push(child)
    else groups.set(key, [child])
  }
  return groups
}

function slice(value: Value, from = value.start, to = value.end) {
  return value.source.slice(from, to)
}

function shorten(text: string, length: number) {
  return text.length > length ? text.slice(0, length) + '…' : text
}

// Inputs come from formatJson. Keep duplicate occurrences and compare number tokens verbatim.
export function compareJson(left: string, right: string, page: number, pageSize: number) {
  const changes: JsonChange[] = []
  const first = page * pageSize
  const end = first + pageSize
  let found = 0
  function walk(a: Value | undefined, b: Value | undefined, path: string): void {
    if (found > end) return
    if (a && b) {
      if (slice(a) === slice(b)) return
      const kind = a.source[a.start]
      if (kind === b.source[b.start]) {
        if (kind === '"') {
          if (JSON.parse(slice(a)) === JSON.parse(slice(b))) return
        } else if (kind === '[') {
          const l = members(a)
          const r = members(b)
          for (let index = 0; found <= end; index++) {
            const av = l.next().value
            const bv = r.next().value
            if (!av && !bv) break
            walk(av?.value, bv?.value, `${path}[${index}]`)
          }
          return
        } else if (kind === '{') {
          const l = byKey(a)
          const r = byKey(b)
          for (const key of new Set([...l.keys(), ...r.keys()])) {
            const av = l.get(key) ?? []
            const bv = r.get(key) ?? []
            const count = Math.max(av.length, bv.length)
            for (let index = 0; index < count && found <= end; index++) {
              const occurrence = count > 1 ? `#${index + 1}` : ''
              walk(av[index], bv[index], `${path}[${shorten(JSON.stringify(key), 240)}]${occurrence}`)
            }
            if (found > end) break
          }
          return
        }
      }
    }
    if (found >= first && found < end) {
      const left = a && slice(a)
      const right = b && slice(b)
      const previewLength = 240
      const change: JsonChange = {
        path,
        left: left === undefined ? undefined : shorten(left, previewLength),
        right: right === undefined ? undefined : shorten(right, previewLength),
      }
      if (change.left !== left || change.right !== right) change.fullValues = { left, right }
      changes.push(change)
    }
    found++
  }

  if (left !== right) walk(valueAt(left, 0), valueAt(right, 0), '$')
  return { changes, hasNext: found > end }
}
