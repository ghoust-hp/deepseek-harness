import { describe, expect, it, vi } from 'vitest'
import type { SubprocessHandle, SubprocessSpawnSpec } from '@deepseek-ai/dsh-subprocess'
import { runPythonRule } from '../src/python-rule-runner.ts'

function handle(
  outcome: SubprocessHandle['done'],
  stdout = '',
  stderr = '',
): SubprocessHandle {
  const reader = (text: string) => ({
    readFrom: () => ({ text, nextOffset: Buffer.byteLength(text), lossy: false }),
  })
  return {
    stdin: undefined,
    stdout: undefined,
    stderr: undefined,
    control: undefined,
    collected: { stdout: reader(stdout), stderr: reader(stderr) },
    done: outcome,
    terminate: vi.fn(),
    waitForExit: vi.fn(async () => true),
  }
}

const sandbox = {
  confine: vi.fn(async (argv: readonly string[]) => ({
    argv: [...argv], enforcement: 'full' as const, denialSignatures: [], runnerFailureRules: [],
  })),
}

describe('runPythonRule', () => {
  it('returns real output and independent exit facts', async () => {
    const spawn = vi.fn((_spec: SubprocessSpawnSpec) => handle(Promise.resolve({ exitCode: 0, signal: null }), 'real output\n'))
    const result = await runPythonRule(
      { resolveExecutable: vi.fn(async () => '/usr/bin/python3'), spawn },
      sandbox,
      { code: 'print("real output")', ruleType: 'list', argument: '1', timeoutMs: 1_000 },
    )

    expect(result).toMatchObject({ stdout: 'real output\n', stderr: '', exitCode: 0, signal: null, timedOut: false })
    expect(spawn.mock.calls[0]?.[0]).toMatchObject({
      argv: ['/usr/bin/python3', '-', '1'],
      stdio: { stdin: { data: 'print("real output")' } },
      env: { PYTHONDONTWRITEBYTECODE: '1' },
    })
  })

  it('reports a deadline separately from signal and exit code', async () => {
    const spawn = vi.fn((spec: SubprocessSpawnSpec) => handle(new Promise(resolve => {
      spec.signal?.addEventListener('abort', () => resolve({ exitCode: null, signal: 'SIGTERM' }), { once: true })
    })))
    const result = await runPythonRule(
      { resolveExecutable: vi.fn(async () => '/usr/bin/python3'), spawn },
      sandbox,
      { code: 'while True: pass', ruleType: 'detail', argument: 'https://example.com', timeoutMs: 5 },
    )

    expect(result).toMatchObject({ timedOut: true, exitCode: null, signal: 'SIGTERM' })
  })

  it('refuses partial sandbox enforcement', async () => {
    const partialSandbox = {
      confine: vi.fn(async (argv: readonly string[]) => ({
        argv: [...argv], enforcement: 'partial' as const, denialSignatures: [], runnerFailureRules: [],
      })),
    }
    await expect(runPythonRule(
      { resolveExecutable: vi.fn(async () => '/usr/bin/python3'), spawn: vi.fn() },
      partialSandbox,
      { code: 'print(1)', ruleType: 'list', argument: '1', timeoutMs: 1_000 },
    )).rejects.toThrow('无法完整隔离')
  })
})
