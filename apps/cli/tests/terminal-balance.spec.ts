import { expect, it, vi } from 'vitest'
import { terminalBalance } from '../src/terminal-balance.ts'

const credentials = { resolve: vi.fn(async () => ({ value: 'synthetic-status-key' })) }
const context = { credentials, settings: { describe: () => [{ ns: 'llm-deepseek', value: { apiKeyEnv: 'FIXTURE_REF' } }] } }
const signal = new AbortController().signal

it('displays independent currency totals including zero without making a model request', async () => {
  const request = vi.fn(async () => Response.json({ is_available: false, balance_infos: [
    { currency: 'CNY', total_balance: '0.00' }, { currency: 'USD', total_balance: '0.0000' },
  ] }))
  expect(await terminalBalance(context, signal, request)).toBe('DeepSeek balance · CNY 0.00 / USD 0.0000 · insufficient for API calls')
  expect(credentials.resolve).toHaveBeenCalledWith('FIXTURE_REF')
  expect(request).toHaveBeenCalledWith('https://api.deepseek.com/user/balance',
    expect.objectContaining({ redirect: 'error', headers: { Authorization: 'Bearer synthetic-status-key' } }))
})

it('shows a reason without transferring a custom-endpoint key or exposing response text', async () => {
  const request = vi.fn(async () => new Response('sensitive body', { status: 401 }))
  const custom = { ...context, settings: { describe: () => [{ ns: 'llm-deepseek', value: { baseURL: 'https://example.test' } }] } }
  expect(await terminalBalance(custom, signal, request)).toContain('custom provider endpoint')
  expect(request).not.toHaveBeenCalled()
  expect(await terminalBalance(context, signal, request)).toBe('DeepSeek balance unavailable · HTTP 401')
  expect(await terminalBalance({ ...context, credentials: { resolve: async () => undefined } }, signal, request)).toContain('no DeepSeek API key')
  expect(await terminalBalance(context, signal, async () => Response.json({ is_available: true, balance_infos: [
    { currency: 'USD', total_balance: 'invalid' },
  ] }))).toBe('DeepSeek balance unavailable · invalid balance data')
})
