import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createApp } from '../src/app.module';
import { SlidingWindowRateLimiter } from '../src/common/guards/rate-limit.guard';
import { StorageService, type StoredObject } from '../src/common/storage/storage.service';
import { prismaService } from '../src/database/prisma.service';
import paper from '../prisma/data/listening/listening-1.json';

const config = {
  endpoint: 'https://account.r2.cloudflarestorage.com',
  bucket: 'audio',
  publicBaseUrl: 'https://audio.example.com',
  accessKeyId: 'key',
  secretAccessKey: 'secret',
};

/** Signs like the real one, but looks for files in memory instead of the bucket. */
class MemoryStorage extends StorageService {
  readonly files = new Map<string, StoredObject>();
  override async findObject(key: string) {
    return this.files.get(key) ?? null;
  }
}

const storage = new MemoryStorage(config);
const app = createApp({ rateLimiter: new SlidingWindowRateLimiter(), storage });
const stamp = Date.now();
const slug = `listening-audio-${stamp}`;
const email = `audio_admin_${stamp}@bandwise.app`;
let dbConnected = false;

async function call(path: string, method = 'GET', token?: string, body?: unknown) {
  const res = await app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  return { status: res.status, json: (await res.json()) as any };
}

beforeAll(async () => {
  dbConnected = (await prismaService.ping()).ok;
});

afterAll(async () => {
  if (dbConnected) {
    await prismaService.test.deleteMany({ where: { slug } });
    await prismaService.user.deleteMany({ where: { email } });
  }
  await prismaService.onModuleDestroy();
});

describe('Storage adapter', () => {
  it('signs S3 uploads inside the caller folder, and knows when it is not set up', async () => {
    const ids = { userId: 'u1', attemptId: 'a1', sectionId: 's1', contentType: 'audio/webm;codecs=opus' };
    const upload = await storage.createPresignedAudioUpload(ids);
    expect(upload.uploadUrl).toStartWith('https://account.r2.cloudflarestorage.com/audio/speaking/u1/a1/s1-');
    expect(upload.uploadUrl).toContain('X-Amz-Signature=');
    expect(upload.publicUrl).toBe(`https://audio.example.com/${upload.objectKey}`);
    await expect(storage.createPresignedAudioUpload({ ...ids, sectionId: '../../listening/x' })).rejects.toThrow();
    expect(storage.isConfigured).toBe(true);
    expect(new StorageService({ ...config, accessKeyId: 'mock-access-key' }).isConfigured).toBe(false);
  });
});

describe('Listening audio', () => {
  it('attaches an uploaded file to a part and times the exam by it', async () => {
    if (!dbConnected) return;
    const registered = await call('/api/auth/register', 'POST', undefined, {
      email,
      password: 'SecurePassword123!',
      firstName: 'Audio',
      lastName: 'Admin',
      phone: '+66800000000',
      country: 'Thailand',
    });
    const token = registered.json.data.tokens.accessToken as string;
    const base = `/api/admin/exam-content/listening/papers/${slug}/parts`;
    const contentType = { contentType: 'audio/mpeg' };

    expect((await call(`${base}/P1/audio-upload-url`, 'POST', token, contentType)).status).toBe(403);
    await prismaService.user.update({ where: { email }, data: { role: 'admin' } });
    expect((await call('/api/admin/exam-content/listening', 'POST', token, { ...paper, id: slug })).status).toBe(201);
    expect((await call(`${base}/P9/audio-upload-url`, 'POST', token, contentType)).status).toBe(404);

    const seconds = [301, 302, 303, 304];
    for (const [i, duration] of seconds.entries()) {
      const partId = `P${i + 1}`;
      const upload = (await call(`${base}/${partId}/audio-upload-url`, 'POST', token, contentType)).json.data;
      expect(upload.objectKey).toStartWith(`listening/${slug}/${partId}-`);
      const attach = () =>
        call(`${base}/${partId}/audio`, 'PUT', token, { objectKey: upload.objectKey, durationSeconds: duration });
      expect((await attach()).json.error.code).toBe('AUDIO_NOT_UPLOADED');
      storage.files.set(upload.objectKey, { size: 10, contentType: 'audio/mpeg' });
      const attached = await attach();
      expect(attached.status).toBe(200);
      expect(attached.json.data.audioUrl).toBe(upload.publicUrl);
      // The test keeps its written length until every part has a recording.
      expect(attached.json.data.testDurationSeconds).toBe(i < 3 ? 32 * 60 : 1210);
    }
    const stray = { objectKey: 'speaking/u/a/s.mp3', durationSeconds: 10 };
    expect((await call(`${base}/P1/audio`, 'PUT', token, stray)).status).toBe(400);

    const paperNow = await call(`/api/exam-content/listening/papers/${slug}`);
    expect(paperNow.json.data.parts[1].audioUrl).toContain(`/listening/${slug}/P2-`);
    const part = await call('/api/attempts', 'POST', token, { testId: slug, partIndex: 1 });
    expect(part.json.data.remainingSeconds).toBe(302);
    const full = await call('/api/attempts', 'POST', token, { testId: slug });
    expect(full.json.data.remainingSeconds).toBe(1210);
  });
});
