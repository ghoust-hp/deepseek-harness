/** Database page selection for rule and task management. */
import { useEffect, useState } from 'react'
import { useStore } from './store.tsx'

export function useManagementPage<T extends { id: string }>(kind: 'rules' | 'tasks', records: readonly T[], site: string, status = 'all') {
  const { crawler, managementVersion, applyManagement } = useStore()
  const [draft, setDraft] = useState('')
  const [request, setRequest] = useState({ page: 1, pageSize: 10, keyword: '' })
  const [result, setResult] = useState({ counts: {} as Record<string, number>, total: 0, error: '' })
  useEffect(() => {
    let active = true
    void crawler.listManagementPage(kind, request.page, request.pageSize, site, request.keyword, status).then(response => {
      if (!active) return
      if (!response.ok) { setResult({ counts: {}, total: 0, error: response.error.message }); return }
      const last = Math.max(1, Math.ceil(response.value.total / request.pageSize))
      if (request.page > last) { setRequest({ ...request, page: last }); return }
      applyManagement(response.value)
      setResult({ counts: response.value.statusCounts, total: response.value.total, error: '' })
    })
    return () => { active = false }
  }, [crawler, kind, managementVersion, applyManagement, request, site, status])

  return {
    draft, setDraft, counts: result.counts, error: result.error, list: result.error ? [] : records,
    query: (keyword = draft) => setRequest({ ...request, page: 1, keyword: keyword.trim() }),
    pagination: { ...request, total: result.total, onPageChange: (page: number) => setRequest({ ...request, page }),
      onPageSizeChange: (pageSize: number) => setRequest({ ...request, page: 1, pageSize }) },
  }
}
