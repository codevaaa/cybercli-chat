import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { AutomaticNotice } from './ProviderModels'

function markup(selected: string, automatic?: string[]) {
  const client = new QueryClient()
  client.setQueryData(['chat-provider-catalog'], { models: [], routing: { automatic } })
  return renderToStaticMarkup(<QueryClientProvider client={client}>
    <AutomaticNotice selected={selected} plan="free" />
  </QueryClientProvider>)
}

it('flags a missing automatic route before the first message', () => {
  expect(markup('auto', [])).toContain('Check routing')
  expect(markup('codeva/abhimanyu', [])).toContain('href="/status"')
})

it('avoids false warnings on direct, configured or unknown routes', () => {
  expect(markup('freemodel/default', [])).toBe('')
  expect(markup('auto', ['seek100/default'])).toBe('')
  expect(markup('auto')).toBe('')
})
