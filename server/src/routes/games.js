const express = require('express');
const router = express.Router();
const knex = require('../db/knex');
const logger = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

const auth = require('../middleware/auth');
const socketModule = require('../socket');

// GET /api/games/:game_uuid
router.get('/:game_uuid', async (req, res) => {
    try {
        const game = await knex('games').where({ uuid: req.params.game_uuid }).first();
        if (game) {
            res.json(game);
        } else {
            res.status(404).json({ error: 'Game not found' });
        }
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/games/:game_uuid/replay
router.get('/:game_uuid/replay', async (req, res) => {
    try {
        const game = await knex('games').where({ uuid: req.params.game_uuid }).first();
        if (game) {
            // This is a simplified response. You might want to join with the moves table.
            res.json({
                pgn: game.moves_pgn,
                // moves: [], // you would fetch these from the 'moves' table
                players: {
                    white: game.white_user_id,
                    black: game.black_user_id,
                },
                result: game.result
            });
        } else {
            res.status(404).json({ error: 'Game not found' });
        }
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/games/create
router.post('/create', async (req, res) => {
    const { private } = req.body;
    const gameData = {
        uuid: uuidv4(),
        private: !!private,
        invite_uuid: private ? uuidv4() : null,
    };

    try {
        const [gameId] = await knex('games').insert(gameData);
        const game = await knex('games').where({ id: gameId }).first();
        res.status(201).json({
            game_uuid: game.uuid,
            invite_link: game.private ? `/play/invite/${game.invite_uuid}` : null
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /api/games/history - recent games for authenticated user
router.get('/history', auth, async (req, res) => {
    try {
        logger.info(`/api/games/history requested by user ${req.user && req.user.id}`);
        const userId = req.user.id;
        const games = await knex('games')
            .where('white_user_id', userId)
            .orWhere('black_user_id', userId)
            .orderBy('finished_at', 'desc')
            .limit(50)
            .select('id','uuid','result','finished_at');
        res.json(games);
    } catch (error) {
        logger.error('Error in /api/games/history: ' + (error && error.stack ? error.stack : error));
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/games/leave - called by clients when navigating away (uses auth)
router.post('/leave', auth, async (req, res) => {
    try {
        const { game_uuid } = req.body;
        if (!game_uuid) return res.status(400).json({ error: 'game_uuid required' });
        // Call into socket module to process a forfeit immediately
        try {
            await socketModule.handleForfeit(game_uuid, req.user.id);
            return res.json({ ok: true });
        } catch (e) {
            logger.error('Error while processing leave via HTTP: ' + (e && e.stack ? e.stack : e));
            return res.status(500).json({ error: 'Failed to process leave' });
        }
    } catch (error) {
        logger.error('Error in /api/games/leave: ' + (error && error.stack ? error.stack : error));
        res.status(500).json({ error: 'Internal server error' });
    }
});


module.exports = router;
