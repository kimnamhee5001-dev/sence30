import {
  generateStoryboard,
  getFriendlyError,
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
      expressions?: ExpressionInput[];
      scene?: SceneInput;
    }>(req);

    if (!body.expressions || !body.scene) {
      return sendJson(res, 400, {
        error: 'Missing expressions or scene in request body.',
      });
    }

    const beats = await generateStoryboard(body.expressions, body.scene);
    return sendJson(res, 200, { beats });
  } catch (err) {
    const { status, message } = getFriendlyError(err);
    return sendJson(res, status, { error: message });
  }
}
