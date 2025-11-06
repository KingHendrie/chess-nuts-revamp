$(function () {
    const socket = io(API_URL);
    let board = null;
    let game = null;
    let user = null;
    let game_uuid = null;
    let playerColor = null;

    // --- UI Elements ---
    const $loginView = $('#login-view');
    const $lobbyView = $('#lobby-view');
    const $gameView = $('#game-view');

    // --- Toastr Options ---
    toastr.options = {
        "closeButton": true,
        "positionClass": "toast-top-right",
        "preventDuplicates": true,
    };

    // --- Authentication ---
    $('#login-form').on('submit', async (e) => {
        e.preventDefault();
        const usernameOrEmail = $('#username').val();
        const password = $('#password').val();
        try {
            const response = await fetch(`${API_URL}/api/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ usernameOrEmail, password })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Login failed');
            handleAuthSuccess(data);
        } catch (err) {
            if (err instanceof TypeError) {
                toastr.error('Network error — cannot reach API server. Verify the API server is running.', 'Login Failed');
                console.error('Network error when calling login:', err);
            } else {
                toastr.error(err.message || 'Login failed', 'Login Failed');
            }
        }
    });

    function handleAuthSuccess(data) {
        user = data.user;
        // persist token and redirect to dashboard where the SPA will complete auth
        localStorage.setItem('token', data.token);
        toastr.success(`Welcome, ${user.username}! Redirecting to dashboard...`);
        setTimeout(() => { window.location.href = '/dashboard'; }, 400);
    }

    // --- Socket Listeners ---
    socket.on('auth:ok', (data) => {
        user = data.user;
        $loginView.hide();
        $lobbyView.show();
        $('#welcome-username').text(user.username);
        $('#user-elo').text(user.elo);
    });

    socket.on('auth:error', (data) => {
        toastr.error(data.message, 'Authentication Error');
        localStorage.removeItem('token');
    });

    socket.on('connect', () => {
        console.log("Connected to server");
        const token = localStorage.getItem('token');
        if (token) {
            // If we were in a game, try to resume it
            const ongoingGameId = sessionStorage.getItem('game_uuid');
            if (ongoingGameId) {
                socket.emit('reconnect:resume', { token, game_uuid: ongoingGameId });
            } else {
                socket.emit('authenticate', { token });
            }
        }
    });

    socket.on('matchmaking:queued', () => {
        toastr.info('In queue, waiting for an opponent...');
        $('#queue-status').text('In queue, waiting for an opponent...');
    });

    socket.on('matchmaking:match_found', (data) => {
        toastr.success(`Match found! You are playing as ${data.color}.`);
        game_uuid = data.game_uuid;
        playerColor = data.color;
        sessionStorage.setItem('game_uuid', game_uuid); // Store game_uuid in session storage

        $lobbyView.hide();
        $gameView.show();
        $('#opponent-username').text(data.opponent_info.username);
        $('#opponent-elo').text(data.opponent_info.elo);
        $('#player-color').text(playerColor);
        
        socket.emit('game:join', { game_uuid });
        
        const config = {
            draggable: true,
            position: 'start',
            orientation: playerColor,
            pieceTheme: function(piece) { return `/img/pieces/${piece}.svg`; },
            onDragStart: onDragStart,
            onDrop: onDrop,
            onSnapEnd: onSnapEnd
        };
        board = Chessboard('board', config);
    });

    socket.on('game:state', (data) => {
        if (board) {
            board.position(data.fen);
        }
        updateGameStatus(data.fen);
    });

    socket.on('game:move.approved', (data) => {
        if (board) {
            board.position(data.fen);
        }
        updateGameStatus(data.fen);
    });
    
    socket.on('game:move.rejected', (data) => {
        toastr.warning(`Move rejected: ${data.reason}`);
        console.warn(`Move rejected: ${data.reason}`);
    });

    socket.on('game:ended', (data) => {
        const eloChanges = data.elo_changes[user.uuid];
        const eloMessage = eloChanges ? ` (ELO: ${eloChanges.newElo} [${eloChanges.delta > 0 ? '+' : ''}${eloChanges.delta}])` : '';
        const statusText = `Game over! Result: ${data.result}. Winner: ${data.winner || 'None'}.${eloMessage}`;
        $('#game-status').text(statusText);
        toastr.info(statusText, "Game Over");
        
        // Update user's ELO in the UI if they are in the lobby
        if(eloChanges) {
            $('#user-elo').text(eloChanges.newElo);
        }

        sessionStorage.removeItem('game_uuid'); // Clean up session storage

        // Disable board
        const config = {
            draggable: false,
            position: board.position(),
            orientation: playerColor,
        };
        board = Chessboard('board', config);
    });

    socket.on('game:chat.message', (data) => {
        const { sender, text, ts } = data;
        const msgEl = $('<div>').text(`${new Date(ts).toLocaleTimeString()} - ${sender}: ${text}`);
    $('#chat-messages').append(msgEl);
    const cm = $('#chat-messages');
    if (cm.length && cm.get(0)) cm.scrollTop(cm.get(0).scrollHeight);
    });

    socket.on('game:opponent_disconnected', (data) => {
        const statusText = `Opponent disconnected. They have ${data.timeout_seconds_remaining} seconds to reconnect.`;
        $('#game-status').text(statusText);
        toastr.warning(statusText, "Opponent Disconnected");
    });

    socket.on('game:opponent_reconnected', () => {
        const statusText = 'Opponent reconnected. The game continues!';
        $('#game-status').text(statusText);
        toastr.success(statusText, "Opponent Reconnected");
    });


    // --- Game Logic ---
    function onDragStart(source, piece, position, orientation) {
        // do not pick up pieces if the game is over
        // or if it's not that side's turn
        if ((orientation === 'white' && piece.search(/^b/) !== -1) ||
            (orientation === 'black' && piece.search(/^w/) !== -1)) {
            return false;
        }
    }

    function onDrop(source, target) {
        // see if the move is legal
        socket.emit('game:move', { game_uuid, from: source, to: target });
    }

    // update the board position after the piece snap
    // for castling, en passant, pawn promotion
    function onSnapEnd() {
        // This is handled by server response now
    }
    
    function updateGameStatus(fen) {
        // Defensive: ensure chess.js is available
        if (typeof Chess !== 'function') {
            // Library not yet loaded; show minimal info from FEN
            const parts = (fen || '').split(' ');
            const turn = parts[1] || 'w';
            const moveColor = turn === 'w' ? 'White' : 'Black';
            $('#game-status').text(`${moveColor} to move (chess lib loading...)`);
            return;
        }

        let tempGame;
        try {
            tempGame = new Chess(fen);
        } catch (err) {
            console.warn('Failed to construct Chess from FEN', err);
            $('#game-status').text('Game status unavailable');
            return;
        }

        const moveColor = (typeof tempGame.turn === 'function' ? (tempGame.turn() === 'w' ? 'White' : 'Black') : ( (fen || '').split(' ')[1] === 'w' ? 'White' : 'Black' ));

        // Helper to safely call various possible API names
        const safeCall = (obj, names) => {
            for (let n of names) {
                if (typeof obj[n] === 'function') {
                    try { return obj[n](); } catch (e) { console.warn('safeCall failed', n, e); }
                }
            }
            return undefined;
        };

        const isCheckmate = safeCall(tempGame, ['isCheckmate', 'in_checkmate', 'is_checkmate', 'checkmate']);
        const isDraw = safeCall(tempGame, ['isDraw', 'in_draw', 'is_draw', 'draw', 'insufficient_material']);
        const isCheck = safeCall(tempGame, ['isCheck', 'in_check', 'is_check', 'inCheck']);

        let status = '';

        if (isCheckmate === true) {
            status = `Game over, ${moveColor} is in checkmate.`;
        } else if (isDraw === true) {
            status = 'Game over, draw.';
        } else {
            // Fallback: if moves() exists, treat no legal moves + inCheck as checkmate
            let moves = [];
            if (typeof tempGame.moves === 'function') {
                try { moves = tempGame.moves(); } catch (e) { moves = []; }
            }

            if ((moves && moves.length === 0) && (isCheck === true)) {
                status = `Game over, ${moveColor} is in checkmate.`;
            } else if ((moves && moves.length === 0)) {
                status = 'Game over, draw.';
            } else {
                status = `${moveColor} to move.`;
                if (isCheck === true) status += ` ${moveColor} is in check.`;
            }
        }

        $('#game-status').text(status);
    }

    // --- UI Event Handlers ---
    $('#find-match-btn').on('click', () => {
        socket.emit('lobby:join');
        $('#queue-status').text('Joining queue...');
    });

    // Dashboard button handlers
    $('#go-lobby').on('click', () => {
        // Navigate to dedicated play page
        window.location.href = '/play';
    });

    $('#play-ai').on('click', () => {
        toastr.info('Play vs Computer is coming soon — launching a local AI match is not yet wired.');
    });

    $('#create-private').on('click', () => {
        toastr.info('Private games coming soon — you will be able to invite friends by code.');
    });

    $('#view-leaderboard').on('click', () => {
        window.location.href = '/leaderboard';
    });

    $('#view-history').on('click', () => {
        window.location.href = '/history';
    });

    $('#logout').on('click', () => {
        console.log('Logout clicked');
        const token = localStorage.getItem('token');
        if (token) {
            fetch(`${API_URL}/api/auth/logout`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            }).then(res => {
                if (!res.ok) console.warn('Logout responded with', res.status);
            }).catch(err => console.warn('Logout request failed:', err));
        } else {
            console.log('No token present in localStorage');
        }
        localStorage.removeItem('token');
        toastr.success('Logged out');
        setTimeout(() => { window.location.href = '/'; }, 300);
    });

    $('#chat-form').on('submit', (e) => {
        e.preventDefault();
        const text = $('#chat-input').val();
        if (text) {
            socket.emit('chat:message', { game_uuid, text });
            $('#chat-input').val('');
        }
    });

    // Add chess.js for client-side status checking
    const chessScript = document.createElement('script');
    chessScript.src = "https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.2/chess.js";
    document.body.appendChild(chessScript);
});
