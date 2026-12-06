/** Query and reset controls shared by crawler lists and the SQL editor. */
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { RotateCcw, Search } from 'lucide-react'
import css from './QueryActions.module.css'

/**
 * @param props.t - query and reset labels.
 * @param props.onReset - restore the form's default query and results.
 * @param props.queryLabel - optional localized label for a specialized query.
 * @param props.queryDisabled - whether the form can submit.
 * @returns query and reset buttons in that order.
 */
export function QueryActions({ t, onReset, queryLabel, queryDisabled = false }: PropsLocale<'siteCrawler'> & {
  onReset: () => void
  queryLabel?: string
  queryDisabled?: boolean
}) {
  return <div className={css.actions}>
    <Button type="submit" variant="primary" disabled={queryDisabled}
      icon={<Search size={15} aria-hidden="true" />}>{queryLabel ?? t('query')}</Button>
    <Button type="button" variant="outline" onClick={onReset}
      icon={<RotateCcw size={15} aria-hidden="true" />}>{t('reset')}</Button>
  </div>
}
