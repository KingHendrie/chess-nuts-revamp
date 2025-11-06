function expectedScore(rA, rB) {
  return 1 / (1 + Math.pow(10, (rB - rA) / 400));
}

function kFactor(elo) {
  if (elo >= 2400) return 16;
  return 32;
}

/**
 * result: 1 = A wins, 0.5 = draw, 0 = A loses
 */
function updateElo(rA, rB, result) {
  const expectedA = expectedScore(rA, rB);
  const expectedB = expectedScore(rB, rA);
  const kA = kFactor(rA);
  const kB = kFactor(rB);

  const newA = Math.round(rA + kA * (result - expectedA));
  const scoreB = 1 - result;
  const newB = Math.round(rB + kB * (scoreB - expectedB));

  return { newA, newB, deltaA: newA - rA, deltaB: newB - rB };
}
module.exports = { updateElo };
