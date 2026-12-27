import matter from 'gray-matter'
import { htmlToMarkdown } from './markdown'

// Backslashes first, or a trailing one would swallow the closing quote.
const escapeYaml = (value: string) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

export const generateMarkdownWithFrontmatter = async (
  content: string,
  frontmatter: Record<string, any>
) => {
  const frontmatterString = Object.entries(frontmatter)
    .map(([key, value]) => {
      if (typeof value === 'string') {
        return `${key}: "${escapeYaml(value)}"`
      } else if (typeof value === 'number' || typeof value === 'boolean') {
        return `${key}: ${value}`
      } else if (Array.isArray(value)) {
        return `${key}:\n${value.map((item) => `  - "${escapeYaml(item)}"`).join('\n')}`
      } else if (typeof value === 'object' && value !== null) {
        return `${key}:\n${Object.entries(value)
          .map(([subKey, subValue]) => `  ${subKey}: "${escapeYaml(String(subValue))}"`)
          .join('\n')}`
      } else {
        return `${key}: "${escapeYaml(String(value))}"`
      }
    })
    .join('\n')

  const markdown = await htmlToMarkdown(content)
  return `---\n${frontmatterString}\n---\n\n${markdown}`
}

export const parseMarkdownWithFrontmatter = async <T = any>(rawContent: string) => {
  const parsed = matter(rawContent)

  return { content: parsed.content, matter: parsed.data as T }
}
