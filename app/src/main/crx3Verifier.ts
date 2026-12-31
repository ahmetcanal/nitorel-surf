import { createHash, createPublicKey, createVerify } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, normalize, resolve, sep } from 'node:path'
import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } from '@zip.js/zip.js'
import { pickLang } from '../shared/lang.mjs'

// Keep in sync with chromeWebStorePolicy.ts so crx3Verifier.ts stays self-contained
// for Node 24 native ESM unit tests without extensionless relative TS imports.
const EXTENSION_ID_RE = /^[a-p]{32}$/
const MAX_CRX_FILES = 2500
const MAX_CRX_UNPACKED_BYTES = 80 * 1024 * 1024

const CRX_MAGIC = Buffer.from('Cr24', 'ascii')
const CRX3_SIGNED_DATA_PREFIX = Buffer.from('CRX3 SignedData\x00', 'ascii')
const MAX_CRX_HEADER_BYTES = 1024 * 1024

interface ProtoField {
  fieldNumber: number
  wireType: number
  bytes?: Buffer
}

function readVarint(buf: Buffer, offset: number): { value: number; next: number } {
  let result = 0
  let shift = 0
  let pos = offset
  while (pos < buf.length) {
    const byte = buf[pos++]
    result += (byte & 0x7f) * 2 ** shift
    if ((byte & 0x80) === 0) {
      if (!Number.isSafeInteger(result)) {
        throw new Error(pickLang('CRX3 protobuf varint taşması.', 'CRX3 protobuf varint overflow.'))
      }
      return { value: result, next: pos }
    }
    shift += 7
    if (shift > 49) {
      throw new Error(
        pickLang('Geçersiz CRX3 protobuf varint uzunluğu.', 'Invalid CRX3 protobuf varint length.')
      )
    }
  }
  throw new Error(
    pickLang('Eksik CRX3 protobuf varint verisi.', 'Truncated CRX3 protobuf varint data.')
  )
}

function decodeProtoFields(buf: Buffer): ProtoField[] {
  const fields: ProtoField[] = []
  let pos = 0
  while (pos < buf.length) {
    const tag = readVarint(buf, pos)
    pos = tag.next
    const fieldNumber = Math.floor(tag.value / 8)
    const wireType = tag.value & 0x07
    if (fieldNumber <= 0) {
      throw new Error(
        pickLang('Geçersiz CRX3 protobuf alan numarası.', 'Invalid CRX3 protobuf field number.')
      )
    }
    if (wireType === 0) {
      const v = readVarint(buf, pos)
      pos = v.next
      fields.push({ fieldNumber, wireType })
    } else if (wireType === 1) {
      if (pos + 8 > buf.length) {
        throw new Error(pickLang('Eksik CRX3 64-bit alanı.', 'Truncated CRX3 64-bit field.'))
      }
      pos += 8
      fields.push({ fieldNumber, wireType })
    } else if (wireType === 2) {
      const len = readVarint(buf, pos)
      pos = len.next
      if (len.value < 0 || pos + len.value > buf.length) {
        throw new Error(
          pickLang('Geçersiz CRX3 protobuf uzunluğu.', 'Invalid CRX3 protobuf length.')
        )
      }
      fields.push({
        fieldNumber,
        wireType,
        bytes: buf.subarray(pos, pos + len.value)
      })
      pos += len.value
    } else if (wireType === 5) {
      if (pos + 4 > buf.length) {
        throw new Error(pickLang('Eksik CRX3 32-bit alanı.', 'Truncated CRX3 32-bit field.'))
      }
      pos += 4
      fields.push({ fieldNumber, wireType })
    } else {
      throw new Error(
        pickLang(
          `Desteklenmeyen CRX3 protobuf wire tipi: ${wireType}`,
          `Unsupported CRX3 protobuf wire type: ${wireType}`
        )
      )
    }
  }
  return fields
}

function parseKeyProof(buf: Buffer): { publicKey: Buffer; signature: Buffer } | null {
  let publicKey: Buffer | null = null
  let signature: Buffer | null = null
  for (const f of decodeProtoFields(buf)) {
    if (f.fieldNumber === 1 && f.wireType === 2 && f.bytes) publicKey = f.bytes
    if (f.fieldNumber === 2 && f.wireType === 2 && f.bytes) signature = f.bytes
  }
  if (!publicKey || !signature || publicKey.length === 0 || signature.length === 0) return null
  return { publicKey, signature }
}

export function crxIdBytesToExtensionId(crxId: Buffer): string {
  if (crxId.length !== 16) {
    throw new Error(pickLang('CRX3 kimliği 16 bayt olmalıdır.', 'CRX3 ID must be 16 bytes.'))
  }
  let id = ''
  for (let i = 0; i < 16; i++) {
    const b = crxId[i]
    id += String.fromCharCode(97 + (b >> 4), 97 + (b & 0x0f))
  }
  return id
}

export interface VerifiedCrx3 {
  extensionId: string
  publicKeySha256Hex: string
  publicKeyBase64: string
  verifiedProofCount: number
  zipBytes: Buffer
}

