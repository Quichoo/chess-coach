import { Chess } from 'chess.js';
import type { Color } from 'chess.js';

/**
 * Move classification categories
 */
export type MoveClassification = 
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'missed-mate'
  | 'brilliant'
  | 'unknown';

/**
 * Centipawn loss thresholds for move classification
 * These are configurable and can be adjusted
 */
export const CLASSIFICATION_THRESHOLDS = {
  best: 0,
  excellent: 10,
  good: 25,
  inaccuracy: 75,
  mistake: 150,
  blunder: Infinity,
} as const;

/**
 * Evaluation from engine perspective (White's perspective)
 * Positive = advantage for White, Negative = advantage for Black
 */
export interface EngineEvaluation {
  cp: number | null;      // centipawns (White's perspective)
  mate: number | null;    // mate in N (positive = White mates, negative = Black mates)
  depth: number;
}

/**
 * Normalized evaluation from player's perspective
 * Positive = advantage for the player, Negative = disadvantage
 */
export interface PlayerEvaluation {
  value: number;          // in pawns (e.g., 0.45 = +0.45 pawns for player)
  isMate: boolean;
  mateIn: number | null;  // moves until mate (from player's perspective)
}

/**
 * Result of move evaluation
 */
export interface MoveEvaluationResult {
  playedMove: string;           // UCI notation
  bestMove: string | null;      // UCI notation
  classification: MoveClassification;
  evaluationBefore: PlayerEvaluation;
  evaluationAfter: PlayerEvaluation;
  evaluationLoss: number;       // in pawns (positive = loss)
  evaluationLossCp: number;     // in centipawns
  depth: number;
  isCheckmate: boolean;
  isStalemate: boolean;
  isDraw: boolean;
  principalVariation: string[];
  missingMate: boolean;         // missed forced mate
  allowingMate: boolean;        // allowed opponent forced mate
}

/**
 * Configuration for move evaluation
 */
export interface MoveEvaluationConfig {
  depth: number;
  multipv: number;
  thresholds: typeof CLASSIFICATION_THRESHOLDS;
}

/**
 * Default configuration
 */
export const DEFAULT_CONFIG: MoveEvaluationConfig = {
  depth: 15,
  multipv: 1,
  thresholds: CLASSIFICATION_THRESHOLDS,
};

/**
 * Convert engine evaluation (White's perspective) to player's perspective
 */
export function normalizeToPlayerPerspective(
  engineEval: EngineEvaluation,
  playerColor: Color
): PlayerEvaluation {
  if (engineEval.mate !== null) {
    // Mate score: positive = White mates, negative = Black mates
    // From player's perspective:
    // If player is White and mate > 0 -> player mates
    // If player is Black and mate < 0 -> player mates (mate is negative for Black mating)
    const playerMates = (playerColor === 'w' && engineEval.mate > 0) || 
                        (playerColor === 'b' && engineEval.mate < 0);
    
    return {
      value: playerMates ? 10 : -10, // Large value for mate
      isMate: true,
      mateIn: playerMates ? Math.abs(engineEval.mate) : -Math.abs(engineEval.mate),
    };
  }

  if (engineEval.cp !== null) {
    // Centipawns: positive = White advantage, negative = Black advantage
    // From player's perspective:
    const playerCp = playerColor === 'w' ? engineEval.cp : -engineEval.cp;
    return {
      value: playerCp / 100, // Convert to pawns
      isMate: false,
      mateIn: null,
    };
  }

  // No evaluation available
  return {
    value: 0,
    isMate: false,
    mateIn: null,
  };
}

/**
 * Calculate evaluation loss from player's perspective
 * Positive = loss, Negative = gain
 */
export function calculateEvaluationLoss(
  evalBefore: PlayerEvaluation,
  evalAfter: PlayerEvaluation
): { loss: number; lossCp: number } {
  // If either is mate, handle specially
  if (evalBefore.isMate || evalAfter.isMate) {
    if (evalBefore.isMate && evalAfter.isMate) {
      // Both positions are mate - compare mate distance
      const beforeMateIn = evalBefore.mateIn ?? 0;
      const afterMateIn = evalAfter.mateIn ?? 0;
      // If we were mating faster before and now mate slower, that's a loss
      const loss = afterMateIn - beforeMateIn;
      return { loss: Math.max(0, loss) * 10, lossCp: Math.max(0, loss) * 1000 };
    }
    if (evalBefore.isMate && !evalAfter.isMate) {
      // Had forced mate, lost it
      return { loss: 10, lossCp: 1000 }; // Large loss for missing mate
    }
    if (!evalBefore.isMate && evalAfter.isMate) {
      // Gained forced mate
      return { loss: -10, lossCp: -1000 }; // Negative loss = gain
    }
  }

  // Both are centipawn evaluations
  const loss = evalBefore.value - evalAfter.value;
  return { loss, lossCp: loss * 100 };
}

