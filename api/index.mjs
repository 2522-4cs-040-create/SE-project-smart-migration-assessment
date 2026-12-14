// Vercel serverless entry point for the Express API.
// It imports the backend compiled by `npm run build` (backend/dist), so Vercel never
// re-compiles the TypeScript sources with its own settings. vercel.json rewrites
// every /api/* request here; Express sees the original URL (/api/v1/...).
import { createApp } from '../backend/dist/app.js';

export default createApp();
