import type { VercelRequest, VercelResponse } from '@vercel/node';
import { runAgent } from './_shared.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { task } = req.body;
    const events = await runAgent(task);
    res.status(200).json(events);
  } catch (err: unknown) {
    const error = err as Error;
    res.status(500).json({ error: error.message });
  }
}
