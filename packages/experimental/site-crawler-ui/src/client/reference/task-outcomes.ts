/** Derive the task panel's recorded article and image outcomes. */
import type { Article, Resource } from './store.tsx'

/** Outcomes recorded after collection and image processing. */
export interface TaskOutcomes {
  contentDone: number
  contentFailed: number
  imagesDone: number
  imagesFailed: number
  imagesPending: number
  imageError?: string
}

/**
 * @param articles - articles in the current crawler snapshot.
 * @param resources - resources that can associate older articles with a task run.
 * @param runs - task runs in the current crawler snapshot.
 * @returns recorded outcomes indexed by task ID.
 */
export function outcomesByTask(
  articles: readonly Pick<Article, 'taskId' | 'sourceUrl' | 'collectionStatus' | 'images'>[],
  resources: readonly Pick<Resource, 'runId' | 'detailUrl'>[],
  runs: readonly { readonly id: string; readonly taskId: string }[],
): ReadonlyMap<string, TaskOutcomes> {
  const taskByRun = new Map(runs.map(run => [run.id, run.taskId]))
  const legacyTasks = new Map<string, Set<string>>()
  for (const { runId, detailUrl } of resources) {
    const taskId = runId && taskByRun.get(runId)
    if (!taskId || !detailUrl) continue
    const tasks = legacyTasks.get(detailUrl) ?? new Set<string>()
    tasks.add(taskId)
    legacyTasks.set(detailUrl, tasks)
  }

  const outcomes = new Map<string, TaskOutcomes>()
  for (const article of articles) {
    const tasks = article.taskId ? [article.taskId] : legacyTasks.get(article.sourceUrl)
    if (!tasks) continue
    for (const taskId of tasks) {
      const counts: TaskOutcomes = outcomes.get(taskId) ?? { contentDone: 0, contentFailed: 0, imagesDone: 0, imagesFailed: 0, imagesPending: 0 }
      if (article.collectionStatus === 'failed') counts.contentFailed += 1
      else if (article.collectionStatus !== 'filtered') counts.contentDone += 1
      for (const image of article.images ?? []) {
        if (image.status === 'done') counts.imagesDone += 1
        else if (image.status === 'pending') counts.imagesPending += 1
        else {
          counts.imagesFailed += 1
          if (counts.imageError === undefined && image.error !== undefined) counts.imageError = image.error
        }
      }
      outcomes.set(taskId, counts)
    }
  }
  return outcomes
}
