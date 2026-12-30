import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { isAddress } from 'viem'
import { ArrowRight, Search } from 'lucide-react'
import { clsx } from 'clsx'
import { rememberSearch } from '@/lib/recent'

export function SearchBar({ size = 'lg', autoFocus = false }: { size?: 'lg' | 'md'; autoFocus?: boolean }) {
  const navigate = useNavigate()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const input = value.trim()
    if (!isAddress(input)) {
      setError(
        input.startsWith('0x') && input.length === 66
          ? 'That looks like a transaction hash. Paste a wallet address (42 characters).'
          : 'Enter a valid Arc Testnet wallet address starting with 0x.',
      )
      return
    }
    setError(null)
    rememberSearch(input)
    void navigate(`/wallet/${input}`)
  }

  return (
    <form onSubmit={submit} className="w-full" noValidate>
      <div
        className={clsx(
          'flex items-center gap-2 rounded-2xl border bg-ink-900/80 pl-4 pr-1.5 transition focus-within:border-arc-400/60 focus-within:ring-2 focus-within:ring-arc-400/20',
          error ? 'border-loss/50' : 'border-white/10',
          size === 'lg' ? 'h-14' : 'h-12',
        )}
      >
        <Search className="h-4 w-4 shrink-0 text-mist-500" aria-hidden />
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            if (error) setError(null)
          }}
          autoFocus={autoFocus}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          aria-label="Wallet address"
          aria-invalid={error !== null}
          placeholder="Search an Arc Testnet address (0x…)"
          className="h-full min-w-0 flex-1 bg-transparent font-mono text-sm text-mist-100 outline-none placeholder:font-sans placeholder:text-mist-500"
        />
        <button type="submit" className="btn-primary h-10 shrink-0 px-4" aria-label="Search wallet">
          <span className="hidden sm:inline">Search</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 pl-1 text-sm text-loss">
          {error}
        </p>
      )}
    </form>
  )
}
