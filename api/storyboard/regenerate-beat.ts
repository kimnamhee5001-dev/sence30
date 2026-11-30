import {
  getFriendlyError,
  regenerateStoryboardBeat,
  type BeatInput,
  type ExpressionInput,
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
      beatId?: BeatInput['id'];
      beats?: BeatInput[];
      expressions?: ExpressionInput[];
      scene?: SceneInput;
    }>(req);

    if (!body.beatId || !body.beats || !body.expressions || !body.scene) {
      return sendJson(res, 400, {
        error: 'Missing beatId, beats, expressions, or scene in request body.',
      });
    }

    const beat = await regenerateStoryboardBeat(
      body.beatId,
      body.beats,
      body.expressions,
      body.scene
    );
    return sendJson(res, 200, { beat });
  } catch (err) {
    const { status, message } = getFriendlyError(err);
    return sendJson(res, status, { error: message });
  }
}
