// Stockfish Web Worker
// Runs Stockfish WASM in a separate thread to avoid blocking the main thread

// TypeScript-like type definitions (as comments for documentation)
/**
 * @typedef {Object} StockfishMessage
 * @property {'init' | 'analyze' | 'stop' | 'terminate'} type
 * @property {Object} [payload]
 * @property {string} [payload.fen]
 * @property {number} [payload.depth]
 * @property {number} [payload.multipv]
 * @property {number} [id]
 */

/**
 * @typedef {Object} AnalysisResult
 * @property {number} id
 * @property {string | null} bestMove
 * @property {number | null} evaluation - centipawns
 * @property {number | null} mate - mate in N
 * @property {number} depth
 * @property {string[]} pv - principal variation
 * @property {string} rawOutput
 */

/**
 * @typedef {Object} WorkerResponse
 * @property {'ready' | 'analysis' | 'error' | 'info'} type
 * @property {AnalysisResult | string} [payload]
 * @property {number} [id]
 */

let engine = null;
const pendingRequests = new Map();
let requestId = 0;
let isReady = false;

// Initialize the Stockfish engine
function initEngine() {
  const { promise, resolve, reject } = Promise.withResolvers();
  
  try {
    // Use the lite single-threaded engine (no cross-origin isolation needed)
    engine = new Worker(new URL('./stockfish-19-lite-single.js', import.meta.url), {
      type: 'module',
    });

    engine.onmessage = (event) => {
      const line = event.data;
      handleEngineOutput(line);
    };

    engine.onerror = (error) => {
      console.error('Stockfish worker error:', error);
      reject(new Error('Failed to initialize Stockfish worker'));
    };

    // Send UCI command to initialize
    engine.postMessage('uci');
    
    // Wait for 'uciok' response
    const checkReady = (line) => {
      if (line === 'uciok') {
        isReady = true;
        engine.postMessage('isready');
      } else if (line === 'readyok') {
        resolve();
      }
    };

    const originalHandler = handleEngineOutput;
    handleEngineOutput = (line) => {
      checkReady(line);
      originalHandler(line);
    };
  } catch (error) {
    reject(error);
  }
  
  return promise;
}

let lastInfoLine = null;

function handleEngineOutput(line) {
  // Parse UCI output
  if (line.startsWith('bestmove ')) {
    const parts = line.split(' ');
    const bestMove = parts[1];
    // const ponder = parts[3]; // ponder move if present
    
    // Get the latest pending request
    const pendingEntries = Array.from(pendingRequests.entries());
    if (pendingEntries.length > 0) {
      const [id, resolve] = pendingEntries[pendingEntries.length - 1];
      pendingRequests.delete(id);
      
      // Use last info line for evaluation data
      let evaluation = null;
      let mate = null;
      let depth = 0;
      let pv = [];
      
      if (lastInfoLine) {
        const depthMatch = lastInfoLine.match(/depth (\d+)/);
        const scoreMatch = lastInfoLine.match(/score (cp|mate) (-?\d+)/);
        const pvMatch = lastInfoLine.match(/pv (.+)$/);
        
        if (depthMatch) depth = parseInt(depthMatch[1]);
        if (scoreMatch) {
          if (scoreMatch[1] === 'cp') {
            evaluation = parseInt(scoreMatch[2]);
          } else {
            mate = parseInt(scoreMatch[2]);
          }
        }
        if (pvMatch) {
          pv = pvMatch[1].split(' ');
        }
      }
      
      const result = {
        id,
        bestMove,
        evaluation,
        mate,
        depth,
        pv: bestMove ? [bestMove, ...pv.slice(1)] : pv,
        rawOutput: line,
      };
      resolve(result);
    }
  } else if (line.startsWith('info ')) {
    // Store last info line for when bestmove arrives
    lastInfoLine = line;
    
    // Parse info lines for depth, score, pv
    const depthMatch = line.match(/depth (\d+)/);
    const scoreMatch = line.match(/score (cp|mate) (-?\d+)/);
    const pvMatch = line.match(/pv (.+)$/);
    
    if (depthMatch || scoreMatch || pvMatch) {
      const pendingEntries = Array.from(pendingRequests.entries());
      if (pendingEntries.length > 0) {
        const [id] = pendingEntries[pendingEntries.length - 1];
        
        // Send intermediate info to UI
        const partialResult = {
          id,
          bestMove: null,
          evaluation: scoreMatch ? (scoreMatch[1] === 'cp' ? parseInt(scoreMatch[2]) : null) : null,
          mate: scoreMatch && scoreMatch[1] === 'mate' ? parseInt(scoreMatch[2]) : null,
          depth: depthMatch ? parseInt(depthMatch[1]) : 0,
          pv: pvMatch ? pvMatch[1].split(' ') : [],
          rawOutput: line,
        };
        self.postMessage({ type: 'info', payload: partialResult, id });
      }
    }
  } else if (line === 'uciok' || line === 'readyok') {
    // Handled in initEngine
  }
}

function analyzePosition(fen, depth = 15, multipv = 1) {
  const { promise, resolve, reject } = Promise.withResolvers();
  
  if (!engine || !isReady) {
    reject(new Error('Engine not ready'));
    return promise;
  }

  const id = ++requestId;
  pendingRequests.set(id, resolve);

  // Set up position and start analysis
  engine.postMessage(`position fen ${fen}`);
  engine.postMessage(`go depth ${depth} multipv ${multipv}`);

  // Timeout after 30 seconds
  setTimeout(() => {
    if (pendingRequests.has(id)) {
      pendingRequests.delete(id);
      reject(new Error('Analysis timeout'));
    }
  }, 30000);
  
  return promise;
}

function stopAnalysis() {
  if (engine && isReady) {
    engine.postMessage('stop');
  }
}

function terminateEngine() {
  if (engine) {
    engine.terminate();
    engine = null;
    isReady = false;
    pendingRequests.clear();
    lastInfoLine = null;
  }
}

// Handle messages from main thread
self.onmessage = async (event) => {
  const { type, payload, id } = event.data;

  try {
    switch (type) {
      case 'init': {
        await initEngine();
        self.postMessage({ type: 'ready', id });
        break;
      }
      case 'analyze': {
        if (!payload?.fen) {
          throw new Error('FEN required for analysis');
        }
        const result = await analyzePosition(payload.fen, payload.depth, payload.multipv);
        self.postMessage({ type: 'analysis', payload: result, id });
        break;
      }
      case 'stop': {
        stopAnalysis();
        self.postMessage({ type: 'info', payload: 'Analysis stopped', id });
        break;
      }
      case 'terminate': {
        terminateEngine();
        self.postMessage({ type: 'info', payload: 'Engine terminated', id });
        break;
      }
    }
  } catch (error) {
    self.postMessage({ 
      type: 'error', 
      payload: error instanceof Error ? error.message : 'Unknown error',
      id 
    });
  }
};

// Cleanup on worker termination
self.onerror = () => {
  terminateEngine();
};