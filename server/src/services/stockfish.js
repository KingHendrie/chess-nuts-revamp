const { spawn } = require('child_process');

function newEngine(stockfishPath) {
  if (!stockfishPath) {
      console.warn("STOCKFISH_PATH not set, Stockfish engine disabled.");
      return null;
  }
  const engine = spawn(stockfishPath);
  engine.stdout.setEncoding('utf8');
  engine.stdin.setDefaultEncoding('utf8');

  function send(cmd) {
    engine.stdin.write(cmd + '\n');
  }

  engine.on('error', (err) => console.error('Stockfish error', err));

  return {
    engine,
    send,
    onLine: (handler) => {
      engine.stdout.on('data', (data) => {
        // split lines
        data.split('\n').forEach((line) => {
          if (line.trim()) handler(line.trim());
        });
      });
    },
    quit: () => send('quit')
  };
}

module.exports = { newEngine };
