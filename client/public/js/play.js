(function () {
    const socket = io(API_URL);
    let board = null;
    let game_uuid = null;
    let playerColor = null;
    let user = null;

    toastr.options = { closeButton: true, positionClass: 'toast-top-right' };

    // Auth and connect
    socket.on('connect', () => {
        const token = localStorage.getItem('token');
        if (!token) {
            window.location.href = '/';
            return;
        }
        socket.emit('authenticate', { token });
    });

    socket.on('auth:ok', (data) => {
        user = data.user;
        $('#welcome-username').text(user.username);
        $('#user-elo').text(user.elo);
    });

    socket.on('auth:error', () => {
        localStorage.removeItem('token');
        window.location.href = '/';
    });

    // Matchmaking
    $('#find-match-btn').on('click', () => {
        socket.emit('lobby:join');
        $('#queue-status').text('Joining queue...');
        $('#find-match-btn').hide();
        $('#leave-queue-btn').show();
    });

    $('#leave-queue-btn').on('click', () => {
        socket.emit('lobby:leave');
        $('#queue-status').text('');
        $('#find-match-btn').show();
        $('#leave-queue-btn').hide();
    });

    socket.on('matchmaking:queued', () => {
        toastr.info('In queue, waiting for an opponent...');
        $('#queue-status').text('In queue, waiting for an opponent...');
    });

    socket.on('matchmaking:match_found', (data) => {
        toastr.success(`Match found! You are playing as ${data.color}.`);
        game_uuid = data.game_uuid;
        playerColor = data.color;
        sessionStorage.setItem('game_uuid', game_uuid);

        $('#queue-status').text('');
        $('#find-match-btn').hide();
        $('#leave-queue-btn').hide();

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
        if (board) board.position(data.fen);
        updateGameStatus(data.fen);
    });

    socket.on('game:move.approved', (data) => {
        if (board) board.position(data.fen);
        updateGameStatus(data.fen);
    });

    socket.on('game:move.rejected', (data) => {
        toastr.warning(`Move rejected: ${data.reason}`);
    });

    socket.on('game:ended', (data) => {
        const eloChanges = data.elo_changes && user ? data.elo_changes[user.uuid] : null;
        const eloMessage = eloChanges ? ` (ELO: ${eloChanges.newElo} [${eloChanges.delta > 0 ? '+' : ''}${eloChanges.delta}])` : '';
        const statusText = `Game over! Result: ${data.result}. Winner: ${data.winner || 'None'}.${eloMessage}`;
        $('#game-status').text(statusText);
        toastr.info(statusText, 'Game Over');
        sessionStorage.removeItem('game_uuid');
        // disable board
        if (board) {
            board = Chessboard('board', { draggable: false, position: board.position(), orientation: playerColor });
        }
    });

    // Chat
    $('#chat-form').on('submit', (e) => {
        e.preventDefault();
        const text = $('#chat-input').val();
        if (text && game_uuid) {
            socket.emit('chat:message', { game_uuid, text });
            $('#chat-input').val('');
        }
    });

    socket.on('game:chat.message', (data) => {
        const { sender, text, ts, system } = data;
        const time = new Date(ts).toLocaleTimeString();
        const msgEl = $('<div>');
        if (system) {
            msgEl.addClass('server-message');
            msgEl.text(`${time} - ${text}`);
        } else {
            msgEl.text(`${time} - ${sender}: ${text}`);
        }
    $('#chat-messages').append(msgEl);
    const cm = $('#chat-messages');
    if (cm.length && cm.get(0)) cm.scrollTop(cm.get(0).scrollHeight);
    });

    socket.on('game:opponent_disconnected', (data) => {
        const secs = data && data.timeout_seconds_remaining ? data.timeout_seconds_remaining : 0;
        const time = new Date().toLocaleTimeString();
        const msgEl = $('<div>').addClass('server-message').text(`${time} - Opponent disconnected. Waiting ${Math.round(secs)} seconds to reconnect...`);
    $('#chat-messages').append(msgEl);
    const cm2 = $('#chat-messages');
    if (cm2.length && cm2.get(0)) cm2.scrollTop(cm2.get(0).scrollHeight);
    });

    // Forfeit button
    $('#forfeit-btn').on('click', () => {
        if (!game_uuid) return toastr.warning('Not currently in a game');
        if (!confirm('Are you sure you want to forfeit the game? This will immediately end the game.')) return;
        socket.emit('game:forfeit', { game_uuid });
    });

    // Notify server if the user navigates away - treat as immediate leave/forfeit
    window.addEventListener('beforeunload', function (e) {
        try {
            const token = localStorage.getItem('token');
            if (game_uuid) {
                // Use sendBeacon if available for reliability
                try {
                    // First try socket emit (best-effort)
                    socket.emit('game:left', { game_uuid });
                } catch (err) {}

                try {
                    if (navigator && typeof navigator.sendBeacon === 'function') {
                        const payload = JSON.stringify({ token: token, game_uuid });
                        const blob = new Blob([payload], { type: 'application/json' });
                        navigator.sendBeacon(`${API_URL}/api/games/leave`, blob);
                    } else {
                        // fallback: synchronous XHR (not ideal) — skip to avoid blocking
                    }
                } catch (err) { console.warn('sendBeacon failed', err); }
            }
        } catch (err) {}
    });

    // Game move handlers (used by chessboard)
    function onDragStart(source, piece, position, orientation) {
        if ((orientation === 'white' && piece.search(/^b/) !== -1) || (orientation === 'black' && piece.search(/^w/) !== -1)) {
            return false;
        }
    }

    function onDrop(source, target) {
        if (!game_uuid) return;
        socket.emit('game:move', { game_uuid, from: source, to: target });
    }

    function onSnapEnd() { }

    // Copy of updateGameStatus (robust)
    function updateGameStatus(fen) {
        if (typeof Chess !== 'function') {
            const parts = (fen || '').split(' ');
            const turn = parts[1] || 'w';
            const moveColor = turn === 'w' ? 'White' : 'Black';
            $('#game-status').text(`${moveColor} to move (chess lib loading...)`);
            return;
        }
        let tempGame;
        try { tempGame = new Chess(fen); } catch (err) { $('#game-status').text('Game status unavailable'); return; }
        const moveColor = (typeof tempGame.turn === 'function' ? (tempGame.turn() === 'w' ? 'White' : 'Black') : ((fen || '').split(' ')[1] === 'w' ? 'White' : 'Black'));
        const safeCall = (obj, names) => { for (let n of names) { if (typeof obj[n] === 'function') { try { return obj[n](); } catch (e) { } } } return undefined; };
        const isCheckmate = safeCall(tempGame, ['isCheckmate', 'in_checkmate', 'is_checkmate', 'checkmate']);
        const isDraw = safeCall(tempGame, ['isDraw', 'in_draw', 'is_draw', 'draw', 'insufficient_material']);
        const isCheck = safeCall(tempGame, ['isCheck', 'in_check', 'is_check', 'inCheck']);
        let status = '';
        if (isCheckmate === true) { status = `Game over, ${moveColor} is in checkmate.`; }
        else if (isDraw === true) { status = 'Game over, draw.'; }
        else {
            let moves = [];
            if (typeof tempGame.moves === 'function') { try { moves = tempGame.moves(); } catch (e) { moves = []; } }
            if ((moves && moves.length === 0) && (isCheck === true)) { status = `Game over, ${moveColor} is in checkmate.`; }
            else if ((moves && moves.length === 0)) { status = 'Game over, draw.'; }
            else { status = `${moveColor} to move.`; if (isCheck === true) status += ` ${moveColor} is in check.`; }
        }
        $('#game-status').text(status);
    }

})();
