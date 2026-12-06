import { useEffect, useRef, useState } from 'react'
import type { LocalQueryResult } from '@deepseek-ai/dsh-experimental-site-crawler-contract'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { ArticleText, copyArticleField } from '../ArticleText.tsx'
import { QueryActions } from '../QueryActions.tsx'
import { useStore } from '../store.tsx'

const descriptions: Record<string, string> = {
  sites: '站点配置', rules: '采集规则', rule_revisions: '规则版本', tasks: '采集任务',
  task_runs: '采集批次', crawl_requests: '采集请求', resources: '下载资源', articles: '采集文章与仿写结果',
  sync_targets: '目标数据库配置', field_mappings: '字段映射', sync_runs: '同步历史',
  sync_tasks: '同步任务', sync_logs: '同步日志', rewrite_prompts: '仿写提示词',
}

const defaultSql = "SELECT id, apptitle, apkname, apkpgname, title, collectionStatus, createdAt FROM crawler_articles ORDER BY createdAt DESC LIMIT 100"

export default function DataQuery({ t }: PropsLocale<'siteCrawler'>) {
  const { queryLocalData } = useStore()
  const [tables, setTables] = useState<string[]>([])
  const [selected, setSelected] = useState('')
  const [schema, setSchema] = useState('')
  const [sql, setSql] = useState(defaultSql)
  const [result, setResult] = useState<LocalQueryResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const execution = useRef(0)
  const tableLookup = useRef(0)
  useEffect(() => {
    let cancelled = false
    void queryLocalData("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").then((response) => {
      if (cancelled) return
      if (response.ok) setTables(response.value.rows.map(row => String(row[0])))
      else setError(response.error.message)
    })
    return () => { cancelled = true }
  }, [])
  const selectTable = async (table: string) => {
    const request = ++tableLookup.current
    setSelected(table)
    setSchema('')
    setSql('SELECT * FROM "' + table.replaceAll('"', '""') + '" LIMIT 100')
    const response = await queryLocalData("SELECT sql FROM sqlite_schema WHERE name = '" + table.replaceAll("'", "''") + "'")
    if (request !== tableLookup.current) return
    if (response.ok) setSchema(String(response.value.rows[0]?.[0] ?? ''))
    else setError(response.error.message)
  }
  const execute = async (statement: string) => {
    const request = ++execution.current
    setBusy(true)
    setError('')
    try {
      const response = await queryLocalData(statement)
      if (request !== execution.current) return
      if (response.ok) setResult(response.value)
      else setError(response.error.message)
    } catch (failure) {
      if (request === execution.current) setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      if (request === execution.current) setBusy(false)
    }
  }
  const reset = () => {
    tableLookup.current += 1
    setSelected('')
    setSchema('')
    setSql(defaultSql)
    void execute(defaultSql)
  }
  return <div className="crawler-query">
    <aside>
      <h3>本地表</h3>
      <div className="crawler-query-tables">{tables.map(table => <button key={table} type="button" aria-pressed={selected === table} onClick={() => void selectTable(table)}>
        <span>{table}</span><small>{descriptions[table.replace('u_site_crawler_', '')] ?? '系统表'}</small>
      </button>)}</div>
    </aside>
    <section>
      <form className="crawler-query-editor" onSubmit={event => { event.preventDefault(); if (!busy && sql.trim()) void execute(sql) }}>
        <div className="crawler-query-toolbar">
          <strong>SQL 查询</strong>
          <QueryActions t={t} queryDisabled={busy || !sql.trim()} queryLabel={t(busy ? 'queryRunning' : 'runQuery')} onReset={reset} />
        </div>
        <textarea aria-label="SQL 查询" spellCheck={false} value={sql} onChange={event => setSql(event.target.value)} />
        {selected && <details><summary>表结构 · {selected}</summary><pre>{schema}</pre><p>SQLite 表没有原生注释。左侧显示业务说明；采集表使用 key 主键和 value JSON 存储字段，可用 json_extract 查询。</p></details>}
      </form>
      <div className="crawler-query-results">
        <div className="crawler-query-toolbar"><strong>查询结果</strong><span>{result ? result.rows.length + ' 行' + (result.truncated ? ' · 已截取前 500 行' : '') : ''}</span></div>
        {error && <p role="alert">{error}</p>}
        <div className="crawler-query-grid">{result ? <table><thead><tr>{result.columns.map((column, i) => <th key={i}>{column}</th>)}</tr></thead><tbody>{result.rows.map((row, i) => <tr key={i}>{row.map((value, j) => {
          const field = copyArticleField(result.columns[j] ?? '')
          return <td key={j}><ArticleText value={String(value ?? 'NULL')} copyField={value === null ? undefined : field} t={t} /></td>
        })}</tr>)}</tbody></table> : <p>输入 SELECT 查询或选择左侧表，然后运行查询。</p>}</div>
      </div>
    </section>
  </div>
}
