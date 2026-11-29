import type { ToolSchema } from '@deepseek-ai/dsh-llm'

const segments = new Intl.Segmenter('zh', { granularity: 'word' })
const aliases = [
  ['ticket', 'issue', '工单', '事项'], ['status', 'state', '状态', '进度'],
  ['search', 'find', '搜索', '查找'], ['read', 'get', '读取', '查看'],
  ['owner', 'assignee', '负责人'], ['file', '文件'], ['document', '文档'],
] as const
function words(text: string): Set<string> {
  const normalized = text.normalize('NFKC').toLowerCase().replaceAll('_', ' ')
  const parts = new Set([...segments.segment(normalized)].filter(x => x.isWordLike).map(x => x.segment))
  for (const group of aliases) {
    if (group.some(word => parts.has(word) || (/\p{Script=Han}/u.test(word) && normalized.includes(word)))) parts.add(group[0])
  }
  return parts
}
/** Rank permitted connector tools by exact name, name tokens, description, then parameter metadata.
 * @param query - User search text.
 * @param tools - Tool schemas visible to this agent.
 * @returns Matching tools in relevance order.
 */
export function matchToolSchemas(query: string, tools: readonly ToolSchema[]): ToolSchema[] {
  const term = query.trim().toLowerCase()
  if (!term) return []
  const tokens = words(term)
  const rank = (text: string) => [...words(text)].filter(word => tokens.has(word)).length
  return tools.map((schema) => {
    const name = schema.name.toLowerCase()
    const score = (name === term || name.split('__').at(-1) === term ? 10000 : 0)
      + 8 * rank(name) + 3 * rank(schema.description) + rank(JSON.stringify(schema.parameters))
    return { schema, score }
  }).filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || a.schema.name.localeCompare(b.schema.name))
    .slice(0, 5).map(item => item.schema)
}
