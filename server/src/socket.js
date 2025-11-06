const jwt = require('jsonwebtoken');
const knex = require('./db/knex');
const { Chess } = require('chess.js');
const { v4: uuidv4 } = require('uuid');
const matchmaking = require('./services/matchmaking');
const eloService = require('./services/elo');
const logger = require('./utils/logger');

const activeGames = new Map(); // Stores game state { chess, players, etc. }
const disconnectedPlayers = new Map(); // Stores timers for disconnected players
let connectedUsers = []; // For admin dashboard
let ioInstance = null; // Socket.IO instance (set in initSocket)

// Helper to tolerate different chess.js versions / method names
function safeCall(obj, names) {
    for (const n of names) {
        if (!obj) continue;
        const fn = obj[n];
        if (typeof fn === 'function') {
            try { return fn.call(obj); } catch (e) { /* ignore */ }
        }
    }
    return undefined;
}

function chessIsGameOver(chess) {
    const val = safeCall(chess, ['isGameOver', 'game_over', 'is_game_over', 'gameOver']);
    if (typeof val === 'boolean') return val;
    // fallback: no legal moves implies game over
    try {
        const moves = (typeof chess.moves === 'function') ? chess.moves() : [];
        if (Array.isArray(moves) && moves.length === 0) return true;
    } catch (e) {}
    return false;
}

function chessIsCheckmate(chess) {
    const val = safeCall(chess, ['isCheckmate', 'in_checkmate', 'is_checkmate', 'checkmate']);
    if (typeof val === 'boolean') return val;
    return false;
}

function chessTurn(chess, fen) {
    const val = safeCall(chess, ['turn', 'getTurn']);
    if (typeof val === 'string') return val;
    // fallback: parse FEN
    try {
        const parts = (fen || '').split(' ');
        return parts[1] || 'w';
    } catch (e) { return 'w'; }
}

function getAdminStats() {
    const activeGamesForAdmin = [];
    for (const [gameId, game] of activeGames.entries()) {
        if (game.players.white && game.players.black) { // Ensure players are set
             activeGamesForAdmin.push({
                gameId,
                players: {
                    white: { username: game.players.white.username },
                    black: { username: game.players.black.username },
                }
            });
        }
    }
    return {
        connectedUsers: connectedUsers.map(u => ({ username: u.username, socketId: u.socketId })),
        activeGames: activeGamesForAdmin,
    };
}

async function handleForfeit(game_uuid, forfeitingUserId) {
    const game = activeGames.get(game_uuid);
    if (!game) return;
    emitAdminLog(`Processing forfeit for user ${forfeitingUserId} in game ${game_uuid}`);

    const winner = game.players.white.id === forfeitingUserId ? game.players.black : game.players.white;
    const loser = game.players.white.id === forfeitingUserId ? game.players.white : game.players.black;
    const result = winner.id === game.players.white.id ? 'white' : 'black';

    const scoreA = winner.id === game.players.white.id ? 1 : 0; // White is player A
    const { newA, newB, deltaA, deltaB } = eloService.updateElo(game.players.white.elo, game.players.black.elo, scoreA);

    try {
        await knex.transaction(async trx => {
            await trx('games')
                .where({ id: game.dbGameId })
                .update({
                    result: 'forfeit',
                    finished_at: knex.fn.now(),
                    moves_pgn: game.chess.pgn(),
                });

            await trx('users').where({ id: winner.id }).update({ elo: winner.id === game.players.white.id ? newA : newB, wins: knex.raw('wins + 1') });
            await trx('users').where({ id: loser.id }).update({ elo: loser.id === game.players.white.id ? newA : newB, losses: knex.raw('losses + 1') });

            await trx('elo_history').insert([
                { user_id: game.players.white.id, delta: deltaA, opponent_id: game.players.black.id, new_elo: newA, old_elo: game.players.white.elo, game_id: game.dbGameId },
                { user_id: game.players.black.id, delta: deltaB, opponent_id: game.players.white.id, new_elo: newB, old_elo: game.players.black.elo, game_id: game.dbGameId },
            ]);
        });

        // Announce the forfeit in chat as a server/system message
        try {
            ioInstance.to(game_uuid).emit('game:chat.message', {
                sender: 'Server',
                text: `${winner.username} wins by forfeit.`,
                ts: new Date(),
                system: true
            });
        } catch (e) {
            logger.warn('Failed to emit server chat for forfeit: ' + (e && e.message ? e.message : e));
        }

        ioInstance.to(game_uuid).emit('game:ended', {
            result: 'forfeit',
            winner: result,
            elo_changes: {
                [game.players.white.uuid]: { newElo: newA, delta: deltaA },
                [game.players.black.uuid]: { newElo: newB, delta: deltaB },
            }
        });

    } catch (error) {
        logger.error(`Failed to process forfeit: ${error && error.stack ? error.stack : error}`);
    }

    activeGames.delete(game_uuid);
    disconnectedPlayers.delete(game_uuid);
}

