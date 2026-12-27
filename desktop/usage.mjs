// Standard text rates in USD per million tokens [input, cached input, output].
// https://developers.openai.com/api/docs/pricing
// https://ai.google.dev/gemini-api/docs/pricing
// Snapshot 2026-12-24. Unknown models and nonstandard tiers are never silently priced as zero.
const openai = {
  'gpt-6.3-astra': [8, 0.4, 40],
  'gpt-6.2-astra': [8, 0.4, 40],
  'gpt-6.2-sol': [2, 0.1, 10],
  'gpt-6.1-terra': [1, 0.05, 5],
  'gpt-6.1-sol': [2, 0.1, 10],
  'gpt-6-luna': [0.1, 0.01, 0.5],
  'gpt-6-astra': [10, 1, 50],
  'gpt-6-sol': [2, 0.2, 10],
  'gpt-5.6-sol': [5, 0.5, 30],
  'gpt-5.6-terra': [2, 0.2, 12],
  'gpt-5.6-luna': [0.2, 0.02, 1.2],
  'gpt-5.5': [5, 0.5, 30],
  'gpt-5.5-pro': [30, 30, 180],
  'gpt-5.4': [2.5, 0.25, 15],
  'gpt-5.4-pro': [30, 30, 180],
  'gpt-5.4-mini': [0.75, 0.075, 4.5],
  'gpt-5.4-nano': [0.2, 0.02, 1.25],
  'gpt-5.2': [1.75, 0.175, 14],
  'gpt-5.2-pro': [21, 21, 168],
  'gpt-5.1': [1.25, 0.125, 10],
  'gpt-5': [1.25, 0.125, 10],
  'gpt-5-mini': [0.25, 0.025, 2],
  'gpt-5-nano': [0.05, 0.005, 0.4],
  'gpt-4.1': [2, 0.5, 8],
  'gpt-4.1-mini': [0.4, 0.1, 1.6],
  'gpt-4.1-nano': [0.1, 0.025, 0.4],
  'gpt-4o': [2.5, 1.25, 10],
  'gpt-4o-mini': [0.15, 0.075, 0.6],
  o3: [2, 0.5, 8],
  'o4-mini': [1.1, 0.275, 4.4],
}
const gemini = {
  'gemini-4-carbon': [4, 0.2, 20],
  'gemini-4-neon': [3, 0.15, 15],
  'gemini-helium': [1.5, 0.075, 7.5],
  'gemini-4-hydrogen': [1.5, 0.075, 7.5],
  'gemini-3.5-flash-lite': [0.3, 0.03, 2.5],
  'gemini-3.1-flash-lite': [0.25, 0.025, 1.5],
  'gemini-3.1-flash-lite-preview': [0.25, 0.025, 1.5],
  'gemini-3.1-pro-preview': [2, 0.2, 12],
  'gemini-3-flash-preview': [0.5, 0.05, 3],
  'gemini-2.5-flash-lite': [0.1, 0.01, 0.4],
  'gemini-2.5-flash': [0.3, 0.03, 2.5],
  'gemini-2.5-pro': [1.25, 0.125, 10],
}
function prices(provider, model, input) {
  const id = model.replace(/^models\//, '').replace(/-\d{4}-\d{2}-\d{2}$/, '')
  if (provider === 'gemini') {
    if (/^gemini-3\.[68]-flash$/.test(id))
      return Date.now() < Date.UTC(2027, 0, 1) ? [0.75, 0.075, 3.75] : [1.5, 0.15, 7.5]
    if (input > 200000) {
      if (id === 'gemini-3.1-pro-preview') return [4, 0.4, 18]
      if (id === 'gemini-2.5-pro') return [2.5, 0.25, 15]
    }
    if (Object.hasOwn(gemini, id)) return gemini[id]
  }
  if (provider !== 'openai' || !Object.hasOwn(openai, id)) return
  const rates = openai[id]
  if (input > 272000 && /^(gpt-6|gpt-5\.[45](?:-pro)?$|gpt-5\.6-)/.test(id))
    return [rates[0] * 2, rates[1] * 2, rates[2] * 1.5]
  return rates
}
const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : undefined)
const money = (n) => (Number.isFinite(n) && n >= 0 ? n : undefined)

// Usage frames are cumulative snapshots. Never sum successive frames from one generation.
export function readUsage(config, data, last) {
  const r = data.response ?? data
  const u = r.usageMetadata ?? r.usage ?? (money(r.cost_usd) !== undefined ? {} : undefined)
  if (!u) return last
  const { provider } = config
  const model = String(r.modelVersion || r.model || last?.model || config.model).slice(0, 200)
  const details = u.input_tokens_details ?? u.prompt_tokens_details
  const cached = count(u.cachedContentTokenCount ?? details?.cached_tokens) ?? last?.cached ?? 0
  const writes = details?.cache_write_tokens_details
  const longWrites = count(writes?.ttl_12h_tokens) ?? last?.longWrites ?? 0
  const written =
    count(details?.cache_write_tokens ?? u.cacheWriteTokenCount) ??
    (writes ? longWrites + (count(writes.ttl_30m_tokens) ?? 0) : (last?.written ?? 0))
  const thinking =
    count(
      u.thoughtsTokenCount ??
        u.output_tokens_details?.reasoning_tokens ??
        u.completion_tokens_details?.reasoning_tokens,
    ) ??
    last?.thinking ??
    0
  const input = count(u.promptTokenCount ?? u.input_tokens ?? u.prompt_tokens) ?? last?.input
  const candidates = count(u.candidatesTokenCount)
  const total = count(u.totalTokenCount ?? u.total_tokens)
  const output =
    count(u.output_tokens ?? u.completion_tokens) ??
    (candidates !== undefined
      ? candidates + thinking
      : count(total - input - (count(u.toolUsePromptTokenCount) ?? 0))) ??
    last?.output
  const usage = {
    provider,
    model,
    input,
    output,
    cached,
    written,
    thinking,
    ...(longWrites ? { longWrites } : {}),
  }
  const reported =
    money(u.cost_usd) ??
    money(r.cost_usd) ??
    (u.currency === 'USD' || /^https:\/\/openrouter\.ai\//.test(config.base) ? money(u.cost) : undefined) ??
    (last?.reported ? last.usd : undefined)
  if (reported !== undefined) return { ...usage, usd: reported, reported: true }
  if (
    input === undefined ||
    output === undefined ||
    input < cached + written ||
    longWrites > written ||
    u.toolUsePromptTokenCount
  )
    return usage
  const tier = String(r.service_tier ?? u.serviceTier ?? r.serviceTier ?? 'default')
    .toLowerCase()
    .replace(/^service_tier_/, '')
  if (!['auto', 'default', 'standard', 'unspecified'].includes(tier)) return usage
  const rates = prices(provider, model, input)
  if (!rates) return usage
  const [ordinary, read, out] = rates
  // OpenAI 12h writes cost twice the 30m write price. The subtotals are already part of input.
  const writeCost = ((written - longWrites) * 1.25 + longWrites * 2.5) * ordinary
  const usd = ((input - cached - written) * ordinary + cached * read + writeCost + output * out) / 1e6
  return { ...usage, usd }
}
