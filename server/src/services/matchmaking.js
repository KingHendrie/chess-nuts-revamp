// This is a placeholder for the matchmaking logic.
// A real implementation would use a queue and ELO-based pairing.

const queue = [];

function findMatch(player) {
    // Simple matchmaking: find anyone else in the queue
    const opponentIndex = queue.findIndex(p => p.uuid !== player.uuid);
    if (opponentIndex !== -1) {
        const opponent = queue.splice(opponentIndex, 1)[0];
        // Remove the current player as well
        const playerIndex = queue.findIndex(p => p.uuid === player.uuid);
        if(playerIndex !== -1) queue.splice(playerIndex, 1);
        return opponent;
    }
    return null;
}

function addToQueue(player) {
    if (!queue.some(p => p.uuid === player.uuid)) {
        queue.push(player);
    }
}

function removeFromQueue(player) {
    const index = queue.findIndex(p => p.uuid === player.uuid);
    if (index !== -1) {
        queue.splice(index, 1);
    }
}

module.exports = {
    findMatch,
    addToQueue,
    removeFromQueue
};
