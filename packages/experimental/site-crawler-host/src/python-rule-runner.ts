/** Bounded Python execution for generated and user-edited crawler rules. */
import { z } from 'zod'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import type { SandboxProvider } from '@deepseek-ai/dsh-sandbox'
import type { AiRuleSample, PythonRuleRunRequest, PythonRuleRunResult } from '@deepseek-ai/dsh-experimental-site-crawler-contract'

const OUTPUT_LIMIT_BYTES = 1024 * 1024
const TERMINATION_GRACE_MS = 1_000

type PythonSubprocess = Pick<SubprocessRuntime, 'resolveExecutable' | 'spawn'>
type PythonSandbox = Pick<SandboxProvider, 'confine'>

/** Execute Python without a shell and report independent exit, timeout, and output facts. */
export async function runPythonRule(
  subprocess: PythonSubprocess,
  sandbox: PythonSandbox,
  request: PythonRuleRunRequest,
  sample?: AiRuleSample,
  signal?: AbortSignal,
): Promise<PythonRuleRunResult> {
  const executable = await subprocess.resolveExecutable('python3')
  signal?.throwIfAborted()
  const code = sample ? sampleProgram(request.code, sample) : request.code
  const timeout = new AbortController()
  const runSignal = signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal
  const startedAt = performance.now()
  const timer = setTimeout(() => timeout.abort(), request.timeoutMs)

  try {
    const confined = await sandbox.confine(
      [executable, '-', request.argument],
      { mode: 'read-only', workspaceRoot: process.cwd() },
      runSignal,
    )
    if (confined.enforcement !== 'full') {
      throw new Error('当前环境无法完整隔离 Python 规则，已拒绝运行')
    }
    const handle = subprocess.spawn({
      argv: confined.argv,
      cwd: process.cwd(),
      stdio: {
        stdin: { data: code },
        stdout: { maxBytes: OUTPUT_LIMIT_BYTES },
        stderr: { maxBytes: OUTPUT_LIMIT_BYTES },
      },
      graceMs: TERMINATION_GRACE_MS,
      signal: runSignal,
      env: { PYTHONDONTWRITEBYTECODE: '1' },
    })
    const outcome = await handle.done
    await handle.waitForExit()
    signal?.throwIfAborted()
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


function sampleProgram(code: string, sample: AiRuleSample): string {
  const encode = (value: string) => JSON.stringify(Buffer.from(value).toString('base64'))
  return [
    'import base64, io, sys',
    'def decode(s): return base64.b64decode(s).decode("utf-8")',
    `sys.stdin = io.StringIO(decode(${encode(sample.body)}))`,
    `sys.argv = ["-", "--sample", "--url", decode(${encode(sample.url)})${sample.page ? `, "--page", "${sample.page}"` : ''}]`,
    `exec(compile(decode(${encode(code)}), "<rule>", "exec"), {"__name__": "__main__"})`,
  ].join('\n')
}


/** @param stdout - Python output. @returns a nonempty array of titles and detail URLs. */
export function parsePythonList(stdout: string): readonly { readonly title: string; readonly url: string }[] {
  return z.array(z.object({ title: z.string().trim().min(1), url: z.url().regex(/^https?:\/\//i) })).min(1).parse(JSON.parse(stdout))
}

/** @param stdout - Python output. @returns detail fields with a nonempty title and body. */
export function parsePythonDetail(stdout: string): Readonly<Record<string, string | readonly string[]>> {
  const parsed = JSON.parse(stdout)
  z.object({ title: z.string().trim().min(1), content: z.string().trim().min(1) }).parse(parsed)
  return z.record(z.string().regex(/^[a-z][a-zA-Z0-9_]*$/), z.union([z.string(), z.array(z.string())])).parse(parsed)
}