/**
 * Cryptographically verifies a Chrome CRX3 package according to Chromium's CRX3 specification:
 * - Validates Cr24 magic, version 3, and bounded protobuf CrxFileHeader.
 * - Extracts SignedData.crx_id (16 bytes -> canonical [a-p]{32} Chrome Extension ID).
 * - Verifies at least one RSA-SHA256 or ECDSA-SHA256 AsymmetricKeyProof whose DER SPKI
 *   public key hashes (SHA-256[0..16]) to crx_id over the exact CRX3 signed payload.
 * - Rejects tampered, unsigned, or ID-mismatched archives before any ZIP unpacking occurs.
 */
export function verifyCrx3Buffer(
  raw: Buffer | Uint8Array,
  expectedExtensionId?: string
): VerifiedCrx3 {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw)
  if (buf.length < 16) {
    throw new Error(
      pickLang('CRX3 paketi çok kısa veya bozuk.', 'CRX3 package is too short or corrupted.')
    )
  }
  if (!buf.subarray(0, 4).equals(CRX_MAGIC)) {
    throw new Error(
      pickLang('Geçersiz CRX başlığı (Cr24 bekleniyordu).', 'Invalid CRX header (expected Cr24).')
    )
  }
  const version = buf.readUInt32LE(4)
  if (version !== 3) {
    throw new Error(
      pickLang(
        `Desteklenmeyen CRX sürümü: v${version} (yalnızca CRX3 desteklenir).`,
        `Unsupported CRX version: v${version} (only CRX3 is supported).`
      )
    )
  }
  const headerLen = buf.readUInt32LE(8)
  if (headerLen === 0 || headerLen > MAX_CRX_HEADER_BYTES || 12 + headerLen >= buf.length) {
    throw new Error(pickLang('Geçersiz CRX3 üstbilgi boyutu.', 'Invalid CRX3 header size.'))
  }

  const headerBytes = buf.subarray(12, 12 + headerLen)
  const zipBytes = buf.subarray(12 + headerLen)
  if (zipBytes.length < 4 || zipBytes[0] !== 0x50 || zipBytes[1] !== 0x4b) {
    throw new Error(
      pickLang(
        'CRX3 içinde geçerli ZIP arşivi bulunamadı.',
        'No valid ZIP archive found inside CRX3.'
      )
    )
  }

  const headerFields = decodeProtoFields(headerBytes)
  const proofs: { kind: 'rsa' | 'ecdsa'; publicKey: Buffer; signature: Buffer }[] = []
  let signedHeaderData: Buffer | null = null

  for (const field of headerFields) {
    if (field.wireType !== 2 || !field.bytes) continue
    if (field.fieldNumber === 2) {
      const p = parseKeyProof(field.bytes)
      if (p) proofs.push({ kind: 'rsa', ...p })
    } else if (field.fieldNumber === 3) {
      const p = parseKeyProof(field.bytes)
      if (p) proofs.push({ kind: 'ecdsa', ...p })
    } else if (field.fieldNumber === 10000) {
      signedHeaderData = field.bytes
    }
  }

  if (!signedHeaderData || signedHeaderData.length === 0) {
    throw new Error(
      pickLang(
        'CRX3 imzalı üstbilgi verisi (signed_header_data) eksik.',
        'CRX3 signed header data (signed_header_data) is missing.'
      )
    )
  }
  if (proofs.length === 0) {
    throw new Error(
      pickLang(
        'CRX3 kriptografik imza kanıtı bulunamadı.',
        'No CRX3 cryptographic signature proof found.'
      )
    )
  }

  let crxId: Buffer | null = null
  for (const f of decodeProtoFields(signedHeaderData)) {
    if (f.fieldNumber === 1 && f.wireType === 2 && f.bytes) {
      crxId = f.bytes
      break
    }
  }
  if (!crxId || crxId.length !== 16) {
    throw new Error(
      pickLang('CRX3 imzalı kimlik (crx_id) geçersiz.', 'CRX3 signed ID (crx_id) is invalid.')
    )
  }

  const extensionId = crxIdBytesToExtensionId(crxId)
  if (expectedExtensionId) {
    if (!EXTENSION_ID_RE.test(expectedExtensionId) || extensionId !== expectedExtensionId) {
      throw new Error(
        pickLang(
          `CRX3 eklenti kimliği eşleşmedi (beklenen ${expectedExtensionId}, gelen ${extensionId}).`,
          `CRX3 extension ID mismatch (expected ${expectedExtensionId}, got ${extensionId}).`
        )
      )
    }
  }

  const signedLenBuf = Buffer.alloc(4)
  signedLenBuf.writeUInt32LE(signedHeaderData.length, 0)

  let verifiedProofCount = 0
  let publisherKeyHashHex = ''
  let publisherPublicKeyBase64 = ''

  for (const proof of proofs) {
    let keyObj
    try {
      keyObj = createPublicKey({ key: proof.publicKey, format: 'der', type: 'spki' })
    } catch {
      continue
    }
    const verifier = createVerify('SHA256')
    verifier.update(CRX3_SIGNED_DATA_PREFIX)
    verifier.update(signedLenBuf)
    verifier.update(signedHeaderData)
    verifier.update(zipBytes)
    let ok = false
    try {
      ok = verifier.verify(keyObj, proof.signature)
    } catch {
      ok = false
    }
    if (!ok) continue

    verifiedProofCount += 1
    const fullHash = createHash('sha256').update(proof.publicKey).digest()
    if (fullHash.subarray(0, 16).equals(crxId)) {
      publisherKeyHashHex = fullHash.toString('hex')
      publisherPublicKeyBase64 = proof.publicKey.toString('base64')
    }
  }

  if (verifiedProofCount === 0 || !publisherKeyHashHex || !publisherPublicKeyBase64) {
    throw new Error(
      pickLang(
        'CRX3 kriptografik imza doğrulaması başarısız (yayıncı anahtarı doğrulanamadı).',
        'CRX3 cryptographic signature verification failed (could not verify publisher key).'
      )
    )
  }

  return {
    extensionId,
    publicKeySha256Hex: publisherKeyHashHex,
    publicKeyBase64: publisherPublicKeyBase64,
    verifiedProofCount,
    zipBytes
  }
}

