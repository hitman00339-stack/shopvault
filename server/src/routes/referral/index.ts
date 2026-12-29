import { Router, type NextFunction, type Request, type Response } from 'express';
import publicRouter from './public';
import whatsappRouter from './whatsapp';
import participantRouter from './participant';
import adminRouter from './admin';

const referralRouter = Router();

referralRouter.use(publicRouter);
referralRouter.use(whatsappRouter);
referralRouter.use(adminRouter);
referralRouter.use(participantRouter);

// Local sanitized error handler so referral errors never expose stack traces or raw DB errors
referralRouter.use(
  (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    console.error('Referral module error:', err);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Referral service error.' });
  },
);

export default referralRouter;
