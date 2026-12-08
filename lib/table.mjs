/**
 * 表格单元格切分：Markdown 表格里有两类「不是分隔符」的竖线——
 * 反斜杠转义（`\|`）与行内代码（`a|b` 那种用反引号包起来的写法）。两者的字符都还在，
 * 用 `line.split('|')` 会多切一格，表现为「表头 4 列，本行 5 列」这类看不懂的告警，
 * 或者更糟：静默错列、下游取错单元格。
 *
 * 这里统一按字符扫：转义竖线与成对反引号内的竖线都当字面字符，其余才切。
 * 另外行首与行尾的竖线都可能缺省（GFM 允许不写收尾竖线），
 * 因此头尾的空段只在真的存在时才去掉——无条件丢掉最后一格会吃掉内容。
 */

/** 按竖线切成原文片段，行首行尾的空段照样保留。 */
export function splitCellsRaw(line) {
  const out = []
  let buf = ''
  let inCode = false
  const s = String(line || '')
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]
    if (ch === '\\' && s[i + 1] === '|') {
      buf += '\\|'
      i += 1
      continue
    }
    if (ch === '`') {
      inCode = !inCode
      buf += ch
      continue
    }
    if (ch === '|' && !inCode) {
      out.push(buf)
      buf = ''
      continue
    }
    buf += ch
  }
  out.push(buf)
  return out
}

/** 去掉头尾空段并 trim，得到单元格文本数组。 */
export function splitCells(line) {
  const parts = splitCellsRaw(line)
  if (parts.length > 0 && parts[0].trim() === '') parts.shift()
  if (parts.length > 0 && parts[parts.length - 1].trim() === '') parts.pop()
  return parts.map((c) => c.trim())
}

/** 单元格个数：表头与数据行的列数对齐检查用。 */
export function cellCount(line) {
  return splitCells(line).length
}

/** 字面竖线还原：把单元格里的转义竖线还原成竖线，用于取回正则原文。 */
export function unescapeCells(s) {
  return String(s || '').replace(/\\\|/g, '|')
}
