const { Chess } = require('chess.js');

function handleMove(gameState, from, to, promotion) {
  const chess = new Chess(gameState.fen); // load current FEN
  const move = chess.move({ from, to, promotion });
  if (!move) return { ok: false, reason: 'illegal' };
  // update state: fen, pgn, moves
  return { ok: true, fen: chess.fen(), san: move.san, pgn: chess.pgn() };
}

module.exports = {
    handleMove
}
