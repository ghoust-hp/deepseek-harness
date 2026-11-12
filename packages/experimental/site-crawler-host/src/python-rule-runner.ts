/** Bounded Python execution for generated and user-edited crawler rules. */
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import type { SandboxProvider } from '@deepseek-ai/dsh-sandbox'
import type { PythonRuleRunRequest, PythonRuleRunResult } from '@deepseek-ai/dsh-experimental-site-crawler-contract'

const OUTPUT_LIMIT_BYTES = 1024 * 1024
const TERMINATION_GRACE_MS = 1_000

type PythonSubprocess = Pick<SubprocessRuntime, 'resolveExecutable' | 'spawn'>
type PythonSandbox = Pick<SandboxProvider, 'confine'>

/** Execute Python without a shell and report independent exit, timeout, and output facts. */
export async function runPythonRule(
  subprocess: PythonSubprocess,
  sandbox: PythonSandbox,
  request: PythonRuleRunRequest,
): Promise<PythonRuleRunResult> {
  const executable = await subprocess.resolveExecutable('python3')
  const timeout = new AbortController()
  const startedAt = performance.now()
  const timer = setTimeout(() => timeout.abort(), request.timeoutMs)

  try {
    const confined = await sandbox.confine(
      [executable, '-', request.argument],
      { mode: 'read-only', workspaceRoot: process.cwd() },
      timeout.signal,
    )
    if (confined.enforcement !== 'full') {
      throw new Error('当前环境无法完整隔离 Python 规则，已拒绝运行')
    }
    const handle = subprocess.spawn({
      argv: confined.argv,
      cwd: process.cwd(),
      stdio: {
        stdin: { data: request.code },
        stdout: { maxBytes: OUTPUT_LIMIT_BYTES },
        stderr: { maxBytes: OUTPUT_LIMIT_BYTES },
      },
      graceMs: TERMINATION_GRACE_MS,
      signal: timeout.signal,
      env: { PYTHONDONTWRITEBYTECODE: '1' },
    })
    const outcome = await handle.done
    await handle.waitForExit()
    const stdout = handle.collected.stdout?.readFrom(0)
    const stderr = handle.collected.stderr?.readFrom(0)
    return {
      stdout: stdout?.text ?? '',
      stderr: stderr?.text ?? '',
      exitCode: outcome.exitCode,
      signal: outcome.signal,
      timedOut: timeout.signal.aborted,
      durationMs: Math.round(performance.now() - startedAt),
      stdoutTruncated: stdout?.lossy ?? false,
      stderrTruncated: stderr?.lossy ?? false,
    }
  } finally {
    clearTimeout(timer)
  }
}
