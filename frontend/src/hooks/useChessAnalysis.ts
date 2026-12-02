import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Analysis result from Stockfish
 */
export interface ChessAnalysis {
  bestMove: string | null;
  evaluation: number | null; // centipawns (from White's perspective)
  mate: number | null; // mate in N (positive = White mates, negative = Black mates)
  depth: number;
  pv: string[]; // principal variation
  isLoading: boolean;
  error: string | null;
}

/**
 * Options for analysis request
 */
export interface AnalysisOptions {
  depth?: number;
  multipv?: number;
}

/**
 * Custom hook for Stockfish chess analysis
 * Manages the Web Worker lifecycle and provides a clean API for position analysis
 */
export function useChessAnalysis() {
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const pendingRequestsRef = useRef<Map<number, (result: ChessAnalysis) => void>>(new Map());
  
  const [analysis, setAnalysis] = useState<ChessAnalysis>({
    bestMove: null,
    evaluation: null,
    mate: null,
    depth: 0,
    pv: [],
    isLoading: false,
    error: null,
  });
  
  const [isReady, setIsReady] = useState(false);
  const analysisRef = useRef<ChessAnalysis | null>(null);
  const currentFenRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Initialize the worker
  useEffect(() => {
    const worker = new Worker(
      new URL('/stockfish/worker.js', import.meta.url),
      { type: 'module' }
    );
    
    workerRef.current = worker;
    
    worker.onmessage = (event: MessageEvent) => {
      const { type, payload, id } = event.data;
      
      switch (type) {
        case 'ready':
          setIsReady(true);
          break;
          
        case 'analysis': {
          // Complete analysis result
          const pending = pendingRequestsRef.current.get(id);
          if (pending) {
            pendingRequestsRef.current.delete(id);
            // Only update if this is the latest request
            if (id === requestIdRef.current) {
              const newAnalysis: ChessAnalysis = {
                bestMove: payload.bestMove,
                evaluation: payload.evaluation,
                mate: payload.mate,
                depth: payload.depth,
                pv: payload.pv,
                isLoading: false,
                error: null,
              };
              analysisRef.current = newAnalysis;
              setAnalysis(newAnalysis);
            }
          }
          break;
        }
          
        case 'info': {
          // Intermediate info (depth, score updates)
          if (id === requestIdRef.current) {
            setAnalysis(prev => {
              const updated = {
                ...prev,
                evaluation: payload.evaluation ?? prev.evaluation,
                mate: payload.mate ?? prev.mate,
                depth: payload.depth ?? prev.depth,
                pv: payload.pv.length > 0 ? payload.pv : prev.pv,
              };
              analysisRef.current = updated;
              return updated;
            });
          }
          break;
        }
          
        case 'error': {
          const pending = pendingRequestsRef.current.get(id);
          if (pending) {
            pendingRequestsRef.current.delete(id);
            if (id === requestIdRef.current) {
              setAnalysis(prev => {
                const updated = {
                  ...prev,
                  isLoading: false,
                  error: payload,
                };
                analysisRef.current = updated;
                return updated;
              });
            }
          }
          break;
        }
      }
    };
    
    worker.onerror = (error) => {
      console.error('Stockfish worker error:', error);
      setAnalysis(prev => {
        const updated = {
          ...prev,
          isLoading: false,
          error: 'Worker error: ' + error.message,
        };
        analysisRef.current = updated;
        return updated;
      });
      setIsReady(false);
    };
    
    // Initialize the engine
    worker.postMessage({ type: 'init', id: 0 });
    
    return () => {
      worker.postMessage({ type: 'terminate', id: -1 });
      worker.terminate();
      workerRef.current = null;
      setIsReady(false);
    };
  }, []);

  /**
   * Request analysis for a FEN position
   */
  const analyze = useCallback(async (fen: string, options: AnalysisOptions = {}): Promise<ChessAnalysis> => {
    const { depth = 15, multipv = 1 } = options;
    
    if (!workerRef.current || !isReady) {
      throw new Error('Analysis engine not ready');
    }
    
    // Cancel any in-flight request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();
    
    // Don't re-analyze the same position
    if (currentFenRef.current === fen && analysisRef.current?.bestMove) {
      return analysisRef.current!;
    }
    
    currentFenRef.current = fen;
    const id = ++requestIdRef.current;
    
    setAnalysis(prev => {
      const updated = {
        ...prev,
        isLoading: true,
        error: null,
      };
      analysisRef.current = updated;
      return updated;
    });
    
    const { promise, resolve, reject } = Promise.withResolvers<ChessAnalysis>();
    pendingRequestsRef.current.set(id, resolve);
    
    workerRef.current.postMessage({
      type: 'analyze',
      payload: { fen, depth, multipv },
      id,
    });
    
    // Timeout handling
    const timeoutId = setTimeout(() => {
      if (pendingRequestsRef.current.has(id)) {
        pendingRequestsRef.current.delete(id);
        if (id === requestIdRef.current) {
          setAnalysis(prev => {
            const updated = {
              ...prev,
              isLoading: false,
              error: 'Analysis timeout',
            };
            analysisRef.current = updated;
            return updated;
          });
        }
        reject(new Error('Analysis timeout'));
      }
    }, 30000);
    
    try {
      const result = await promise;
      clearTimeout(timeoutId);
      return result;
    } catch (error) {
      clearTimeout(timeoutId);
      throw error;
    }
  }, [isReady]);

  /**
   * Stop current analysis
   */
  const stop = useCallback(() => {
    if (workerRef.current && isReady) {
      workerRef.current.postMessage({ type: 'stop', id: -1 });
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setAnalysis(prev => {
      const updated = {
        ...prev,
        isLoading: false,
      };
      analysisRef.current = updated;
      return updated;
    });
  }, [isReady]);

  /**
   * Clear analysis results
   */
  const clear = useCallback(() => {
    const cleared = {
      bestMove: null,
      evaluation: null,
      mate: null,
      depth: 0,
      pv: [],
      isLoading: false,
      error: null,
    };
    analysisRef.current = cleared;
    setAnalysis(cleared);
    currentFenRef.current = null;
  }, []);

  return {
    analysis,
    isReady,
    analyze,
    stop,
    clear,
  };
}