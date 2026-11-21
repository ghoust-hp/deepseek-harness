import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { expect, it } from 'vitest'
import { applyImageWatermark } from '../src/watermark.ts'

it('places the watermark at the configured anchor', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'crawler-watermark-'))
  const source = join(directory, 'source.png')
  try {
    await sharp({ create: { width: 100, height: 100, channels: 3, background: '#ffffff' } }).png().toFile(source)
    const watermark = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#ff0000' } }).png().toBuffer()
    const dataUrl = 'data:image/png;base64,' + watermark.toString('base64')
    const options = { width: 1, height: 1 }
    for (const [position, left, top] of [['tl', 5, 5], ['mc', 50, 50], ['br', 94, 94]] as const) {
      const output = await applyImageWatermark(source, dataUrl, position)
      const pixel = await sharp(output).extract({ ...options, left, top }).removeAlpha().raw().toBuffer()
      expect([...pixel]).toEqual([255, 0, 0])
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
