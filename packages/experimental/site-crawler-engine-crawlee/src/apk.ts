/** Checks the APK archive directory without loading or unpacking the application. */
import { open, type Entry } from 'yauzl'

/**
 * @param path - complete temporary download.
 * @returns after the ZIP directory identifies a nonempty Android manifest.
 */
export function validateApk(path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    open(path, { lazyEntries: true }, (error, zip) => {
      if (error) { reject(error); return }
      zip.once('error', reject)
      zip.once('end', () => reject(new Error('APK 中缺少 AndroidManifest.xml')))
      zip.on('entry', (entry: Entry) => {
        if (entry.fileName === 'AndroidManifest.xml' && entry.uncompressedSize > 0) {
          zip.close()
          resolve()
        } else zip.readEntry()
      })
      zip.readEntry()
    })
  })
}
