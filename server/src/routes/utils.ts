import { Router, type Request, type Response } from 'express';
import { authenticate, requireRole } from '../middleware/auth';
import {
  AmazonLinkResolveError,
  resolveAmazonShortLink,
} from '../utils/amazonLinkResolver';

const router = Router();

router.post(
  '/resolve-amazon-link',
  authenticate,
  requireRole('admin'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const rawUrl =
        typeof (req.body as { url?: unknown })?.url === 'string'
          ? (req.body as { url: string }).url
          : '';
      const resolved = await resolveAmazonShortLink(rawUrl);
      res.status(200).json(resolved);
    } catch (err) {
      if (err instanceof AmazonLinkResolveError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('Resolve Amazon link error:', err);
      res.status(500).json({
        error:
          'Failed to resolve short link. Paste the full Amazon /dp/ASIN link or enter ASIN manually.',
      });
    }
  },
);

export default router;
