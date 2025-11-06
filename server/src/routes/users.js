const express = require('express');
const router = express.Router();
const knex = require('../db/knex');

// GET /api/users/:uuid
router.get('/:uuid', async (req, res) => {
    try {
        const user = await knex('users').where({ uuid: req.params.uuid }).first();
        if (user) {
            res.json({
                uuid: user.uuid,
                username: user.username,
                elo: user.elo,
                wins: user.wins,
                losses: user.losses,
                draws: user.draws,
                last_seen: user.last_seen
            });
        } else {
            res.status(404).json({ error: 'User not found' });
        }
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/users/:uuid/history
router.get('/:uuid/history', async (req, res) => {
    const { page = 1, limit = 10 } = req.query;
    const offset = (page - 1) * limit;

    try {
        const user = await knex('users').where({ uuid: req.params.uuid }).first();
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const games = await knex('games')
            .where({ white_user_id: user.id })
            .orWhere({ black_user_id: user.id })
            .orderBy('finished_at', 'desc')
            .limit(limit)
            .offset(offset);

        res.json(games);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;
