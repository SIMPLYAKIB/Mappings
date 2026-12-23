import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

interface JsonViewerProps {
  data: unknown
  maxHeight?: string
  title?: string
}

export function JsonViewer({ data, maxHeight = 'max-h-[560px]', title = 'JSON Response' }: JsonViewerProps) {
  const [copied, setCopied] = useState(false)
  const text = JSON.stringify(data, null, 2)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  }

  return (
    <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-slate-50 dark:bg-slate-900/70">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{title}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Copy JSON'}
        </button>
      </div>
      <pre className={`p-4 text-xs leading-relaxed font-mono overflow-auto text-slate-800 dark:text-slate-200 ${maxHeight}`}>
        {text}
      </pre>
    </div>
  )
}
