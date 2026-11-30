import {
  getFriendlyError,
  prepareVideoProduction,
  type BeatInput,
  type SceneInput,
} from '../../lib/scene30Api.js';
import {
  readJsonBody,
  sendJson,
  type VercelReq,
  type VercelRes,
} from '../../lib/vercelHttp.js';

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 200, { ok: true });
  }
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
  }
  try {
    const body = await readJsonBody<{
      scene?: SceneInput;
      beats?: BeatInput[];
    }>(req);

    if (!body.scene || !Array.isArray(body.beats)) {
      return sendJson(res, 400, {
        error: 'Missing scene or beats in request body.',
      });
    }

    const result = await prepareVideoProduction(body.scene, body.beats);
    return sendJson(res, 200, result);
  } catch (err) {
    const { status, message } = getFriendlyError(err);
    return sendJson(res, status, { error: message });
  }
}
