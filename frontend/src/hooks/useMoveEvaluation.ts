import { useCallback, useRef, useState } from 'react';
import type { Color } from 'chess.js';
import { useChessAnalysis } from './useChessAnalysis';
import {
  type EngineEvaluation,
  type MoveEvaluationResult,
  type MoveEvaluationConfig,
  DEFAULT_CONFIG,
  normalizeToPlayerPerspective,
  calculateEvaluationLoss,
  classifyMove,
  detectMateSituations,
  applyMoveToFen,
  getGameState,
} from '../utils/moveClassification';

/**
 * Hook for evaluating and classifying chess moves
 * Compares engine evaluations before and after a move
 */
export function useMoveEvaluation(config: Partial<MoveEvaluationConfig> = {}) {
  const { analysis, isReady, analyze } = useChessAnalysis();
  
  const mergedConfig: MoveEvaluationConfig = {
    ...DEFAULT_CONFIG,
    ...config,
  };

  const [currentEvaluation, setCurrentEvaluation] = useState<MoveEvaluationResult | null>(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evaluationError, setEvaluationError] = useState<string | null>(null);

  // Cache for position analyses to avoid duplicate requests
  const analysisCacheRef = useRef<Map<string, EngineEvaluation>>(new Map());
  
  // Track ongoing evaluation to prevent stale results
  const evaluationIdRef = useRef(0);

  /**
   * Get or request engine evaluation for a position
   */
  const getEngineEvaluation = useCallback(async (fen: string): Promise<EngineEvaluation | null> => {
    // Check cache first
    const cached = analysisCacheRef.current.get(fen);
    if (cached) {
      return cached;
    }

    if (!isReady) {
      return null;
    }

    try {
      const result = await analyze(fen, {
        depth: mergedConfig.depth,
        multipv: mergedConfig.multipv,
      });

      const engineEval: EngineEvaluation = {
        cp: result.evaluation,
        mate: result.mate,
        depth: result.depth,
      };

      // Cache the result
      analysisCacheRef.current.set(fen, engineEval);
      
      // Limit cache size
      if (analysisCacheRef.current.size > 50) {
        const firstKey = analysisCacheRef.current.keys().next().value;
        if (firstKey) {
          analysisCacheRef.current.delete(firstKey);
        }
      }

      return engineEval;
    } catch (error) {
      console.error('Failed to get engine evaluation:', error);
      return null;
    }
  }, [isReady, analyze, mergedConfig.depth, mergedConfig.multipv]);

  /**
   * Evaluate a move by comparing positions before and after
   */
  const evaluateMove = useCallback(async (
    fenBefore: string,
    playedMoveUci: string,
    playerColor: Color
  ): Promise<MoveEvaluationResult | null> => {
    const evalId = ++evaluationIdRef.current;
    setIsEvaluating(true);
    setEvaluationError(null);

    try {
      // Get evaluation before move
      const evalBefore = await getEngineEvaluation(fenBefore);
      if (!evalBefore || (evalBefore.cp === null && evalBefore.mate === null)) {
        throw new Error('Could not evaluate position before move');
      }

      // Apply move to get resulting position
      const fenAfter = applyMoveToFen(fenBefore, playedMoveUci);
      if (!fenAfter) {
        throw new Error('Invalid move or resulting position');
      }

      // Get evaluation after move
      const evalAfter = await getEngineEvaluation(fenAfter);
      if (!evalAfter || (evalAfter.cp === null && evalAfter.mate === null)) {
        throw new Error('Could not evaluate position after move');
      }

      // Check if this evaluation is stale
      if (evalId !== evaluationIdRef.current) {
        return null;
      }

      // Normalize to player's perspective
      const playerEvalBefore = normalizeToPlayerPerspective(evalBefore, playerColor);
      const playerEvalAfter = normalizeToPlayerPerspective(evalAfter, playerColor);

      // Detect mate situations
      const { missingMate, allowingMate } = detectMateSituations(
        evalBefore,
        evalAfter,
        playerColor
      );

      // Calculate evaluation loss
      const { loss, lossCp } = calculateEvaluationLoss(playerEvalBefore, playerEvalAfter);

      // Check if played move matches best move
      const isBestMove = analysis.bestMove === playedMoveUci;

      // Classify the move
      const classification = classifyMove(
        lossCp,
        isBestMove,
        missingMate,
        allowingMate,
        mergedConfig.thresholds
      );

      // Get game state after move
      const gameState = getGameState(fenAfter);

      const result: MoveEvaluationResult = {
        playedMove: playedMoveUci,
        bestMove: analysis.bestMove,
        classification,
        evaluationBefore: playerEvalBefore,
        evaluationAfter: playerEvalAfter,
        evaluationLoss: loss,
        evaluationLossCp: lossCp,
        depth: Math.min(evalBefore.depth, evalAfter.depth),
        isCheckmate: gameState.isCheckmate,
        isStalemate: gameState.isStalemate,
        isDraw: gameState.isDraw,
        principalVariation: analysis.pv,
        missingMate,
        allowingMate,
      };

      setCurrentEvaluation(result);
      return result;
    } catch (error) {
      if (evalId === evaluationIdRef.current) {
        const errorMsg = error instanceof Error ? error.message : 'Evaluation failed';
        setEvaluationError(errorMsg);
        setCurrentEvaluation(null);
      }
      return null;
    } finally {
      if (evalId === evaluationIdRef.current) {
        setIsEvaluating(false);
      }
    }
  }, [getEngineEvaluation, analysis.bestMove, analysis.pv, mergedConfig.thresholds]);

  /**
   * Clear current evaluation
   */
  const clearEvaluation = useCallback(() => {
    setCurrentEvaluation(null);
    setEvaluationError(null);
    evaluationIdRef.current++;
  }, []);

  /**
   * Clear analysis cache
   */
  const clearCache = useCallback(() => {
    analysisCacheRef.current.clear();
  }, []);

  return {
    currentEvaluation,
    isEvaluating,
    evaluationError,
    isReady,
    evaluateMove,
    clearEvaluation,
    clearCache,
    // Expose raw engine analysis for UI
    engineAnalysis: analysis,
  };
}