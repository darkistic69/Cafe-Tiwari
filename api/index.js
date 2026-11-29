import { app } from '../server/index.js';

// Vercel serverless entry point. The Express app is initialized when the
// module is imported, so every request gets a ready-to-use handler.
export default function handler(req, res) {
  return app(req, res);
}
