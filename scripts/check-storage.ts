/** Uploads a tiny file, reads it back through the public address, then deletes it. */
import { env } from '../src/config/env.config';
import { storageService } from '../src/common/storage/storage.service';

const fail = (message: string): never => {
  console.error(`✗ ${message}`);
  process.exit(1);
};
if (!storageService.isConfigured) fail('STORAGE_* in .env still holds placeholder values');

const upload = storageService.createPresignedUpload(`healthcheck/${crypto.randomUUID()}.mp3`, 'audio/mpeg', 60);
const put = await fetch(upload.uploadUrl, { method: 'PUT', headers: upload.headers, body: 'ok' });
if (!put.ok) fail(`Upload refused (${put.status}). Check the endpoint, bucket and API token.\n${await put.text()}`);
console.log('✓ upload');

try {
  if (!(await storageService.findObject(upload.objectKey))) throw new Error('The uploaded file is not found in the bucket');
  console.log('✓ read with the API token');
  const got = await fetch(upload.publicUrl);
  if (!got.ok) throw new Error(`Public address answered ${got.status}. Check STORAGE_PUBLIC_BASE_URL (${env.STORAGE_PUBLIC_BASE_URL}) and public access of the bucket`);
  console.log('✓ public address');
} catch (error) {
  process.exitCode = 1;
  console.error(`✗ ${(error as Error).message}`);
} finally {
  await storageService.deleteObject(upload.objectKey);
}
