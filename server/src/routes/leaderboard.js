const express = require('express');
const router = express.Router();
const knex = require('../db/knex');

// GET /api/leaderboard
router.get('/', async (req, res) => {
    const { period = 'alltime', limit = 50 } = req.query;

    try {
        let query = knex('users').orderBy('elo', 'desc').limit(limit);

        // The period filtering logic can be complex.
        // For weekly/monthly, you might need to check games played within that period.
        // This is a simplified version.
        if (period === 'weekly') {
            // Example: filter users active in the last 7 days
            const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
            query = query.where('last_seen', '>=', sevenDaysAgo);
        } else if (period === 'monthly') {
            const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
            query = query.where('last_seen', '>=', thirtyDaysAgo);
        }

        const leaderboard = await query.select('username', 'elo', 'wins', 'losses', 'draws');
        res.json(leaderboard);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;
