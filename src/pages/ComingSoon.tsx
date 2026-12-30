import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/primitives'

interface Props {
  title: string
  phase: string
  summary: string
  requirements: string[]
}

export default function ComingSoon({ title, phase, summary, requirements }: Props) {
  return (
    <div className="mx-auto max-w-xl pt-8 sm:pt-14">
      <Badge tone="neutral">{phase}</Badge>
      <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-mist-100 sm:text-4xl">{title}</h1>
      <p className="mt-3 text-mist-300 text-pretty">{summary}</p>
      <div className="surface mt-6 p-5">
        <p className="label mb-2">Before this can be built honestly</p>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-mist-300 marker:text-mist-700">
          {requirements.map((r) => (
            <li key={r} className="text-pretty">
              {r}
            </li>
          ))}
        </ul>
      </div>
      <Link to="/explorer" className="btn-ghost mt-6">
        Search a wallet instead
      </Link>
    </div>
  )
}
