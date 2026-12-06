/** Apply the saved detail selectors to a fetched page. */
import type { AiExtraction, AiRuleSample, CrawlRule } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import { extractAiDetail } from './ai-extraction.ts'
import { extractDetailHtml } from './rule-runner.ts'

/** @param rule - Declarative field configuration.
 * @param sample - Page HTML and its final address.
 * @param extraction - Optional generated detail field selectors.
 * @returns Fields extracted by the configured rule.
 */
export function extractConfiguredDetail(rule: CrawlRule, sample: AiRuleSample, extraction?: AiExtraction) {
  return extraction?.kind === 'detail' ? extractAiDetail(extraction, sample) : extractDetailHtml(sample.body, rule)
}
