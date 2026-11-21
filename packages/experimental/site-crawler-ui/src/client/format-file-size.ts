const units = ['B', 'KB', 'MB', 'GB', 'TB'] as const
const sizeFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

/**
 * Format a file size using the largest applicable 1024-based unit.
 * @param bytes - File size in bytes.
 * @returns A localized number followed by its unit.
 */
export function formatFileSize(bytes: number): string {
  let size = bytes
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  return `${sizeFormatter.format(size)} ${units[unit]}`
}
