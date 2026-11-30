import { sendJson, type VercelReq, type VercelRes } from '../lib/vercelHttp.js';

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 200, { ok: true });
  }
  return sendJson(res, 200, {
    ok: true,
    mp4Export: false,
    hasGeminiKey: Boolean(
      (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim()
    ),
  });
}
