import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { MODEL_CARDS } from './ModelsPage'

export default function ModelDetailPage() {
  const id = useParams()['*']
  const model = MODEL_CARDS.find(m => m.id === id)
  return (
    <main className="min-h-screen bg-[#161615] pt-32 px-6 pb-20 text-white">
      <div className="mx-auto max-w-3xl">
        <Link className="inline-flex gap-2 text-sm text-gray-400 hover:text-white" to="/models"><ArrowLeft size={16}/>All models</Link>
        {model ? <>
          <p className="mt-12 text-sm font-medium" style={{color:model.themeColor}}>Codeva · {model.tier}</p>
          <h1 className="mt-3 text-5xl font-semibold tracking-tight">{model.name}</h1>
          <p className="mt-4 text-xl text-gray-300">{model.description}</p>
          <div className="my-8 flex flex-wrap gap-2">{model.capabilities.map(cap =>
            <span key={cap} className="rounded-full bg-white/5 px-4 py-2 text-sm capitalize">{cap}</span>)}
          </div>
          <p className="text-gray-400 mb-6">{model.tier === 'Free' ? 'Available on all plans.' : 'Included with Pro, Max and Enterprise.'} Response times depend on the request and current availability.</p>
          <Link className="inline-flex gap-3 rounded-xl bg-[#D97757] text-black px-5 py-3 font-medium" to={'/chat?model='+encodeURIComponent(model.id)}>Open in chat <ArrowRight size={20}/></Link>
          <h2 className="mt-16 mb-3 font-semibold">Other assistants</h2>
          {MODEL_CARDS.filter(m => m.id !== id).map(m =>
            <Link className="grid gap-2 sm:grid-cols-[9rem_1fr_3rem] border-t border-white/10 py-4 hover:text-orange-300" key={m.id} to={'/models/'+m.id}>
              <span>{m.name}</span><span className="text-gray-400">{m.description}</span><small>{m.tier}</small>
            </Link>)}
        </> : <h1 className="mt-12 text-3xl">Model unavailable</h1>}
      </div>
    </main>
  )
}
