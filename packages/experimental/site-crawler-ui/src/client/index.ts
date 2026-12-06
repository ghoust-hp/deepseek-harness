/** Registers the site-crawler global panel and its authenticated Remote contribution. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { SiteCrawlerLocaleKey } from './locales.ts'
import { en, zh } from './locales.ts'
import { PanelIcon } from './PanelIcon.tsx'
import { subscribeCrawlerPage } from './navigation.ts'
import { siteCrawlerRemote } from './remote.ts'
import ReferenceApp from './reference/App.tsx'

export { siteCrawlerRemote } from './remote.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap { siteCrawler: SiteCrawlerLocaleKey }
}

const NS = 'siteCrawler'
const PANEL_ID = 'site-crawler' as MainPanelId
export const inject = ['slots', 'locale', 'remote', 'layout', 'uiWorkspace']

/** Mount the Remote namespace, page body, and matching sidebar launcher. */
export async function apply(ctx: ClientContext): Promise<() => Promise<void>> {
  const disposeRemote = await ctx.remote.$mount(siteCrawlerRemote)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'site-crawler-ui: dictionaries')
  const t = ctx.locale.bind(NS)
  ctx.effect(() => subscribeCrawlerPage(() => { ctx.layout.selectPanel(PANEL_ID) }), 'site-crawler-ui: submenu navigation')
  ctx.inject(['remote.siteCrawler'], (scope) => {
    scope.effect(() => scope.slots.inject('main', () => scope.slots.register({
      name: 'main', key: PANEL_ID, locale: NS, inject: () => ({ crawler: scope.remote.siteCrawler, pickDirectory: () => scope.uiWorkspace.pickDirectory() }),
    }, ReferenceApp)), 'site-crawler-ui: main panel')
    scope.effect(() => scope.slots.inject('sidebar.panellist', () => scope.slots.register({
      name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: () => t('panel'), locale: NS,
    }, PanelIcon)), 'site-crawler-ui: sidebar entry')
  })
  return disposeRemote
}
