import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeHighlight from 'rehype-highlight'
import rehypeKatex from 'rehype-katex'

type MermaidModule = { initialize: (c: object) => void; render: (id: string, code: string) => Promise<{ svg: string }> }

let mermaidPromise: Promise<MermaidModule> | null = null
async function getMermaid(): Promise<MermaidModule> {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((m) => {
      const mermaid = m.default as unknown as MermaidModule
      const dark = document.documentElement.dataset.theme !== 'light'
      mermaid.initialize({ startOnLoad: false, theme: dark ? 'dark' : 'default', securityLevel: 'strict' })
      return mermaid
    })
  }
  return mermaidPromise
}

function Mermaid({ code }: { code: string }): JSX.Element {
  const [svg, setSvg] = useState('')
  const [failed, setFailed] = useState(false)
  const idRef = useRef('mmd-' + Math.random().toString(36).slice(2))

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const mermaid = await getMermaid()
        const out = await mermaid.render(idRef.current, code)
        if (!cancelled) setSvg(out.svg)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [code])

  if (failed) return <pre>{code}</pre>
  if (!svg) return <pre className="mermaid-loading">{code}</pre>
  return <div className="mermaid" dangerouslySetInnerHTML={{ __html: svg }} />
}

export default function Markdown({ content }: { content: string }): JSX.Element {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeKatex, rehypeHighlight]}
      components={{
        pre(props) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const child = (props as any).children
          const codeProps = child?.props
          const cls: string = codeProps?.className || ''
          if (cls.includes('language-mermaid')) {
            const raw = extractText(codeProps.children).replace(/\n$/, '')
            return <Mermaid code={raw} />
          }
          return <pre>{props.children}</pre>
        }
      }}
    >
      {content}
    </ReactMarkdown>
  )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractText(node: any): string {
  if (node == null) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (node.props?.children) return extractText(node.props.children)
  return ''
}
