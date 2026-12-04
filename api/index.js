import { handle } from '../lib/app.js';

// Vercel sends every path here (see vercel.json rewrites); lib/app.js routes it.
export default function handler(req, res) {
  return handle(req, res);
}