/**
 * Classify a move based on centipawn loss
 */
export function classifyMove(
  lossCp: number,
  isBestMove: boolean,
  missingMate: boolean,
  allowingMate: boolean,
  thresholds: typeof CLASSIFICATION_THRESHOLDS = CLASSIFICATION_THRESHOLDS
): MoveClassification {
  // Handle special cases first
  if (missingMate) return 'missed-mate';
  if (allowingMate) return 'blunder';
  if (isBestMove) return 'best';

  // Handle centipawn loss
  const absLoss = Math.abs(lossCp);

  if (absLoss <= thresholds.excellent) return 'excellent';
  if (absLoss <= thresholds.good) return 'good';
  if (absLoss <= thresholds.inaccuracy) return 'inaccuracy';
  if (absLoss <= thresholds.mistake) return 'mistake';
  return 'blunder';
}

/**
 * Check if position is checkmate, stalemate, or draw
 */
export function getGameState(fen: string): {
  isCheckmate: boolean;
  isStalemate: boolean;
  isDraw: boolean;
} {
  try {
    const game = new Chess(fen);
    return {
      isCheckmate: game.isCheckmate(),
      isStalemate: game.isStalemate(),
      isDraw: game.isDraw(),
    };
  } catch {
    return {
      isCheckmate: false,
      isStalemate: false,
      isDraw: false,
    };
  }
}

/**
 * Determine if a move missed a forced mate or allowed one
 * This requires comparing multipv analysis
 */
export function detectMateSituations(
  evalBefore: EngineEvaluation,
  evalAfter: EngineEvaluation,
  playerColor: Color
): { missingMate: boolean; allowingMate: boolean } {
  // Missing mate: position had forced mate for player, but played move doesn't preserve it
  const beforeMate = evalBefore.mate;
  const afterMate = evalAfter.mate;

  let missingMate = false;
  let allowingMate = false;

  if (beforeMate !== null) {
    const playerHadMate = (playerColor === 'w' && beforeMate > 0) ||
                          (playerColor === 'b' && beforeMate < 0);
    
    if (playerHadMate) {
      // Player had forced mate before the move
      if (afterMate === null || 
          (playerColor === 'w' && afterMate <= 0) ||
          (playerColor === 'b' && afterMate >= 0)) {
        // After move, mate is gone or opponent now has mate
        missingMate = true;
      }
    }
  }

  if (afterMate !== null) {
    const opponentHasMate = (playerColor === 'w' && afterMate < 0) ||
                            (playerColor === 'b' && afterMate > 0);
    
    if (opponentHasMate) {
      // After move, opponent has forced mate
      allowingMate = true;
    }
  }

  return { missingMate, allowingMate };
}

/**
 * Apply move to FEN and get resulting FEN
 */
export function applyMoveToFen(fen: string, moveUci: string): string | null {
  try {
    const game = new Chess(fen);
    const move = game.move({
      from: moveUci.slice(0, 2),
      to: moveUci.slice(2, 4),
      promotion: moveUci.length === 5 ? moveUci[4] : undefined,
    });
    if (move) {
      return game.fen();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Get the color to move from FEN
 */
export function getColorToMove(fen: string): Color {
  const parts = fen.split(' ');
  return (parts[1] as Color) || 'w';
}

/**
 * Format evaluation for display
 */
export function formatPlayerEvaluation(evaluation: PlayerEvaluation): string {
  if (evaluation.isMate) {
    if (evaluation.mateIn && evaluation.mateIn > 0) {
      return `Mate in ${evaluation.mateIn}`;
    }
    if (evaluation.mateIn && evaluation.mateIn < 0) {
      return `Mated in ${Math.abs(evaluation.mateIn)}`;
    }
    return 'Mate';
  }
  const sign = evaluation.value >= 0 ? '+' : '';
  return `${sign}${evaluation.value.toFixed(2)}`;
}

/**
 * Get classification display label
 */
export function getClassificationLabel(classification: MoveClassification): string {
  const labels: Record<MoveClassification, string> = {
    best: 'Best',
    excellent: 'Excellent',
    good: 'Good',
    inaccuracy: 'Inaccuracy',
    mistake: 'Mistake',
    blunder: 'Blunder',
    'missed-mate': 'Missed Mate',
    brilliant: 'Brilliant',
    unknown: 'Unknown',
  };
  return labels[classification];
}

/**
 * Get classification color class
 */
export function getClassificationColorClass(classification: MoveClassification): string {
  const classes: Record<MoveClassification, string> = {
    best: 'classification-best',
    excellent: 'classification-excellent',
    good: 'classification-good',
    inaccuracy: 'classification-inaccuracy',
    mistake: 'classification-mistake',
    blunder: 'classification-blunder',
    'missed-mate': 'classification-missed-mate',
    brilliant: 'classification-brilliant',
    unknown: 'classification-unknown',
  };
  return classes[classification];
}