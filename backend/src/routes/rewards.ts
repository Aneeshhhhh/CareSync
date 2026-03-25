import { Router, Request, Response } from 'express';
import { firebaseService } from '../services/firebase.service.js';

const router = Router();

/**
 * GET /api/rewards/:userId
 * Get user's reward history
 */
router.get('/:userId', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const limit = parseInt(req.query.limit as string) || 50;

    if (!userId) {
      return res.status(400).json({ error: 'Missing userId' });
    }

    const { history, total } = await firebaseService.getRewardsHistory(userId, limit);

    res.json({
      success: true,
      history: history.map(h => ({
        ...h,
        timestamp: h.timestamp.toISOString(),
      })),
      total,
    });
  } catch (err: any) {
    console.error('Failed to get rewards history:', err);
    res.status(500).json({ 
      success: false,
      error: err.message || 'Failed to get rewards history',
      history: [],
      total: 0,
    });
  }
});

/**
 * GET /api/rewards/:userId/summary
 * Get user's rewards summary with level info
 */
router.get('/:userId/summary', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;

    if (!userId) {
      return res.status(400).json({ error: 'Missing userId' });
    }

    const summary = await firebaseService.getRewardsSummary(userId);

    res.json({
      success: true,
      ...summary,
    });
  } catch (err: any) {
    console.error('Failed to get rewards summary:', err);
    res.status(500).json({ 
      success: false,
      error: err.message || 'Failed to get rewards summary',
      total: 0,
      level: 1,
      levelName: 'Newcomer',
      levelProgress: 0,
      nextLevelAt: 100,
      transactionCount: 0,
      thisMonth: 0,
      streak: 0,
    });
  }
});

/**
 * GET /api/rewards/levels
 * Get all level thresholds (for frontend display)
 */
router.get('/levels', async (_req: Request, res: Response) => {
  res.json({
    success: true,
    levels: [
      { level: 1, name: 'Newcomer', minPoints: 0, icon: '🌱' },
      { level: 2, name: 'Active Reporter', minPoints: 100, icon: '📢' },
      { level: 3, name: 'Community Helper', minPoints: 500, icon: '🤝' },
      { level: 4, name: 'Civic Champion', minPoints: 2000, icon: '🏆' },
      { level: 5, name: 'City Hero', minPoints: 5000, icon: '⭐' },
    ],
  });
});

export default router;
