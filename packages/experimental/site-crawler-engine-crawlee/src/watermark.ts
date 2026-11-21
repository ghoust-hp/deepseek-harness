/** Composite a site watermark onto an image before the file is published. */
import sharp from 'sharp'
import type { SiteRecord } from '@deepseek-ai/dsh-experimental-site-crawler-contract'

const maxPixels = 24_000_000

function offset(position: string, nearEdge: string, farEdge: string, available: number, margin: number): number {
  if (position === nearEdge) return margin
  if (position === farEdge) return available - margin
  return Math.floor(available / 2)
}

/**
 * Resize the watermark to fit the source and place it at the configured anchor.
 * @param path - Temporary source image file.
 * @param dataUrl - Base64-encoded site watermark.
 * @param position - One of the nine anchors offered in site settings.
 * @returns Encoded image bytes in the input format.
 */
export async function applyImageWatermark(path: string, dataUrl: string, position: NonNullable<SiteRecord['watermarkPosition']>): Promise<Buffer> {
  const encoded = /^data:image\/[a-z0-9.+-]+;base64,([a-z0-9+/=]+)$/i.exec(dataUrl)?.[1]
  if (!encoded) throw new Error('水印图片不是有效的 Base64 图片')
  const base = sharp(path, { limitInputPixels: maxPixels })
  const meta = await base.metadata()
  if (!meta.width || !meta.height || (meta.pages ?? 1) > 1) throw new Error('暂不支持对此图片格式添加水印')
  const margin = Math.floor(Math.min(meta.width, meta.height) * 0.03)
  const overlay = await sharp(Buffer.from(encoded, 'base64'), { limitInputPixels: maxPixels })
    .resize({
      width: Math.max(1, Math.floor(meta.width * 0.3)),
      height: Math.max(1, Math.floor(meta.height * 0.22)),
      fit: 'inside',
    })
    .png()
    .toBuffer({ resolveWithObject: true })
  return base.keepIccProfile().composite([{
    input: overlay.data,
    top: offset(position[0]!, 't', 'b', meta.height - overlay.info.height, margin),
    left: offset(position[1]!, 'l', 'r', meta.width - overlay.info.width, margin),
  }]).toBuffer()
}
