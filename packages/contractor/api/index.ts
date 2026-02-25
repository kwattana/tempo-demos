import type { VercelRequest, VercelResponse } from '@vercel/node';
import { html } from './_shared.js';

export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Content-Type', 'text/html');
  res.status(200).send(html);
}
