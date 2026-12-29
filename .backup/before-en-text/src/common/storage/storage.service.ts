import { env } from '../../config/env.config';
import { BadRequestException } from '../exceptions/http.exception';

export interface PresignUploadRequest {
  userId: string;
  attemptId: string;
  sectionId: string;
  contentType: string;
  expiresInSeconds?: number;
}

export interface PresignedUploadResult {
  objectKey: string;
  uploadUrl: string;
  publicUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
}

export interface StoredObject {
  size: number;
  contentType: string;
}

/** What the app needs from object storage. Tests pass an in-memory one. */
export interface IStorageProvider {
  /** False while the settings are still the placeholders of .env.example. */
  readonly isConfigured: boolean;
  createPresignedUpload(objectKey: string, contentType: string, expiresInSeconds?: number): PresignedUploadResult;
  createPresignedAudioUpload(input: PresignUploadRequest): Promise<PresignedUploadResult>;
  findObject(objectKey: string): Promise<StoredObject | null>;
  deleteObject(objectKey: string): Promise<void>;
  /** Writes a file from the server. */
  putObject(objectKey: string, data: Blob | ArrayBuffer, contentType: string): Promise<void>;
  /** A link that reads a file of a private bucket until it expires. */
  createPresignedDownload(objectKey: string, expiresInSeconds?: number): string;
  publicUrl(objectKey: string): string;
}

const ALLOWED_AUDIO_MIME_TYPES: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
};

/** "audio/webm;codecs=opus" to its plain type and file extension, or 400. */
export function audioType(contentType: string) {
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  const extension = ALLOWED_AUDIO_MIME_TYPES[mime];
  if (!extension) {
    throw new BadRequestException(
      `Unsupported audio contentType "${contentType}". Allowed: ${Object.keys(ALLOWED_AUDIO_MIME_TYPES).join(', ')}`,
    );
  }
  return { mime, extension };
}

export interface StorageConfig {
  endpoint: string;
  bucket: string;
  publicBaseUrl: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Cloudflare R2, or anything else that speaks the S3 API, through Bun's own client. */
export class StorageService implements IStorageProvider {
  readonly isConfigured: boolean;
  private readonly client: Bun.S3Client;
  private readonly publicBaseUrl: string;

  constructor(overrides: Partial<StorageConfig> = {}) {
    const config: StorageConfig = {
      endpoint: env.STORAGE_ENDPOINT,
      bucket: env.STORAGE_BUCKET,
      publicBaseUrl: env.STORAGE_PUBLIC_BASE_URL,
      accessKeyId: env.STORAGE_ACCESS_KEY_ID,
      secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
      ...overrides,
    };
    this.isConfigured = !Object.values(config).some((v) => !v) && !Object.values(config).some((v) => v.startsWith('mock-') || /\/\/(mock-r2|cdn)\.bandwise\.local/.test(v));
    this.publicBaseUrl = config.publicBaseUrl.replace(/\/+$/, '');
    this.client = new Bun.S3Client({
      endpoint: config.endpoint.replace(/\/+$/, ''),
      bucket: config.bucket,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      region: 'auto',
    });
  }

  createPresignedUpload(objectKey: string, contentType: string, expiresInSeconds = 900): PresignedUploadResult {
    const { mime } = audioType(contentType);
    const expiresIn = Math.min(Math.max(expiresInSeconds, 60), 3600);
    return {
      objectKey,
      uploadUrl: this.client.presign(objectKey, { method: 'PUT', expiresIn }),
      publicUrl: this.publicUrl(objectKey),
      method: 'PUT',
      headers: { 'Content-Type': mime },
      expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
    };
  }

  async createPresignedAudioUpload(input: PresignUploadRequest): Promise<PresignedUploadResult> {
    const { extension } = audioType(input.contentType);
    // These become folders in the key, so nothing that could step out of the learner's own folder.
    if (![input.userId, input.attemptId, input.sectionId].every((part) => /^[\w-]+$/.test(part)))
      throw new BadRequestException('Invalid id for an audio upload');
    const objectKey = `speaking/${input.userId}/${input.attemptId}/${input.sectionId}-${crypto.randomUUID()}.${extension}`;
    return this.createPresignedUpload(objectKey, input.contentType, input.expiresInSeconds);
  }

  async findObject(objectKey: string): Promise<StoredObject | null> {
    if (!(await this.client.exists(objectKey))) return null;
    const { size, type } = await this.client.stat(objectKey);
    return { size, contentType: type };
  }

  async deleteObject(objectKey: string): Promise<void> {
    await this.client.delete(objectKey);
  }

  async putObject(objectKey: string, data: Blob | ArrayBuffer, contentType: string): Promise<void> {
    await this.client.write(objectKey, data, { type: contentType });
  }

  createPresignedDownload(objectKey: string, expiresInSeconds = 3600): string {
    return this.client.presign(objectKey, { method: 'GET', expiresIn: expiresInSeconds });
  }

  publicUrl(objectKey: string): string {
    return `${this.publicBaseUrl}/${objectKey}`;
  }
}

export const storageService = new StorageService();
/** Candidates' recordings. Nothing in this bucket has a public address. */
export const recordingStorage = new StorageService({ bucket: env.STORAGE_PRIVATE_BUCKET });