function emitAdminLog(message, level = 'info') {
    try {
        const ts = new Date().toISOString();
        if (level === 'error') logger.error(`${ts} - ${message}`);
        else if (level === 'warn') logger.warn(`${ts} - ${message}`);
        else logger.info(`${ts} - ${message}`);

        if (ioInstance) {
            // emit both 'ts' and 'timestamp' for compatibility with different admin clients
            ioInstance.emit('admin:log', { ts, timestamp: ts, level, message });
        }
    } catch (e) {
        // fallback
        logger.warn('emitAdminLog error: ' + (e && e.message ? e.message : e));
    }
}

function getActiveGames() {
    return activeGames;
}

/**
 * Disconnect any active sockets for a user by id or uuid.
 * identifier may be a numeric user id or a uuid string.
 */
function disconnectSocketsForUser(identifier) {
    if (!ioInstance) return;
    const toDisconnect = connectedUsers.filter(u => u.id === identifier || u.uuid === identifier);
    for (const usr of toDisconnect) {
        try {
            const sock = ioInstance.sockets.sockets.get(usr.socketId);
            if (sock) {
                // notify the client optionally
                try { sock.emit('session:revoked', { message: 'Your session was signed out' }); } catch(e){}
                sock.disconnect(true);
            }
        } catch (e) {
            console.warn('Failed to disconnect socket for user', usr, e.message);
        }
        // remove from connectedUsers list
        connectedUsers = connectedUsers.filter(u => u.socketId !== usr.socketId);
    }
}