export function sanitizeZipEntryRelPath(rawName: string): string {
  if (!rawName || rawName.includes('\0')) {
    throw new Error(
      pickLang('CRX arşivinde geçersiz dosya yolu.', 'Invalid file path in CRX archive.')
    )
  }
  const slashNormalized = rawName.replace(/\\/g, '/')
  if (slashNormalized.startsWith('/') || /^[a-zA-Z]:/.test(slashNormalized)) {
    throw new Error(
      pickLang(
        `CRX arşivinde mutlak dosya yolu reddedildi: ${rawName}`,
        `Absolute file path rejected in CRX archive: ${rawName}`
      )
    )
  }
  const parts = slashNormalized.split('/').filter((p) => p.length > 0)
  if (parts.length === 0) return ''
  for (const part of parts) {
    if (part === '.' || part === '..') {
      throw new Error(
        pickLang(
          `CRX arşivinde dizin kaçışı (path traversal) engellendi: ${rawName}`,
          `Path traversal blocked in CRX archive: ${rawName}`
        )
      )
    }
  }
  const normalized = normalize(parts.join('/'))
  if (isAbsolute(normalized) || normalized.startsWith('..')) {
    throw new Error(
      pickLang(
        `CRX arşivinde güvensiz dosya yolu: ${rawName}`,
        `Unsafe file path in CRX archive: ${rawName}`
      )
    )
  }
  return normalized
}

export async function extractVerifiedCrxZip(zipBytes: Buffer, destDir: string): Promise<void> {
  const rootDir = resolve(destDir)
  await mkdir(rootDir, { recursive: true })

  const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(zipBytes)))
  let totalFiles = 0
  let totalBytes = 0

  try {
    const entries = await reader.getEntries()
    for (const entry of entries) {
      if (entry.directory) continue
      totalFiles += 1
      if (totalFiles > MAX_CRX_FILES) {
        throw new Error(
          pickLang(
            `Eklenti arşivi en çok ${MAX_CRX_FILES} dosya içerebilir.`,
            `Extension archive may contain at most ${MAX_CRX_FILES} files.`
          )
        )
      }

      // Reject POSIX symlink entries inside ZIP.
      const unixMode =
        ((entry as { externalFileAttributes?: number }).externalFileAttributes ?? 0) >>> 16
      if ((unixMode & 0o170000) === 0o120000) {
        throw new Error(
          pickLang(
            `Eklenti arşivindeki sembolik bağlantı reddedildi: ${entry.filename}`,
            `Symlink rejected in extension archive: ${entry.filename}`
          )
        )
      }

      const relPath = sanitizeZipEntryRelPath(entry.filename)
      if (!relPath) continue

      const targetPath = resolve(rootDir, relPath)
      if (targetPath !== rootDir && !targetPath.startsWith(rootDir + sep)) {
        throw new Error(
          pickLang(
            `Hedef klasör dışına yazma engellendi: ${entry.filename}`,
            `Write outside target folder blocked: ${entry.filename}`
          )
        )
      }

      const getData = (entry as { getData?: (writer: Uint8ArrayWriter) => Promise<Uint8Array> })
        .getData
      if (typeof getData !== 'function') continue
      const data = await getData.call(entry, new Uint8ArrayWriter())
      totalBytes += data.byteLength
      if (totalBytes > MAX_CRX_UNPACKED_BYTES) {
        throw new Error(
          pickLang(
            'Açılmış eklenti boyutu 80 MB sınırını aşıyor.',
            'Unpacked extension size exceeds the 80 MB limit.'
          )
        )
      }

      await mkdir(dirname(targetPath), { recursive: true })
      await writeFile(targetPath, data)
    }
  } finally {
    await reader.close()
  }
}
