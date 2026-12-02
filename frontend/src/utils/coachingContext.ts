import type { MoveEvaluationResult } from './moveClassification';
import type { ChessInsight } from './tacticalInsightAnalyzer';
import type { Color } from 'chess.js';
import { Chess } from 'chess.js';

/**
 * Structured coaching context sent to Eve
 * Contains all relevant chess analysis for a move
 */
export interface CoachingContext {
  // Move identification
  moveNumber: number;
  playerColor: Color;
  playedMoveSan: string;
  playedMoveUci: string;
  
  // Engine analysis (optional - may be unavailable)
  bestMoveSan?: string;
  bestMoveUci?: string;
  principalVariation?: string[];
  evaluationBefore?: {
    value: number;      // in pawns from player's perspective
    isMate: boolean;
    mateIn: number | null;
  };
  evaluationAfter?: {
    value: number;
    isMate: boolean;
    mateIn: number | null;
  };
  evaluationLossCp?: number;
  evaluationLoss?: number;  // in pawns
  depth?: number;
  
  // Move classification (optional if no engine analysis)
  classification?: MoveEvaluationResult['classification'];
  
  // Tactical insights
  tacticalInsights: ChessInsight[];
  
  // Game state
  isCheckmate: boolean;
  isStalemate: boolean;
  isDraw: boolean;
  isCheck: boolean;
  
  // FEN positions
  fenBefore: string;
  fenAfter: string;
  
  // Optional: game phase
  phase: 'opening' | 'middlegame' | 'endgame';
  
  // Optional: move context (for learning)
  moveDescription?: string;  // e.g., "develops knight", "captures pawn"
}

/**
 * Request for coaching explanation
 */
export interface CoachingRequest {
  context: CoachingContext;
  question?: string;  // For follow-up questions
  type: 'explanation' | 'follow-up';
}

/**
 * Coaching response from Eve
 */
export interface CoachingResponse {
  explanation: string;
  whyItMatters: string;
  betterMove?: {
    moveSan: string;
    moveUci: string;
    explanation: string;
  };
  learningTakeaway: string;
  confidence: 'high' | 'medium' | 'low';
  context?: CoachingContext | null;
}

/**
 * Coaching state for UI
 */
export interface CoachingState {
  currentResponse: CoachingResponse | null;
  isLoading: boolean;
  error: string | null;
  lastContext: CoachingContext | null;
}

/**
 * Determine game phase from FEN
 */
export function getGamePhase(fen: string): 'opening' | 'middlegame' | 'endgame' {
  const game = new Chess(fen);
  const moveNumber = Math.floor(game.moveNumber());
  
  if (moveNumber <= 15) return 'opening';
  if (moveNumber <= 40) return 'middlegame';
  return 'endgame';
}

/**
 * Create coaching context from existing analysis results
 */
export function createCoachingContext(params: {
  moveNumber: number;
  playerColor: 'w' | 'b';
  playedMoveSan: string;
  playedMoveUci: string;
  moveEvaluation?: {
    bestMove: string | null;
    classification: MoveEvaluationResult['classification'];
    evaluationBefore: { value: number; isMate: boolean; mateIn: number | null };
    evaluationAfter: { value: number; isMate: boolean; mateIn: number | null };
    evaluationLossCp: number;
    evaluationLoss: number;
    depth: number;
    principalVariation: string[];
    isCheckmate: boolean;
    isStalemate: boolean;
    isDraw: boolean;
  } | null;
  tacticalInsights: ChessInsight[];
  fenBefore: string;
  fenAfter: string;
  isCheck: boolean;
}): CoachingContext {
  const { moveEvaluation, tacticalInsights, playerColor, fenBefore, fenAfter, isCheck } = params;
  
  // Determine best move in SAN if move evaluation available
  let bestMoveSan: string | undefined;
  let bestMoveUci: string | undefined;
  let principalVariation: string[] | undefined;
  let evaluationBefore: CoachingContext['evaluationBefore'];
  let evaluationAfter: CoachingContext['evaluationAfter'];
  let evaluationLossCp: number | undefined;
  let evaluationLoss: number | undefined;
  let depth: number | undefined;
  let classification: CoachingContext['classification'];
  let isCheckmate = false;
  let isStalemate = false;
  let isDraw = false;

  if (moveEvaluation) {
    if (moveEvaluation.bestMove) {
      bestMoveUci = moveEvaluation.bestMove;
      try {
        const game = new Chess(fenBefore);
        const move = game.move({
          from: moveEvaluation.bestMove.slice(0, 2),
          to: moveEvaluation.bestMove.slice(2, 4),
          promotion: moveEvaluation.bestMove.length === 5 ? moveEvaluation.bestMove[4] : undefined,
        });
        bestMoveSan = move?.san;
      } catch {
        bestMoveSan = undefined;
      }
    }
    principalVariation = moveEvaluation.principalVariation;
    evaluationBefore = moveEvaluation.evaluationBefore;
    evaluationAfter = moveEvaluation.evaluationAfter;
    evaluationLossCp = moveEvaluation.evaluationLossCp;
    evaluationLoss = moveEvaluation.evaluationLoss;
    depth = moveEvaluation.depth;
    classification = moveEvaluation.classification;
    isCheckmate = moveEvaluation.isCheckmate;
    isStalemate = moveEvaluation.isStalemate;
    isDraw = moveEvaluation.isDraw;
  }
  
  return {
    moveNumber: Math.floor(params.moveNumber),
    playerColor,
    playedMoveSan: params.playedMoveSan,
    playedMoveUci: params.playedMoveUci,
    bestMoveUci,
    bestMoveSan,
    principalVariation,
    evaluationBefore,
    evaluationAfter,
    evaluationLossCp,
    evaluationLoss,
    depth,
    classification,
    tacticalInsights,
    isCheckmate,
    isStalemate,
    isDraw,
    isCheck,
    fenBefore,
    fenAfter,
    phase: getGamePhase(fenBefore),
  };
}