import { useMemo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'

interface MarkdownViewProps {
  children: string
  repo?: { owner: string; name: string; branch?: string | null }
  compact?: boolean
}

// `style` is deliberately omitted: READMEs and release notes are untrusted upstream HTML.
const SANITIZE_SCHEMA = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames || []),
    'img',
    'a',
    'hr',
    'div',
    'span',
    'center',
    'br',
    'sup',
    'sub',
    'details',
    'summary',
    'picture',
    'source',
  ],
  attributes: {
    ...defaultSchema.attributes,
    img: ['src', 'srcSet', 'alt', 'title', 'width', 'height', 'align', 'loading'],
    source: ['srcSet', 'media', 'type'],
    a: ['href', 'title'],
    div: ['align'],
    span: [],
    details: ['open'],
    '*': ['className'],
  },
}

function absoluteAssetUrl(src: string, repo?: MarkdownViewProps['repo']): string {
  if (!repo) return src
  if (/^(https?:)?\/\//i.test(src) || src.startsWith('data:') || src.startsWith('#')) return src
  const branch = repo.branch || 'HEAD'
  const clean = src.replace(/^\.\//, '').replace(/^\//, '')
  return `https://raw.githubusercontent.com/${repo.owner}/${repo.name}/${branch}/${clean}`
}

function absoluteLinkUrl(href: string, repo?: MarkdownViewProps['repo']): string {
  if (!repo) return href
  if (/^(https?:)?\/\//i.test(href) || href.startsWith('mailto:') || href.startsWith('#')) return href
  const branch = repo.branch || 'HEAD'
  const clean = href.replace(/^\.\//, '').replace(/^\//, '')
  return `https://github.com/${repo.owner}/${repo.name}/blob/${branch}/${clean}`
}

export function MarkdownView({ children, repo, compact }: MarkdownViewProps) {
  const components = useMemo(
    () => ({
      a({ href, children: linkChildren, ...props }: any) {
        const target = absoluteLinkUrl(String(href ?? ''), repo)
        return (
          <a {...props} href={target} target="_blank" rel="noopener noreferrer nofollow">
            {linkChildren}
          </a>
        )
      },
      img({ src, alt, ...props }: any) {
        return (
          <img
            {...props}
            src={absoluteAssetUrl(String(src ?? ''), repo)}
            alt={alt || ''}
            loading="lazy"
            onError={(event) => {
              ;(event.currentTarget as HTMLImageElement).style.display = 'none'
            }}
          />
        )
      },
      table({ children: tableChildren, ...props }: any) {
        return (
          <div style={{ overflowX: 'auto', margin: '10px 0' }}>
            <table {...props}>{tableChildren}</table>
          </div>
        )
      },
      code({ inline, className, children: codeChildren, ...props }: any) {
        if (inline) {
          return (
            <code {...props} className="inline-code">
              {codeChildren}
            </code>
          )
        }
        return (
          <code {...props} className={className}>
            {codeChildren}
          </code>
        )
      },
    }),
    [repo],
  )

  return (
    <div className={`md-prose ${compact ? 'compact' : ''}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, SANITIZE_SCHEMA]]}
        components={components}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}
