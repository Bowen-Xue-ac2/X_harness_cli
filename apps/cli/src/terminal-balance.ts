/** Read the official DeepSeek account balance inside the credential-owning Host. @module @deepseek-ai/dsh/terminal-balance */
interface BalanceContext {
  readonly settings: { describe(): readonly { ns: string; value?: unknown }[] }
  readonly credentials: { resolve(ref: string): Promise<{ value: string } | undefined> }
  readonly launchEnvironment?: { get(name: string): { value: string } | undefined }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function amount(value: unknown): value is string {
  return typeof value === 'string' && /^-?\d{1,18}(?:\.\d{1,12})?$/u.test(value)
}

/** Fetch the configured official provider account on explicit request.
 * @param ctx - Host services used by the DeepSeek provider.
 * @param signal - request lifetime.
 * @param request - HTTP transport.
 * @returns currency-denominated totals or a safe availability message.
 */
export async function terminalBalance(ctx: BalanceContext, signal: AbortSignal, request: typeof fetch = fetch): Promise<string> {
  const unavailable = 'DeepSeek balance unavailable'
  try {
    const config = ctx.settings.describe().find(row => row.ns === 'llm-deepseek')?.value
    if (!record(config)) return unavailable + ' · official provider is disabled'
    const base = config.baseURL ?? ctx.launchEnvironment?.get('DEEPSEEK_BASE_URL')?.value ?? 'https://api.deepseek.com'
    if (typeof base !== 'string' || !/^https:\/\/api\.deepseek\.com(?:\/v1)?\/?$/iu.test(base)) {
      return unavailable + ' · custom provider endpoint'
    }
    const ref = config.apiKeyEnv ?? 'DEEPSEEK_API_KEY'
    if (typeof ref !== 'string' || !/^[A-Za-z_]\w*$/u.test(ref)) return unavailable + ' · invalid credential reference'
    const credential = await ctx.credentials.resolve(ref)
    if (!credential?.value) return unavailable + ' · no DeepSeek API key configured'
    const response = await request('https://api.deepseek.com/user/balance', {
      headers: { Authorization: 'Bearer ' + credential.value }, redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
    })
    if (!response.ok) return unavailable + ' · HTTP ' + response.status
    const data: unknown = await response.json()
    if (!record(data) || typeof data.is_available !== 'boolean' || !Array.isArray(data.balance_infos)
      || data.balance_infos.length === 0) return unavailable + ' · no balance data'
    const balances: string[] = []
    for (const row of data.balance_infos as unknown[]) {
      if (!record(row) || (row.currency !== 'CNY' && row.currency !== 'USD') || !amount(row.total_balance)) {
        return unavailable + ' · invalid balance data'
      }
      balances.push(row.currency + ' ' + row.total_balance)
    }
    return 'DeepSeek balance · ' + balances.join(' / ') + (data.is_available ? '' : ' · insufficient for API calls')
  } catch {
    signal.throwIfAborted()
    return unavailable + ' · account service could not be reached'
  }
}
