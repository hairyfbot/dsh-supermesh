import type { ChatAttachment } from '@/channel/chat/types'
import type { ChatChannelId } from '@/types/chat'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DSH_PLUGIN_HOME } from '@/config/paths'

export const CHAT_IMAGE_MAX_BYTES = 10 * 1024 * 1024
export const CHAT_IMAGE_TIMEOUT_MS = 15_000

export interface SniffedImageFormat {
  mimeType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
  ext: '.png' | '.jpg' | '.gif' | '.webp'
}

export interface LandedChatImage {
  localPath: string
  fileName: string
  mimeType: SniffedImageFormat['mimeType']
  size: number
  sha256Prefix: string
}

export interface LandChatImagesOptions {
  channelId: ChatChannelId
  attachments: readonly ChatAttachment[]
  uploadDir?: string
  maxBytes?: number
  timeoutMs?: number
  downloadAttachment?: (
    attachment: ChatAttachment,
    signal: AbortSignal,
  ) => Promise<Uint8Array | ArrayBuffer | { data: Uint8Array, mimeType?: string }>
  signal?: AbortSignal
}

export function sniffImageMagicBytes(bytes: Uint8Array): SniffedImageFormat | null {
  if (
    bytes.length >= 8
    && bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4E
    && bytes[3] === 0x47
    && bytes[4] === 0x0D
    && bytes[5] === 0x0A
    && bytes[6] === 0x1A
    && bytes[7] === 0x0A
  ) {
    return { mimeType: 'image/png', ext: '.png' }
  }

  if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF)
    return { mimeType: 'image/jpeg', ext: '.jpg' }

  if (
    bytes.length >= 6
    && bytes[0] === 0x47
    && bytes[1] === 0x49
    && bytes[2] === 0x46
    && bytes[3] === 0x38
    && (bytes[4] === 0x37 || bytes[4] === 0x39)
    && bytes[5] === 0x61
  ) {
    return { mimeType: 'image/gif', ext: '.gif' }
  }

  if (
    bytes.length >= 12
    && bytes[0] === 0x52
    && bytes[1] === 0x49
    && bytes[2] === 0x46
    && bytes[3] === 0x46
    && bytes[8] === 0x57
    && bytes[9] === 0x45
    && bytes[10] === 0x42
    && bytes[11] === 0x50
  ) {
    return { mimeType: 'image/webp', ext: '.webp' }
  }

  return null
}

function toUint8Array(payload: Uint8Array | ArrayBuffer | { data: Uint8Array, mimeType?: string }): Uint8Array {
  if (payload instanceof Uint8Array)
    return payload
  if (payload instanceof ArrayBuffer)
    return new Uint8Array(payload)
  return payload.data
}

async function fetchImageFromUrl(url: string, maxBytes: number, signal: AbortSignal): Promise<Uint8Array> {
  const parsed = new URL(url)
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password)
    throw new Error('invalid_attachment_url')

  const response = await fetch(parsed, { signal, redirect: 'follow' })
  if (!response.ok)
    throw new Error(`attachment_http_${response.status}`)

  const declaredLength = response.headers.get('content-length')
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength)
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes)
      throw new Error('attachment_too_large')
  }

  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer())
    if (buffer.byteLength > maxBytes)
      throw new Error('attachment_too_large')
    return buffer
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done)
        break
      if (value) {
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined)
          throw new Error('attachment_too_large')
        }
        chunks.push(value)
      }
    }
  }
  finally {
    reader.releaseLock()
  }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

async function persistContentAddressed(dir: string, fileName: string, bytes: Uint8Array): Promise<string> {
  await mkdir(dir, { recursive: true })
  const targetPath = join(dir, fileName)
  if (existsSync(targetPath))
    return targetPath

  const tempPath = join(dir, `.tmp-${randomUUID()}-${fileName}`)
  try {
    await writeFile(tempPath, bytes)
    await rename(tempPath, targetPath)
  }
  catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined)
    if (existsSync(targetPath))
      return targetPath
    throw error
  }
  return targetPath
}

export async function landChatImages(options: LandChatImagesOptions): Promise<LandedChatImage[]> {
  const images = options.attachments.filter(item => item.kind === 'image')
  if (images.length === 0)
    return []

  const dir = options.uploadDir ?? join(DSH_PLUGIN_HOME, 'uploads', options.channelId)
  const maxBytes = options.maxBytes ?? CHAT_IMAGE_MAX_BYTES
  const timeoutMs = options.timeoutMs ?? CHAT_IMAGE_TIMEOUT_MS
  const landed: LandedChatImage[] = []

  for (const attachment of images) {
    options.signal?.throwIfAborted()
    if (attachment.size !== undefined && attachment.size > maxBytes)
      continue

    const timeoutSignal = AbortSignal.timeout(timeoutMs)
    const combinedSignal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal

    try {
      let bytes: Uint8Array
      if (options.downloadAttachment && (attachment.fileKey || !attachment.url)) {
        bytes = toUint8Array(await options.downloadAttachment(attachment, combinedSignal))
      }
      else if (attachment.url) {
        bytes = await fetchImageFromUrl(attachment.url, maxBytes, combinedSignal)
      }
      else if (options.downloadAttachment) {
        bytes = toUint8Array(await options.downloadAttachment(attachment, combinedSignal))
      }
      else {
        continue
      }

      if (bytes.byteLength === 0 || bytes.byteLength > maxBytes)
        continue

      const sniffed = sniffImageMagicBytes(bytes)
      if (!sniffed)
        continue

      const sha256Prefix = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
      const fileName = `${sha256Prefix}${sniffed.ext}`
      const localPath = await persistContentAddressed(dir, fileName, bytes)
      landed.push({
        localPath,
        fileName,
        mimeType: sniffed.mimeType,
        size: bytes.byteLength,
        sha256Prefix,
      })
    }
    catch (error) {
      if (options.signal?.aborted)
        throw error
    }
  }

  return landed
}

export function formatLandedImageLines(paths: readonly string[]): string {
  return paths.map(path => `[图片附件: ${path}]`).join('\n')
}
