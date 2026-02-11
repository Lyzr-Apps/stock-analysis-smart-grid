'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { callAIAgent } from '@/lib/aiAgent'
import {
  getSchedule,
  getScheduleLogs,
  pauseSchedule,
  resumeSchedule,
  triggerScheduleNow,
  cronToHuman,
  type Schedule,
  type ExecutionLog,
} from '@/lib/scheduler'
import {
  RiStockLine,
  RiAddLine,
  RiDeleteBinLine,
  RiSettings3Line,
  RiMailLine,
  RiTimeLine,
  RiCalendarLine,
  RiPlayLine,
  RiPauseLine,
  RiRefreshLine,
  RiCheckLine,
  RiCloseLine,
  RiArrowRightLine,
  RiLoader4Line,
  RiSendPlaneLine,
  RiFileTextLine,
  RiAlertLine,
  RiBarChartBoxLine,
  RiGlobalLine,
  RiHistoryLine,
  RiEyeLine,
} from 'react-icons/ri'

// ─── Constants ───────────────────────────────────────────────────────────────
const AGENT_ID = '698bc4d643f032105a61b3f8'
const SCHEDULE_ID = '698bc4ebebe6fd87d1dcc0e7'

// ─── Types ───────────────────────────────────────────────────────────────────
interface PortfolioConfig {
  stocks: string[]
  email: string
  deliveryTime: string
  timezone: string
}

interface AnalysisReport {
  id: string
  date: string
  status: 'success' | 'error' | 'pending'
  content: string
  stocks: string[]
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Anchorage',
  'Pacific/Honolulu',
  'Europe/London',
  'Europe/Paris',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Asia/Shanghai',
  'Australia/Sydney',
]

const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2)
  const m = i % 2 === 0 ? '00' : '30'
  const label = `${h.toString().padStart(2, '0')}:${m}`
  return label
})

function formatDate(dateStr: string | null): string {
  if (!dateStr) return 'N/A'
  try {
    const d = new Date(dateStr)
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
  } catch {
    return dateStr
  }
}

function formatRelativeTime(dateStr: string | null): string {
  if (!dateStr) return ''
  try {
    const d = new Date(dateStr)
    const now = new Date()
    const diffMs = d.getTime() - now.getTime()
    const absDiff = Math.abs(diffMs)
    const hours = Math.floor(absDiff / (1000 * 60 * 60))
    const minutes = Math.floor((absDiff % (1000 * 60 * 60)) / (1000 * 60))
    if (diffMs > 0) {
      if (hours > 24) return `in ${Math.floor(hours / 24)}d ${hours % 24}h`
      if (hours > 0) return `in ${hours}h ${minutes}m`
      return `in ${minutes}m`
    } else {
      if (hours > 24) return `${Math.floor(hours / 24)}d ago`
      if (hours > 0) return `${hours}h ago`
      return `${minutes}m ago`
    }
  } catch {
    return ''
  }
}