function initSocket(io) {
    // store the io instance for use throughout this module
    ioInstance = io;

    // Admin dashboard update interval
    setInterval(() => {
        ioInstance.emit('admin:update', getAdminStats());
    }, 2000);

    ioInstance.on('connection', (socket) => {
        emitAdminLog(`a user connected: ${socket.id}`);
        let user = null; // To store authenticated user info

        // Log incoming and outgoing socket events for debugging
        try {
            socket.onAny((event, ...args) => {
                // Avoid logging server-originated admin events to prevent feedback loops
                if (typeof event === 'string' && (event.startsWith('admin:') || event === 'session:revoked')) return;
                const payload = JSON.stringify(args).slice(0,200);
                emitAdminLog(`socket ${socket.id} <= ${event} ${payload}`);
            });
            if (typeof socket.onAnyOutgoing === 'function') {
                socket.onAnyOutgoing((event, ...args) => {
                    if (typeof event === 'string' && (event.startsWith('admin:') || event === 'session:revoked')) return;
                    const payload = JSON.stringify(args).slice(0,200);
                    emitAdminLog(`socket ${socket.id} => ${event} ${payload}`);
                });
            }
        } catch (e) {
            logger.warn('Failed to attach socket any handlers: ' + (e && e.message ? e.message : e));
        }

        // Authenticate user
        socket.on('authenticate', async ({ token }) => {
            if (!token) {
                return socket.emit('auth:error', { message: 'Authentication token not provided' });
            }
            try {
                const decoded = jwt.verify(token, process.env.JWT_SECRET);
                // check if token was revoked
                try {
                    const hasTable = await knex.schema.hasTable('revoked_tokens');
                    if (hasTable) {
                        const revoked = await knex('revoked_tokens').where({ jti: decoded.jti }).first();
                        if (revoked) return socket.emit('auth:error', { message: 'Token has been revoked' });
                    }
                } catch (e) {
                    // ignore DB schema errors — best-effort
                }
                user = await knex('users').where({ id: decoded.userId }).first();
                if (!user) {
                    return socket.emit('auth:error', { message: 'User not found' });
                }
                user.socketId = socket.id; // Add socketId to user object
                connectedUsers.push(user);
                socket.emit('auth:ok', { user: { uuid: user.uuid, username: user.username, elo: user.elo } });
                emitAdminLog(`User ${user.username} authenticated with socket ${socket.id}`);
            } catch (error) {
                socket.emit('auth:error', { message: 'Invalid token' });
                logger.warn(`Socket auth error: ${error && error.message ? error.message : error}`);
            }
        });

        // Matchmaking
        socket.on('lobby:join', () => {
            if (!user) return socket.emit('auth:error', { message: 'Please authenticate first.' });
            
            matchmaking.addToQueue({ ...user, socketId: socket.id });
            socket.emit('matchmaking:queued');

            const opponent = matchmaking.findMatch(user);
            if (opponent) {
                const gameId = uuidv4();
                const players = Math.random() > 0.5 ? { white: user, black: opponent } : { white: opponent, black: user };

                const chess = new Chess();
                const gameObj = { chess, players };
                activeGames.set(gameId, gameObj);

                // Persist a games row so we can update it later (store dbGameId on the in-memory game)
                (async () => {
                    try {
                        const [insertedId] = await knex('games').insert({ uuid: gameId, white_user_id: players.white.id, black_user_id: players.black.id, started_at: knex.fn.now() });
                        gameObj.dbGameId = insertedId;
                        emitAdminLog(`Persisted game ${gameId} as DB id ${insertedId}`);
                    } catch (e) {
                        emitAdminLog(`Failed to persist game ${gameId}: ${e && e.message ? e.message : e}`,'warn');
                    }
                })();

                // Notify both players
                ioInstance.to(players.white.socketId).emit('matchmaking:match_found', {
                    game_uuid: gameId,
                    color: 'white',
                    opponent_info: { username: players.black.username, elo: players.black.elo }
                });
                ioInstance.to(players.black.socketId).emit('matchmaking:match_found', {
                    game_uuid: gameId,
                    color: 'black',
                    opponent_info: { username: players.white.username, elo: players.white.elo }
                });
                emitAdminLog(`Match created ${gameId} between ${players.white.username} and ${players.black.username}`);
            }
        });

        socket.on('lobby:leave', () => {
            if (user) matchmaking.removeFromQueue(user);
        });

        // Game flow
        socket.on('game:join', ({ game_uuid }) => {
            if (!user) return socket.emit('auth:error', { message: 'Please authenticate first.' });
            
            const game = activeGames.get(game_uuid);
            if (game) {
                // Associate socket id with the player in the game object for this session
                if (game.players.white.id === user.id) game.players.white.socketId = socket.id;
                if (game.players.black.id === user.id) game.players.black.socketId = socket.id;

                socket.join(game_uuid);
                socket.emit('game:state', {
                    game_uuid,
                    fen: game.chess.fen(),
                    pgn: game.chess.pgn(),
                    turn: game.chess.turn(),
                });

                // Announce join to the room as a system message so chat shows who connected
                try {
                    ioInstance.to(game_uuid).emit('game:chat.message', {
                        sender: 'Server',
                        text: `${user.username} has joined the game.`,
                        ts: new Date(),
                        system: true
                    });
                } catch (e) {
                    logger.warn('Failed to emit join chat message: ' + (e && e.message ? e.message : e));
                }
            }
        });

        // Forfeit requested explicitly by client
        socket.on('game:forfeit', ({ game_uuid }) => {
            if (!user) return;
            const game = activeGames.get(game_uuid);
            if (!game) return;
            // Only allow a player in that game to forfeit
            if (game.players.white.id !== user.id && game.players.black.id !== user.id) return;
            handleForfeit(game_uuid, user.id);
        });

        // Client navigated away or signaled leaving the game
        socket.on('game:left', ({ game_uuid }) => {
            if (!user) return;
            const game = activeGames.get(game_uuid);
            if (!game) return;
            // Treat immediate navigation away as a forfeit (opponent wins)
            if (game.players.white.id !== user.id && game.players.black.id !== user.id) return;
            handleForfeit(game_uuid, user.id);
        });

        socket.on('game:move', ({ game_uuid, from, to, promotion }) => {
            if (!user) return;
            const game = activeGames.get(game_uuid);
            if (!game) return;

            const playerColor = game.players.white.id === user.id ? 'w' : 'b';
            if (game.chess.turn() !== playerColor) {
                return socket.emit('game:move.rejected', { reason: 'Not your turn' });
            }

            let move;
            try {
                move = (typeof game.chess.move === 'function') ? game.chess.move({ from, to, promotion }) : null;
            } catch (err) {
                logger.warn('chess.move threw error: ' + (err && err.message ? err.message : err));
                move = null;
            }

            if (!move) {
                return socket.emit('game:move.rejected', { reason: 'Illegal move' });
            }

            try {
                const fen = (typeof game.chess.fen === 'function') ? game.chess.fen() : undefined;
                const pgn = (typeof game.chess.pgn === 'function') ? game.chess.pgn() : undefined;
                const turn = chessTurn(game.chess, fen);

                ioInstance.to(game_uuid).emit('game:move.approved', { move, fen, pgn });
                ioInstance.to(game_uuid).emit('game:state', { fen, turn });

                if (chessIsGameOver(game.chess)) {
                    let result = 'draw';
                    if (chessIsCheckmate(game.chess)) {
                        result = (chessTurn(game.chess, fen) === 'b') ? 'white' : 'black';
                    }

                    // Persist game result and update ELO in DB
                    (async () => {
                        try {
                            const whiteElo = game.players.white.elo || 1200;
                            const blackElo = game.players.black.elo || 1200;
                            const scoreA = result === 'white' ? 1 : (result === 'draw' ? 0.5 : 0);
                            const { newA, newB, deltaA, deltaB } = eloService.updateElo(whiteElo, blackElo, scoreA);

                            await knex.transaction(async trx => {
                                if (game.dbGameId) {
                                    await trx('games').where({ id: game.dbGameId }).update({ result: result === 'draw' ? 'draw' : result, finished_at: knex.fn.now(), moves_pgn: pgn });
                                }

                                await trx('users').where({ id: game.players.white.id }).update({ elo: newA, wins: knex.raw(result === 'white' ? 'wins + 1' : 'wins'), losses: knex.raw(result === 'black' ? 'losses + 1' : 'losses') });
                                await trx('users').where({ id: game.players.black.id }).update({ elo: newB, wins: knex.raw(result === 'black' ? 'wins + 1' : 'wins'), losses: knex.raw(result === 'white' ? 'losses + 1' : 'losses') });

                                await trx('elo_history').insert([
                                    { user_id: game.players.white.id, delta: deltaA, opponent_id: game.players.black.id, new_elo: newA, old_elo: whiteElo, game_id: game.dbGameId },
                                    { user_id: game.players.black.id, delta: deltaB, opponent_id: game.players.white.id, new_elo: newB, old_elo: blackElo, game_id: game.dbGameId },
                                ]);
                            });

                            ioInstance.to(game_uuid).emit('game:ended', { result, winner: result !== 'draw' ? result : null, elo_changes: {
                                [game.players.white.uuid]: { newElo: newA, delta: deltaA },
                                [game.players.black.uuid]: { newElo: newB, delta: deltaB }
                            }});

                        } catch (dbErr) {
                            logger.error('Failed to persist game result: ' + (dbErr && dbErr.stack ? dbErr.stack : dbErr));
                            // still emit ended event
                            ioInstance.to(game_uuid).emit('game:ended', { result, winner: result !== 'draw' ? result : null });
                        } finally {
                            activeGames.delete(game_uuid);
                        }
                    })();
                }
            } catch (err) {
                logger.error('Error while processing move notifications: ' + (err && err.stack ? err.stack : err));
            }
        });
        
        // Chat
        socket.on('chat:message', ({ game_uuid, text }) => {
            if (!user) return;
            ioInstance.to(game_uuid).emit('game:chat.message', { sender: user.username, text, ts: new Date() });
        });

        socket.on('reconnect:resume', async ({ token, game_uuid }) => {
            if (!token || !game_uuid) return;

            const disconnectInfo = disconnectedPlayers.get(game_uuid);
            if (!disconnectInfo) return; // No pending reconnect for this game

            try {
                const decoded = jwt.verify(token, process.env.JWT_SECRET);
                if (decoded.userId !== disconnectInfo.disconnectedUser.id) {
                    return; // Wrong user trying to reconnect
                }

                // Re-authenticate the user for this new socket
                user = await knex('users').where({ id: decoded.userId }).first();
                if (!user) return;

                emitAdminLog(`User ${user.username} reconnected to game ${game_uuid}`);

                // Clear the forfeit timer
                clearTimeout(disconnectInfo.timer);
                disconnectedPlayers.delete(game_uuid);

                // Re-join the socket to the game room
                socket.join(game_uuid);
                
                // Update socketId in the active game
                const game = activeGames.get(game_uuid);
                if (game.players.white.id === user.id) game.players.white.socketId = socket.id;
                if (game.players.black.id === user.id) game.players.black.socketId = socket.id;


                // Notify opponent
                ioInstance.to(game_uuid).emit('game:opponent_reconnected');

                // Send current state to the reconnected player
                socket.emit('auth:ok', { user: { uuid: user.uuid, username: user.username, elo: user.elo } });
                socket.emit('matchmaking:match_found', {
                    game_uuid: game_uuid,
                    color: game.players.white.id === user.id ? 'white' : 'black',
                    opponent_info: { 
                        username: disconnectInfo.opponent.username, 
                        elo: disconnectInfo.opponent.elo 
                    }
                });
                setTimeout(() => {
                     socket.emit('game:state', {
                        game_uuid,
                        fen: game.chess.fen(),
                        pgn: game.chess.pgn(),
                        turn: game.chess.turn(),
                    });
                }, 200); // Small delay to ensure client is ready

            } catch (error) {
                logger.error(`Reconnect error: ${error && error.stack ? error.stack : error}`);
            }
        });

        socket.on('disconnect', () => {
            emitAdminLog(`user disconnected: ${socket.id}`);
            if (user) {
                // Remove from admin list
                connectedUsers = connectedUsers.filter(u => u.socketId !== socket.id);

                matchmaking.removeFromQueue(user);
                
                // Find if the user was in a game
                let gameToLeave = null;
                let gameIdToLeave = null;
                for (const [gameId, game] of activeGames.entries()) {
                    if (game.players.white.socketId === socket.id || game.players.black.socketId === socket.id) {
                        gameToLeave = game;
                        gameIdToLeave = gameId;
                        break;
                    }
                }

                if (gameToLeave) {
                    const opponent = gameToLeave.players.white.socketId === socket.id ? gameToLeave.players.black : gameToLeave.players.white;
                    const disconnectedUser = gameToLeave.players.white.socketId === socket.id ? gameToLeave.players.white : gameToLeave.players.black;
                    
                    // Check if opponent is still connected
                    if (ioInstance.sockets.sockets.get(opponent.socketId)) {
                        const gracePeriod = (process.env.GRACE_PERIOD_SECONDS || 120) * 1000;

                        ioInstance.to(opponent.socketId).emit('game:opponent_disconnected', { timeout_seconds_remaining: gracePeriod / 1000 });

                        // Also post a server message into the chat so it's visible immediately
                        try {
                            // Emit to the room (useful if other listeners are in room)
                            ioInstance.to(gameIdToLeave).emit('game:chat.message', {
                                sender: 'Server',
                                text: `${disconnectedUser.username} has disconnected. Waiting ${gracePeriod/1000} seconds for reconnect...`,
                                ts: new Date(),
                                system: true
                            });
                            // Also emit directly to the opponent's socket (more reliable for immediate notification)
                            if (opponent && opponent.socketId) {
                                ioInstance.to(opponent.socketId).emit('game:chat.message', {
                                    sender: 'Server',
                                    text: `${disconnectedUser.username} has disconnected. Waiting ${gracePeriod/1000} seconds for reconnect...`,
                                    ts: new Date(),
                                    system: true
                                });
                            }
                        } catch (e) {
                            logger.warn('Failed to emit disconnect chat message: ' + (e && e.message ? e.message : e));
                        }

                        const timer = setTimeout(() => {
                            handleForfeit(gameIdToLeave, disconnectedUser.id);
                            emitAdminLog(`User ${disconnectedUser.username} disconnected from game ${gameIdToLeave}. Grace period started.`);
                        }, gracePeriod);

                        disconnectedPlayers.set(gameIdToLeave, { disconnectedUser, opponent, timer });
                        console.log(`User ${disconnectedUser.username} disconnected from game ${gameIdToLeave}. Grace period started.`);
                    } else {
                        // Both players disconnected, just clean up
                        activeGames.delete(gameIdToLeave);
                        emitAdminLog(`Both players disconnected from game ${gameIdToLeave}. Game removed.`);
                    }
                }
            }
        });
    });
}

module.exports = { initSocket, getActiveGames, disconnectSocketsForUser, handleForfeit };