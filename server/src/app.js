const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '../../.env')});

const app = express();
// Enhance console output: prefix timestamps and levels so every console.* call is visible
const logger = require('./utils/logger');
const _origConsole = { log: console.log, warn: console.warn, error: console.error };
console.log = (...args) => { _origConsole.log(new Date().toISOString(), '[INFO]', ...args); };
console.warn = (...args) => { _origConsole.warn(new Date().toISOString(), '[WARN]', ...args); };
console.error = (...args) => { _origConsole.error(new Date().toISOString(), '[ERROR]', ...args); };
const server = http.createServer(app);
const io = socketIo(server, {
    cors: {
        origin: "*",
    }
});

const PORT = process.env.PORT || 4000;

// Import API routes
const authRoutes = require('./routes/auth');
const usersRoutes = require('./routes/users');
const gamesRoutes = require('./routes/games');
const leaderboardRoutes = require('./routes/leaderboard');

const { initSocket, getActiveGames } = require('./socket');

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.json());

// Simple CORS middleware to allow the client (separate origin) to call the API
app.use((req, res, next) => {
    const origin = process.env.CLIENT_ORIGIN || `http://localhost:${process.env.CLIENT_PORT || 3000}`;
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    // Handle preflight
    if (req.method === 'OPTIONS') return res.sendStatus(200);
    next();
});

// Request logging middleware
app.use((req, res, next) => {
    try {
        logger.info(`${req.method} ${req.originalUrl} - ${req.ip}`);
    } catch (e) {
        console.log('Failed to log request', e.message);
    }
    next();
});

// Health check endpoint for quick reachability tests
app.get('/health', (req, res) => {
    res.json({ ok: true, uptime: process.uptime() });
});

// Serve static files from the 'client' directory
// app.use(express.static(path.join(__dirname, '../../client')));

app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/games', gamesRoutes);
app.use('/api/leaderboard', leaderboardRoutes);

// Root route for admin dashboard
app.get('/', (req, res) => {
    const activeGamesMap = getActiveGames();
    const games = Array.from(activeGamesMap.values()).map(g => ({
        id: g.id,
        players: g.players ? [g.players.white, g.players.black].map(p => p ? { username: p.username, elo: p.elo } : null) : [],
        status: g.chess ? g.chess.fen() : 'N/A',
        isPrivate: g.isPrivate,
    }));
    res.render('index', { games, port: PORT });
});


// Initialize socket handling with the Socket.IO instance
initSocket(io);

// Robust server start: try the configured port, and if it's in use, try the next few ports
function tryListen(startPort, maxAttempts = 5) {
    let attempt = 0;

    const tryPort = () => {
        const p = startPort + attempt;
        server.listen(p, () => {
            logger.info(`Server listening on port ${p}`);
            // Update exported/used PORT value so templates and logs reflect actual port
            process.env.PORT = String(p);
        });

        server.once('error', (err) => {
            if (err && err.code === 'EADDRINUSE') {
                logger.warn(`Port ${p} is already in use. Trying next port...`);
                attempt += 1;
                if (attempt < maxAttempts) {
                    // remove the error listener and try next port
                    server.removeAllListeners('error');
                    tryPort();
                    return;
                }
                logger.error(`All ${maxAttempts} attempts failed. Could not bind to ports ${startPort}-${startPort + maxAttempts - 1}.`);
                logger.error(`If this is unexpected, run \`netstat -ano | findstr "${startPort}"\` to find the PID and kill it, or change PORT in .env.`);
                process.exit(1);
            }
            // Unknown error -> rethrow so uncaughtException handler will catch it
            throw err;
        });
    };

    tryPort();
}

// Start server, trying PORT .. PORT+4 by default
tryListen(Number(PORT), 5);

// Global error handlers so logs are always printed
process.on('uncaughtException', (err) => {
    logger.error(`Uncaught Exception: ${err && err.stack ? err.stack : err}`);
    process.exit(1);
});

process.on('unhandledRejection', (reason) => {
    logger.error(`Unhandled Rejection: ${reason}`);
});