// Simple markdown-to-HTML converter (no external dep needed)
function renderMarkdown(md: string): string {
  let html = md
  // Headers
  html = html.replace(/^### (.+)$/gm, '<h3 class="text-sm font-semibold mt-4 mb-1 text-foreground">$1</h3>')
  html = html.replace(/^## (.+)$/gm, '<h2 class="text-base font-semibold mt-5 mb-2 text-foreground">$1</h2>')
  html = html.replace(/^# (.+)$/gm, '<h1 class="text-lg font-bold mt-6 mb-2 text-foreground">$1</h1>')
  // Bold
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold">$1</strong>')
  // Italic
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>')
  // Horizontal rule
  html = html.replace(/^---$/gm, '<hr class="my-4 border-border" />')
  // List items
  html = html.replace(/^- (.+)$/gm, '<li class="ml-4 list-disc text-sm leading-relaxed">$1</li>')
  // Citation references
  html = html.replace(/\[(\d+)\]/g, '<sup class="text-primary text-xs">[$1]</sup>')
  // Paragraphs (consecutive non-tag lines)
  html = html.replace(/^(?!<[hlu]|<li|<hr|<sup)(.+)$/gm, '<p class="text-sm leading-relaxed mb-2">$1</p>')
  // Wrap li groups in ul
  html = html.replace(/((?:<li[^>]*>.*?<\/li>\s*)+)/g, '<ul class="my-2 space-y-1">$1</ul>')
  return html
}

// ─── Main Component ──────────────────────────────────────────────────────────
export default function StockPortfolioAnalyzer() {
  // Portfolio state
  const [config, setConfig] = useState<PortfolioConfig>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('portfolio_config')
      if (saved) {
        try { return JSON.parse(saved) } catch { /* use defaults */ }
      }
    }
    return {
      stocks: ['AAPL', 'GOOGL', 'MSFT', 'AMZN', 'TSLA'],
      email: '',
      deliveryTime: '06:30',
      timezone: 'America/New_York',
    }
  })
  const [newStock, setNewStock] = useState('')
  const [stockError, setStockError] = useState('')

  // Settings modal
  const [showSettings, setShowSettings] = useState(false)
  const [settingsEmail, setSettingsEmail] = useState(config.email)
  const [settingsTime, setSettingsTime] = useState(config.deliveryTime)
  const [settingsTimezone, setSettingsTimezone] = useState(config.timezone)

  // Schedule state
  const [schedule, setSchedule] = useState<Schedule | null>(null)
  const [execLogs, setExecLogs] = useState<ExecutionLog[]>([])
  const [scheduleLoading, setScheduleLoading] = useState(true)
  const [togglingSchedule, setTogglingSchedule] = useState(false)
  const [triggeringNow, setTriggeringNow] = useState(false)

  // Test report
  const [testLoading, setTestLoading] = useState(false)
  const [testReport, setTestReport] = useState<AnalysisReport | null>(null)
  const [showReport, setShowReport] = useState(false)

  // Analysis history
  const [reports, setReports] = useState<AnalysisReport[]>([])
  const [viewingReport, setViewingReport] = useState<AnalysisReport | null>(null)

  // Persist config
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('portfolio_config', JSON.stringify(config))
    }
  }, [config])

  // Fetch schedule info
  const fetchScheduleData = useCallback(async () => {
    setScheduleLoading(true)
    try {
      const [schedRes, logsRes] = await Promise.all([
        getSchedule(SCHEDULE_ID),
        getScheduleLogs(SCHEDULE_ID, { limit: 7 }),
      ])
      if (schedRes.success && schedRes.schedule) {
        setSchedule(schedRes.schedule)
      }
      if (logsRes.success && Array.isArray(logsRes.executions)) {
        setExecLogs(logsRes.executions)
        // Convert logs to report history
        const newReports: AnalysisReport[] = logsRes.executions.map((log) => ({
          id: log.id,
          date: log.executed_at,
          status: log.success ? 'success' : 'error',
          content: log.response_output || log.error_message || 'No output available',
          stocks: config.stocks,
        }))
        setReports(newReports)
      }
    } catch (err) {
      console.error('Failed to fetch schedule data:', err)
    } finally {
      setScheduleLoading(false)
    }
  }, [config.stocks])

  useEffect(() => {
    fetchScheduleData()
  }, [fetchScheduleData])

  // Add stock
  const handleAddStock = () => {
    const symbol = newStock.trim().toUpperCase()
    if (!symbol) return
    if (!/^[A-Z]{1,5}$/.test(symbol)) {
      setStockError('Enter a valid stock symbol (1-5 letters)')
      return
    }
    if (config.stocks.includes(symbol)) {
      setStockError('Stock already in your watchlist')
      return
    }
    setConfig((prev) => ({ ...prev, stocks: [...prev.stocks, symbol] }))
    setNewStock('')
    setStockError('')
  }

  // Remove stock
  const handleRemoveStock = (symbol: string) => {
    setConfig((prev) => ({ ...prev, stocks: prev.stocks.filter((s) => s !== symbol) }))
  }

  // Save settings
  const handleSaveSettings = () => {
    setConfig((prev) => ({
      ...prev,
      email: settingsEmail,
      deliveryTime: settingsTime,
      timezone: settingsTimezone,
    }))
    setShowSettings(false)
  }

  // Toggle schedule active/pause
  const handleToggleSchedule = async () => {
    if (!schedule) return
    setTogglingSchedule(true)
    try {
      if (schedule.is_active) {
        await pauseSchedule(SCHEDULE_ID)
      } else {
        await resumeSchedule(SCHEDULE_ID)
      }
      await fetchScheduleData()
    } catch (err) {
      console.error('Failed to toggle schedule:', err)
    } finally {
      setTogglingSchedule(false)
    }
  }

  // Trigger now
  const handleTriggerNow = async () => {
    setTriggeringNow(true)
    try {
      await triggerScheduleNow(SCHEDULE_ID)
      // Wait a moment then refresh logs
      setTimeout(() => fetchScheduleData(), 3000)
    } catch (err) {
      console.error('Failed to trigger:', err)
    } finally {
      setTriggeringNow(false)
    }
  }

  // Send test report
  const handleTestReport = async () => {
    if (config.stocks.length === 0) return
    setTestLoading(true)
    setTestReport(null)
    try {
      const stockList = config.stocks.join(', ')
      const message = `Analyze the following stocks and provide a brief market summary for each: ${stockList}. Provide price data, key news, and a brief outlook for each stock. Do NOT send any email - just provide the analysis as text.`
      const result = await callAIAgent(message, AGENT_ID)

      let content = ''
      if (result.success && result.response) {
        // The API route normalizes Perplexity raw text to { result: { text: "..." }, message: "..." }
        if (result.response.message && typeof result.response.message === 'string') {
          content = result.response.message
        } else if (result.response.result?.text && typeof result.response.result.text === 'string') {
          content = result.response.result.text
        } else if (typeof result.response.result === 'string') {
          content = result.response.result
        } else if (result.raw_response && typeof result.raw_response === 'string') {
          content = result.raw_response
        } else {
          content = JSON.stringify(result.response.result || result.response, null, 2)
        }
      } else {
        content = result.error || 'Failed to get analysis from agent'
      }

      const report: AnalysisReport = {
        id: `test-${Date.now()}`,
        date: new Date().toISOString(),
        status: result.success ? 'success' : 'error',
        content,
        stocks: [...config.stocks],
      }
      setTestReport(report)
      setShowReport(true)
    } catch (err) {
      console.error('Test report error:', err)
      setTestReport({
        id: `test-${Date.now()}`,
        date: new Date().toISOString(),
        status: 'error',
        content: 'Network error — could not reach the analysis agent.',
        stocks: [...config.stocks],
      })
      setShowReport(true)
    } finally {
      setTestLoading(false)
    }
  }

  // Key press handler for stock input
  const handleStockKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleAddStock()
    }
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b border-border bg-card">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <RiStockLine className="text-primary text-xl" />
            <h1 className="text-lg font-semibold text-foreground tracking-tight">
              Stock Portfolio Analyzer
            </h1>
          </div>
          <button
            onClick={() => {
              setSettingsEmail(config.email)
              setSettingsTime(config.deliveryTime)
              setSettingsTimezone(config.timezone)
              setShowSettings(true)
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground border border-border rounded bg-card hover:bg-secondary transition-colors"
          >
            <RiSettings3Line className="text-base" />
            Settings
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-5 space-y-5">
        {/* Top Row: Summary + Schedule */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Portfolio Summary Card */}
          <div className="lg:col-span-1 bg-card border border-border rounded p-4">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
              Portfolio Summary
            </h2>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Tracked Stocks</span>
                <span className="text-xl font-bold text-foreground">{config.stocks.length}</span>
              </div>
              <div className="border-t border-border" />
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Delivery Email</span>
                <span className="text-sm text-foreground truncate max-w-[160px]">
                  {config.email || 'Not set'}
                </span>
              </div>
              <div className="border-t border-border" />
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Schedule</span>
                <span className="text-sm text-foreground">
                  {config.deliveryTime} {config.timezone.split('/')[1] || config.timezone}
                </span>
              </div>
              <div className="border-t border-border" />
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Status</span>
                {scheduleLoading ? (
                  <RiLoader4Line className="animate-spin text-muted-foreground" />
                ) : schedule ? (
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded ${
                      schedule.is_active
                        ? 'bg-accent/10 text-accent'
                        : 'bg-destructive/10 text-destructive'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        schedule.is_active ? 'bg-accent' : 'bg-destructive'
                      }`}
                    />
                    {schedule.is_active ? 'Active' : 'Paused'}
                  </span>
                ) : (
                  <span className="text-sm text-muted-foreground">Unknown</span>
                )}
              </div>
            </div>
          </div>

          {/* Schedule Management Card */}
          <div className="lg:col-span-2 bg-card border border-border rounded p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                Schedule Management
              </h2>
              <button
                onClick={() => fetchScheduleData()}
                className="text-muted-foreground hover:text-foreground transition-colors"
                title="Refresh"
              >
                <RiRefreshLine className="text-base" />
              </button>
            </div>

            {scheduleLoading ? (
              <div className="flex items-center justify-center py-8">
                <RiLoader4Line className="animate-spin text-2xl text-muted-foreground" />
              </div>
            ) : schedule ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Frequency</span>
                    <p className="text-sm font-medium text-foreground">
                      {cronToHuman(schedule.cron_expression)}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Timezone</span>
                    <p className="text-sm font-medium text-foreground">{schedule.timezone}</p>
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Next Run</span>
                    <p className="text-sm font-medium text-foreground">
                      {formatDate(schedule.next_run_time)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatRelativeTime(schedule.next_run_time)}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Last Run</span>
                    <p className="text-sm font-medium text-foreground">
                      {formatDate(schedule.last_run_at)}
                    </p>
                    {schedule.last_run_success !== null && (
                      <p className="text-xs">
                        {schedule.last_run_success ? (
                          <span className="text-accent flex items-center gap-0.5">
                            <RiCheckLine /> Success
                          </span>
                        ) : (
                          <span className="text-destructive flex items-center gap-0.5">
                            <RiCloseLine /> Failed
                          </span>
                        )}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-border">
                  <button
                    onClick={handleToggleSchedule}
                    disabled={togglingSchedule}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded transition-colors ${
                      schedule.is_active
                        ? 'bg-destructive/10 text-destructive hover:bg-destructive/20'
                        : 'bg-accent/10 text-accent hover:bg-accent/20'
                    } disabled:opacity-50`}
                  >
                    {togglingSchedule ? (
                      <RiLoader4Line className="animate-spin" />
                    ) : schedule.is_active ? (
                      <RiPauseLine />
                    ) : (
                      <RiPlayLine />
                    )}
                    {schedule.is_active ? 'Pause Schedule' : 'Resume Schedule'}
                  </button>
                  <button
                    onClick={handleTriggerNow}
                    disabled={triggeringNow}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded bg-primary/10 text-primary hover:bg-primary/20 transition-colors disabled:opacity-50"
                  >
                    {triggeringNow ? (
                      <RiLoader4Line className="animate-spin" />
                    ) : (
                      <RiPlayLine />
                    )}
                    Run Now
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground py-4">
                Could not load schedule information. Check your API configuration.
              </p>
            )}
          </div>
        </div>

        {/* Stock Watchlist + Add */}
        <div className="bg-card border border-border rounded p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
              Stock Watchlist
            </h2>
            <span className="text-xs text-muted-foreground">{config.stocks.length} symbols</span>
          </div>

          {/* Stock Badges */}
          <div className="flex flex-wrap gap-2 mb-4">
            {config.stocks.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">
                No stocks added. Add symbols below to start tracking.
              </p>
            ) : (
              config.stocks.map((symbol) => (
                <div
                  key={symbol}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-secondary rounded text-sm font-medium text-secondary-foreground group"
                >
                  <RiBarChartBoxLine className="text-primary text-xs" />
                  {symbol}
                  <button
                    onClick={() => handleRemoveStock(symbol)}
                    className="ml-0.5 text-muted-foreground hover:text-destructive transition-colors opacity-60 group-hover:opacity-100"
                    title={`Remove ${symbol}`}
                  >
                    <RiCloseLine className="text-sm" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Add Stock Input */}
          <div className="flex items-center gap-2">
            <div className="flex-1 max-w-xs">
              <input
                type="text"
                value={newStock}
                onChange={(e) => {
                  setNewStock(e.target.value.toUpperCase())
                  setStockError('')
                }}
                onKeyDown={handleStockKeyDown}
                placeholder="Enter stock symbol (e.g. NVDA)"
                className="w-full px-3 py-1.5 text-sm bg-background border border-input rounded focus:outline-none focus:ring-1 focus:ring-ring placeholder:text-muted-foreground"
                maxLength={5}
              />
            </div>
            <button
              onClick={handleAddStock}
              className="flex items-center gap-1 px-3 py-1.5 text-sm font-medium bg-primary text-primary-foreground rounded hover:bg-primary/90 transition-colors"
            >
              <RiAddLine />
              Add Stock
            </button>
          </div>
          {stockError && (
            <p className="text-xs text-destructive mt-1.5 flex items-center gap-1">
              <RiAlertLine /> {stockError}
            </p>
          )}
        </div>

        {/* Test Report + History Row */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Send Test Report */}
          <div className="lg:col-span-1 bg-card border border-border rounded p-4">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
              Test Report
            </h2>
            <p className="text-sm text-muted-foreground mb-4">
              Generate a test analysis for your current watchlist to verify the agent is working correctly.
            </p>
            <button
              onClick={handleTestReport}
              disabled={testLoading || config.stocks.length === 0}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium bg-primary text-primary-foreground rounded hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {testLoading ? (
                <>
                  <RiLoader4Line className="animate-spin" />
                  Analyzing...
                </>
              ) : (
                <>
                  <RiSendPlaneLine />
                  Send Test Report
                </>
              )}
            </button>
            {config.stocks.length === 0 && (
              <p className="text-xs text-muted-foreground mt-2">
                Add at least one stock to run a test.
              </p>
            )}
          </div>

          {/* Analysis History */}
          <div className="lg:col-span-2 bg-card border border-border rounded p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                Analysis History
              </h2>
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <RiHistoryLine />
                Last 7 runs
              </div>
            </div>

            {scheduleLoading ? (
              <div className="flex items-center justify-center py-6">
                <RiLoader4Line className="animate-spin text-xl text-muted-foreground" />
              </div>
            ) : reports.length === 0 && !testReport ? (
              <div className="text-center py-6 text-muted-foreground">
                <RiCalendarLine className="text-3xl mx-auto mb-2 opacity-40" />
                <p className="text-sm">No analysis reports yet.</p>
                <p className="text-xs mt-1">
                  Reports will appear here after the schedule runs or you send a test report.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[280px] overflow-y-auto">
                {/* Show test report at top if exists */}
                {testReport && (
                  <div
                    className="flex items-center justify-between px-3 py-2 rounded bg-primary/5 border border-primary/20 cursor-pointer hover:bg-primary/10 transition-colors"
                    onClick={() => {
                      setViewingReport(testReport)
                      setShowReport(true)
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          testReport.status === 'success' ? 'bg-accent' : 'bg-destructive'
                        }`}
                      />
                      <span className="text-sm font-medium text-foreground">Test Report</span>
                      <span className="text-xs text-muted-foreground">
                        {formatDate(testReport.date)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-primary font-medium">TEST</span>
                      <RiEyeLine className="text-muted-foreground text-sm" />
                    </div>
                  </div>
                )}
                {/* Scheduled runs */}
                {reports.map((report) => (
                  <div
                    key={report.id}
                    className="flex items-center justify-between px-3 py-2 rounded hover:bg-secondary/50 cursor-pointer transition-colors"
                    onClick={() => {
                      setViewingReport(report)
                      setShowReport(true)
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          report.status === 'success' ? 'bg-accent' : 'bg-destructive'
                        }`}
                      />
                      <span className="text-sm text-foreground">{formatDate(report.date)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs font-medium ${
                          report.status === 'success' ? 'text-accent' : 'text-destructive'
                        }`}
                      >
                        {report.status === 'success' ? 'Delivered' : 'Failed'}
                      </span>
                      <RiEyeLine className="text-muted-foreground text-sm" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Execution Logs */}
        {execLogs.length > 0 && (
          <div className="bg-card border border-border rounded p-4">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
              Execution Logs
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left py-2 px-2 text-xs font-medium text-muted-foreground">
                      Date
                    </th>
                    <th className="text-left py-2 px-2 text-xs font-medium text-muted-foreground">
                      Status
                    </th>
                    <th className="text-left py-2 px-2 text-xs font-medium text-muted-foreground">
                      Attempt
                    </th>
                    <th className="text-left py-2 px-2 text-xs font-medium text-muted-foreground">
                      Response
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {execLogs.map((log) => (
                    <tr key={log.id} className="border-b border-border/50 last:border-0">
                      <td className="py-2 px-2 text-foreground whitespace-nowrap">
                        {formatDate(log.executed_at)}
                      </td>
                      <td className="py-2 px-2">
                        {log.success ? (
                          <span className="inline-flex items-center gap-1 text-accent text-xs">
                            <RiCheckLine /> OK
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-destructive text-xs">
                            <RiCloseLine /> Fail
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-muted-foreground">
                        {log.attempt}/{log.max_attempts}
                      </td>
                      <td className="py-2 px-2 text-muted-foreground truncate max-w-[300px]">
                        {log.error_message || (log.response_status === 200 ? 'Sent' : `HTTP ${log.response_status}`)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="absolute inset-0 bg-foreground/20 backdrop-blur-sm"
            onClick={() => setShowSettings(false)}
          />
          <div className="relative bg-card border border-border rounded shadow-lg w-full max-w-md mx-4 p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-foreground">Delivery Settings</h2>
              <button
                onClick={() => setShowSettings(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <RiCloseLine className="text-lg" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  <span className="flex items-center gap-1.5">
                    <RiMailLine className="text-muted-foreground" />
                    Recipient Email
                  </span>
                </label>
                <input
                  type="email"
                  value={settingsEmail}
                  onChange={(e) => setSettingsEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded focus:outline-none focus:ring-1 focus:ring-ring placeholder:text-muted-foreground"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  <span className="flex items-center gap-1.5">
                    <RiTimeLine className="text-muted-foreground" />
                    Delivery Time
                  </span>
                </label>
                <select
                  value={settingsTime}
                  onChange={(e) => setSettingsTime(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  {TIME_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  <span className="flex items-center gap-1.5">
                    <RiGlobalLine className="text-muted-foreground" />
                    Timezone
                  </span>
                </label>
                <select
                  value={settingsTimezone}
                  onChange={(e) => setSettingsTimezone(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 mt-5 pt-4 border-t border-border">
              <button
                onClick={() => setShowSettings(false)}
                className="px-4 py-1.5 text-sm text-muted-foreground hover:text-foreground border border-border rounded hover:bg-secondary transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveSettings}
                className="px-4 py-1.5 text-sm font-medium bg-primary text-primary-foreground rounded hover:bg-primary/90 transition-colors"
              >
                Save Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Viewer Modal */}
      {showReport && viewingReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="absolute inset-0 bg-foreground/20 backdrop-blur-sm"
            onClick={() => setShowReport(false)}
          />
          <div className="relative bg-card border border-border rounded shadow-lg w-full max-w-3xl mx-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-border shrink-0">
              <div className="flex items-center gap-2">
                <RiFileTextLine className="text-primary" />
                <h2 className="text-base font-semibold text-foreground">Analysis Report</h2>
                <span className="text-xs text-muted-foreground">
                  {formatDate(viewingReport.date)}
                </span>
              </div>
              <button
                onClick={() => setShowReport(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <RiCloseLine className="text-lg" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1">
              {viewingReport.stocks.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-4">
                  {viewingReport.stocks.map((s) => (
                    <span
                      key={s}
                      className="text-xs px-2 py-0.5 bg-secondary rounded text-secondary-foreground font-medium"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              )}
              <div
                className="prose prose-sm max-w-none text-foreground"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(viewingReport.content) }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
