import { readFile } from 'node:fs/promises'

export interface ContentFile {
  body: string
  metadata: Record<string, string>
  path: string
}

export async function readJsonFile<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T
}

export function parseMarkdownFile(path: string, source: string): ContentFile {
  if (!source.startsWith('---\n')) {
    return { body: source.trim(), metadata: {}, path }
  }

  const end = source.indexOf('\n---\n', 4)
  if (end === -1) {
    throw new Error(`Missing closing frontmatter in ${path}`)
  }

  const metadata: Record<string, string> = {}
  for (const line of source.slice(4, end).split('\n')) {
    const separator = line.indexOf(':')
    if (separator === -1) continue
    metadata[line.slice(0, separator).trim()] = line
      .slice(separator + 1)
      .trim()
  }

  return {
    body: source.slice(end + 5).trim(),
    metadata,
    path,
  }
}
