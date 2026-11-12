export const zh = {
  panel: '站点采集', title: '多站点采集', intro: '配置站点和声明式规则，运行采集任务并管理下载资源。',
  refresh: '刷新', refreshing: '刷新中…', addSite: '添加站点', name: '名称', baseUrl: '站点地址', notes: '备注',
  allowedHosts: '允许访问的附加域名', allowedHostsHint: '例如 cdn.example.com，用逗号分隔', invalidHosts: '附加域名格式不正确，请只填写域名。',
  save: '保存', cancel: '取消', overview: '概览', sites: '站点', rules: '规则', tasks: '任务', articles: '文章', resources: '资源',
  addRule: '添加规则', addTask: '添加任务', ruleJson: '规则 JSON', site: '所属站点', rule: '采集规则', startPage: '起始页', endPage: '结束页',
  configuredSites: '已配置站点', activeTasks: '活动任务', collectedArticles: '采集文章', downloadedResources: '下载资源',
  emptySites: '还没有站点。先添加一个站点，再配置采集规则。', emptyRules: '还没有采集规则。', emptyTasks: '还没有采集任务。', emptyArticles: '采集结果会显示在这里。',
  emptyResources: '下载完成的资源会显示在这里。', enabled: '已启用', disabled: '已停用', start: '启动', pause: '暂停', stop: '取消',
  loadFailed: '加载失败', saveFailed: '保存失败', invalidUrl: '请输入有效的 HTTP 或 HTTPS 地址。', status: '状态', pages: '页码',
} as const

export const en: Record<keyof typeof zh, string> = {
  panel: 'Site crawler', title: 'Multi-site crawler', intro: 'Configure sites and declarative rules, run collection tasks, and manage downloads.',
  refresh: 'Refresh', refreshing: 'Refreshing…', addSite: 'Add site', name: 'Name', baseUrl: 'Site URL', notes: 'Notes',
  allowedHosts: 'Additional allowed hosts', allowedHostsHint: 'For example cdn.example.com, comma-separated', invalidHosts: 'Enter hostnames only for additional hosts.',
  save: 'Save', cancel: 'Cancel', overview: 'Overview', sites: 'Sites', rules: 'Rules', tasks: 'Tasks', articles: 'Articles', resources: 'Resources',
  addRule: 'Add rule', addTask: 'Add task', ruleJson: 'Rule JSON', site: 'Site', rule: 'Collection rule', startPage: 'Start page', endPage: 'End page',
  configuredSites: 'Configured sites', activeTasks: 'Active tasks', collectedArticles: 'Collected articles', downloadedResources: 'Downloaded resources',
  emptySites: 'No sites yet. Add a site, then configure its collection rule.', emptyRules: 'No collection rules yet.', emptyTasks: 'No collection tasks yet.', emptyArticles: 'Collected results will appear here.',
  emptyResources: 'Downloaded resources will appear here.', enabled: 'Enabled', disabled: 'Disabled', start: 'Start', pause: 'Pause', stop: 'Cancel',
  loadFailed: 'Load failed', saveFailed: 'Save failed', invalidUrl: 'Enter a valid HTTP or HTTPS URL.', status: 'Status', pages: 'Pages',
}

export type SiteCrawlerLocaleKey = keyof typeof zh
