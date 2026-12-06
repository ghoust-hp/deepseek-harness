/** Format Python stdout for display while preserving the original JSON values. */
export type PythonOutputBlock = string | { readonly parts: readonly (string | { readonly html: string })[] }

function formatJson(text: string, previewDetail: boolean): PythonOutputBlock {
  try {
    JSON.parse(text)
  } catch (error) {
    if (error instanceof SyntaxError) return text
    throw error
  }

  // Keep string escapes and numeric literals exactly as emitted by Python.
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[^\s{}\[\],:"]+|[{}\[\],:]/g) ?? []
  const parts: string[] = []
  const preview: (string | { html: string })[] = []
  let depth = 0
  const newline = () => '\n' + '  '.repeat(depth)
  for (const [index, token] of tokens.entries()) {
    const previous = tokens[index - 1]
    const next = tokens[index + 1]
    if (token === '[' || token === '{') {
      depth += 1
      parts.push(token)
      if (next !== ']' && next !== '}') parts.push(newline())
    } else if (token === ']' || token === '}') {
      depth -= 1
      if (previous !== '[' && previous !== '{') parts.push(newline())
      parts.push(token)
    } else if (token === ',') {
      parts.push(token, newline())
    } else {
      const key = tokens[index - 2]
      if (previewDetail && tokens[0] === '{' && depth === 1 && previous === ':' && token.startsWith('"') && key && JSON.parse(key) === 'content') {
        const html: string = JSON.parse(token)
        if (html.trim()) {
          preview.push(parts.join(''), { html })
          parts.length = 0
          continue
        }
      }
      parts.push(token === ':' ? ': ' : token)
    }
  }
  const tail = parts.join('')
  return preview.length ? { parts: [...preview, tail] } : tail
}

/**
 * @param stdout - the script's captured output.
 * @param paginated - whether the host inserted page headers.
 * @param previewDetail - whether to expose top-level detail content as a preview.
 * @returns separate display blocks for page headings and their formatted output.
 */
export function formatPythonOutput(stdout: string, paginated: boolean, previewDetail = false): PythonOutputBlock[] {
  const text = stdout.replace(/\n$/, '')
  if (!text) return []
  const blocks = paginated ? text.split(/^(\[第 \d+ 页\])\r?\n/gm) : [text]
  return blocks.flatMap((block, index) => {
    if (!block) return []
    if (paginated && index % 2 === 1) return [block]
    return [formatJson(block, previewDetail)]
  })
}
