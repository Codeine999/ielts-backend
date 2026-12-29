import { expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

it('imports every translation file of src/i18n/en', () => {
  const dir = join(import.meta.dirname, '../src/i18n');
  const source = readFileSync(join(dir, 'localize.ts'), 'utf8');
  expect(readdirSync(join(dir, 'en')).filter((file) => !source.includes(`from './en/${file}'`))).toEqual([]);
});
