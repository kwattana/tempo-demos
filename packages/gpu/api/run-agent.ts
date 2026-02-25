import type { VercelRequest, VercelResponse } from '@vercel/node';
import { runMarketplace } from './_shared.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const { taskType, quantity, maxBudget, maxLatency } = req.body;
    const events = await runMarketplace(
      taskType as "inference" | "embeddings",
      quantity,
      maxBudget,
      maxLatency
    );
    res.status(200).json(events);
  } catch (err: unknown) {
    const error = err as Error;
    res.status(500).json({ error: error.message });
  }
}
