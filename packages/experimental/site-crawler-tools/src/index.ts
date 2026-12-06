/** Agent-facing tools backed by the site-crawler Host service. */
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { TaskId } from '@deepseek-ai/dsh-experimental-site-crawler-contract'

export const name = 'site-crawler-tools'
export const inject = ['tools', 'siteCrawler']

const TEXT_OUTPUT = {
  schema: { type: 'string' as const },
  render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
}

/** Register read and lifecycle operations without exposing arbitrary scraper code. */
export function apply(ctx: Context): void {
  ctx.tools.register(defineTool({
    name: 'site_crawler',
    description: 'Inspect configured collection sites and tasks, or start, pause, and cancel an existing task. Rules remain declarative and are edited in the Site crawler panel.',
    parameters: {
      action: { type: 'string', required: true, enum: ['snapshot', 'start', 'pause', 'cancel'], description: 'Operation to perform.' },
      taskId: { type: 'string', description: 'Required for task lifecycle operations.' },
      revision: { type: 'integer', description: 'Required optimistic task revision for lifecycle operations.' },
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      if (args.action === 'snapshot') {
        return JSON.stringify({
          sites: ctx.siteCrawler.listSites(), tasks: ctx.siteCrawler.listTasks(),
          resources: ctx.siteCrawler.listResources(), articles: ctx.siteCrawler.listArticles(),
        })
      }
      if (args.taskId === undefined || args.revision === undefined) throw new Error('taskId and revision are required')
      const taskId = TaskId(args.taskId)
      const task = args.action === 'start'
        ? await ctx.siteCrawler.startTask(taskId, args.revision)
        : args.action === 'pause'
          ? await ctx.siteCrawler.pauseTask(taskId, args.revision)
          : await ctx.siteCrawler.cancelTask(taskId, args.revision)
      return JSON.stringify(task)
    },
    presentCall: args => ({ card: 'generic', title: 'Site crawler', kind: args.action === 'snapshot' ? 'read' : 'other', rawInput: args }),
  }))
}
