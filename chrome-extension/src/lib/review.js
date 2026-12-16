// Bound the dynamic programming table to keep long drafts responsive.
function tokens(text) {
  return text.match(/[\p{L}\p{M}\p{N}]+|\s+|[^\p{L}\p{M}\p{N}\s]/gu) || []
}

export function draftDiff(before, after) {
  const left = tokens(before), right = tokens(after), parts = []
  function add(tag, value) {
    if (!value) return
    if (parts.at(-1)?.tag === tag) parts.at(-1).text += value
    else parts.push({ tag, text: value })
  }
  let first = 0, endLeft = left.length, endRight = right.length
  while (first < endLeft && left[first] === right[first]) first++
  while (endLeft > first && endRight > first && left[endLeft - 1] === right[endRight - 1]) { endLeft--; endRight-- }
  add('span', left.slice(0, first).join(''))
  const width = endRight - first + 1, height = endLeft - first + 1
  if (height * width > 500000) {
    add('del', left.slice(first, endLeft).join(''))
    add('ins', right.slice(first, endRight).join(''))
  } else {
    const table = new Uint16Array(width * height)
    for (let i = height - 2; i >= 0; i--) {
      for (let j = width - 2; j >= 0; j--) {
        const p = i * width + j
        table[p] = left[first + i] === right[first + j]
          ? 1 + table[p + width + 1] : Math.max(table[p + width], table[p + 1])
      }
    }
    let i = 0, j = 0
    while (i < height - 1 || j < width - 1) {
      const p = i * width + j
      if (i < height - 1 && j < width - 1 && left[first + i] === right[first + j]) {
        add('span', left[first + i++]); j++
      } else if (j === width - 1 || i < height - 1 && table[p + width] >= table[p + 1]) {
        add('del', left[first + i++])
      } else add('ins', right[first + j++])
    }
  }
  add('span', left.slice(endLeft).join(''))
  return parts
}

export function buildRevision(original, start, end, result) {
  const selected = original.slice(start, end)
  if (result?.original !== selected || typeof result.rewritten !== 'string' || !result.rewritten.trim()) {
    throw new Error('The editor returned an invalid rewrite. Your draft has been kept.')
  }
  const replacement = result.rewritten.replace(/\r\n?/g, '\n')
  const rewritten = original.slice(0, start) + replacement + original.slice(end)
  return { original, selected, replacement, rewritten }
}

export function visibleIssues(issues, filter) {
  return issues.filter(issue => filter === 'all' || (filter === 'clarity') === (issue.type === 'clarity'))
}
