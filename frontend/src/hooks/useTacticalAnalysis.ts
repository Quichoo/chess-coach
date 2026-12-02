import { useCallback, useState } from 'react';
import { Chess } from 'chess.js';
import type { Color, Square, PieceSymbol } from 'chess.js';
import type { MoveEvaluationResult } from '../utils/moveClassification';
import { useMoveEvaluation } from './useMoveEvaluation';
import { 
  analyzeTacticalInsights, 
  type ChessInsight, 
  type TacticalAnalysisContext 
} from '../utils/tacticalInsightAnalyzer';

/**
 * Hook for generating tactical insights from move evaluation
 * Reuses the existing move evaluation which already analyzes before/after positions
 */
export function useTacticalAnalysis() {
  const { 
    currentEvaluation, 
    isEvaluating: isMoveEvaluating, 
    evaluationError,
    isReady,
    evaluateMove: evaluateMoveBase,
  } = useMoveEvaluation();

  const [currentInsights, setCurrentInsights] = useState<ChessInsight[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  /**
   * Generate tactical insights for a move
   * Uses the move evaluation which already provides:
   * - Evaluation before/after from player's perspective
   * - Best move and principal variation
   * - Mate detection (missing/allowed)
   * - Classification and evaluation loss
   */
  const generateInsights = useCallback(async (
    fenBefore: string,
    playedMoveUci: string,
    playerColor: Color
  ): Promise<{
      insights: ChessInsight[];
      moveEvaluation: MoveEvaluationResult | null;
    }> => {
    setIsAnalyzing(true);
    setAnalysisError(null);

    try {
      // Apply move to get resulting position and SAN
      const gameBefore = new Chess(fenBefore);
      const fromSquare = playedMoveUci.slice(0, 2) as Square;
      const toSquare = playedMoveUci.slice(2, 4) as Square;
      const promotion = playedMoveUci.length === 5 ? playedMoveUci[4] as PieceSymbol : undefined;
      const move = gameBefore.move({
        from: fromSquare,
        to: toSquare,
        promotion,
      });
      
      if (!move) {
        throw new Error('Invalid move');
      }
      
      const fenAfter = gameBefore.fen();
      const playedMoveSan = move.san;

      // Evaluate the move - this does the full analysis
      const moveEvaluation = await evaluateMoveBase(
        fenBefore,
        playedMoveUci,
        playerColor
      );
      if (!moveEvaluation) {
        throw new Error('Move evaluation failed');
      }

      // Build context for insight analyzer using the move evaluation result
      const context: TacticalAnalysisContext = {
        fenBefore,
        fenAfter,
        playedMoveUci,
        playedMoveSan,
        playerColor,
        moveEvaluation,
        bestMove: moveEvaluation.bestMove || undefined,
        principalVariation: moveEvaluation.principalVariation,
        depth: moveEvaluation.depth,
      };

      // Generate insights
      const insights = analyzeTacticalInsights(context);
      setCurrentInsights(insights);

      return {
        insights,
        moveEvaluation,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Tactical analysis failed';
      setAnalysisError(errorMsg);
      setCurrentInsights([]);
      return {
        insights: [],
        moveEvaluation: null,
      };
    } finally {
      setIsAnalyzing(false);
    }
  }, [evaluateMoveBase]);

  /**
   * Clear current insights
   */
  const clearInsights = useCallback(() => {
    setCurrentInsights([]);
    setAnalysisError(null);
  }, []);

  return {
    currentInsights,
    isAnalyzing,
    analysisError,
    isReady,
    generateInsights,
    clearInsights,
    // Pass through move evaluation state
    currentEvaluation,
    isMoveEvaluating,
    evaluationError,
  };
}