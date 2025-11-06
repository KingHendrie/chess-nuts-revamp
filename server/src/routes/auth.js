const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const knex = require('../db/knex');
const { disconnectSocketsForUser } = require('../socket');

const saltRounds = parseInt(process.env.BCRYPT_SALT_ROUNDS) || 10;

// POST /api/auth/register
router.post('/register', async (req, res) => {
    const { username, email, password } = req.body;

    if (!username || !email || !password) {
        return res.status(400).json({ error: 'Username, email, and password are required' });
    }

    try {
        const hashedPassword = await bcrypt.hash(password, saltRounds);
        const newUser = {
            uuid: uuidv4(),
            username,
            email,
            password_hash: hashedPassword,
        };

        const [userId] = await knex('users').insert(newUser);
        const user = await knex('users').where({ id: userId }).first();

    const jti = uuidv4();
    const token = jwt.sign({ userId: user.id, uuid: user.uuid }, process.env.JWT_SECRET, { expiresIn: '7d', jwtid: jti });

        res.status(201).json({ token, user: { uuid: user.uuid, username: user.username, elo: user.elo } });
    } catch (error) {
        console.error(error);
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'Username or email already exists' });
        }
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
    const { usernameOrEmail, password } = req.body;

    if (!usernameOrEmail || !password) {
        return res.status(400).json({ error: 'Username/email and password are required' });
    }

    try {
        const user = await knex('users')
            .where({ username: usernameOrEmail })
            .orWhere({ email: usernameOrEmail })
            .first();

        if (!user) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        const isMatch = await bcrypt.compare(password, user.password_hash);

        if (!isMatch) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        const jti = uuidv4();
        const token = jwt.sign({ userId: user.id, uuid: user.uuid }, process.env.JWT_SECRET, { expiresIn: '7d', jwtid: jti });

        res.json({ token, user: { uuid: user.uuid, username: user.username, elo: user.elo } });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/auth/logout
router.post('/logout', async (req, res) => {
    try {
        // Token can be in Authorization header or in body.token
        const authHeader = req.headers.authorization || '';
        let token = null;
        if (authHeader.startsWith('Bearer ')) token = authHeader.slice(7);
        if (!token) token = req.body && req.body.token;
        if (!token) return res.status(400).json({ error: 'Token required' });

        // Verify token to extract jti and exp
        let decoded;
        try {
            decoded = jwt.verify(token, process.env.JWT_SECRET);
        } catch (err) {
            return res.status(401).json({ error: 'Invalid token' });
        }

        const jti = decoded.jti || decoded.jti === 0 ? decoded.jti : null;
        const expiresAt = decoded.exp ? new Date(decoded.exp * 1000) : null;

        // Ensure revoked_tokens table exists (best-effort)
        const hasTable = await knex.schema.hasTable('revoked_tokens');
        if (!hasTable) {
            await knex.schema.createTable('revoked_tokens', table => {
                table.increments('id').primary();
                table.string('jti').notNullable().unique();
                table.timestamp('revoked_at').defaultTo(knex.fn.now());
                table.timestamp('expires_at');
            });
        }

        if (jti) {
            await knex('revoked_tokens').insert({ jti, expires_at: expiresAt });
        } else {
            // If token had no jti, insert the raw token as a fallback (not ideal)
            await knex('revoked_tokens').insert({ jti: token, expires_at: expiresAt });
        }

        // Also, attempt to disconnect any sockets for this user by id/uuid if available
        try {
            const identifier = decoded.userId || decoded.uuid;
            if (identifier) {
                disconnectSocketsForUser(identifier);
            }
        } catch (e) {
            console.warn('Failed to disconnect sockets on logout:', e.message);
        }

        res.json({ ok: true });
    } catch (error) {
        console.error('Logout error:', error);
        res.status(500).json({ error: 'Failed to logout' });
    }
});


module.exports = router;
