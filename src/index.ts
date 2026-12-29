/**
 * Entry for Vercel, which calls the app itself and does not allow `listen()`. Docker and local
 * development start from main.ts. Vercel only takes a file that imports elysia as the entry.
 */
import 'elysia';
import { app } from './app.module';

export default app;
