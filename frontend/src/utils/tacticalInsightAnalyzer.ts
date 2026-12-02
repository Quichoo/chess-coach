import { Chess } from 'chess.js';
import type { Color, Square } from 'chess.js';
import type { MoveEvaluationResult, EngineEvaluation } from './moveClassification';

/**
 * Tactical insight categories
 */
export type InsightCategory = 
  | 'missed-winning-capture'
  | 'missed-forced-mate'
  | 'allowed-opponent-mate'
  | 'missed-tactical-opportunity'
  | 'tactical-threat-created'
  | 'tactical-threat-missed'
  | 'piece-left-en-prise'
  | 'piece-insufficiently-defended'
  | 'king-exposed'
  | 'material-gained'
  | 'material-lost'
  | 'important-piece-captured'
  | 'forced-tactical-sequence'
  | 'check-delivered'
  | 'checkmate-delivered'
  | 'stalemate-avoided'
  | 'draw-transition';

/**
 * Confidence levels for insights
 */
export type ConfidenceLevel = 'high' | 'medium' | 'low';

/**
 * Severity levels for insights
 */
export type InsightSeverity = 'info' | 'warning' | 'critical';

/**
 * Source of the insight
 */
export type InsightSource = 'engine' | 'board_analysis' | 'heuristic';

/**
 * Evidence supporting an insight
 */
export interface InsightEvidence {
  squares?: string[];
  pieces?: string[];
  evaluationBefore?: number;
  evaluationAfter?: number;
  evaluationChange?: number;
  principalVariation?: string[];
  capturedPiece?: string;
  capturedSquare?: string;
  materialChange?: number;
}

/**
 * A chess tactical insight
 */
export interface ChessInsight {
  id: string;
  category: InsightCategory;
  title: string;
  description: string;
  severity: InsightSeverity;
  confidence: ConfidenceLevel;
  source: InsightSource;
  evidence?: InsightEvidence;
  relatedMove?: string; // UCI of the move related to this insight
}

/**
 * Context for tactical analysis
 */
export interface TacticalAnalysisContext {
  fenBefore: string;
  fenAfter: string;
  playedMoveUci: string;
  playedMoveSan: string;
  playerColor: Color;
  moveEvaluation: MoveEvaluationResult;
  engineAnalysisBefore?: EngineEvaluation;
  engineAnalysisAfter?: EngineEvaluation;
  bestMove?: string;
  principalVariation?: string[];
  depth: number;
}

/**
 * Generate a unique ID for insights
 */
function generateInsightId(): string {
  return `insight-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Convert UCI to SAN for display
 */
function uciToSan(game: Chess, uci: string): string {
  try {
    const move = game.move({
      from: uci.slice(0, 2) as Square,
      to: uci.slice(2, 4) as Square,
      promotion: uci.length === 5 ? uci[4] : undefined,
    });
    return move ? move.san : uci;
  } catch {
    return uci;
  }
}

/**
 * Get piece name from SAN notation
 */
function getPieceName(san: string): string {
  const pieceMap: Record<string, string> = {
    'K': 'King',
    'Q': 'Queen',
    'R': 'Rook',
    'B': 'Bishop',
    'N': 'Knight',
    '': 'Pawn',
  };
  const firstChar = san.charAt(0);
  return pieceMap[firstChar] || 'Piece';
}

/**
 * Get piece value in centipawns
 */
function getPieceValue(pieceType: string): number {
  const values: Record<string, number> = {
    'p': 100,
    'n': 320,
    'b': 330,
    'r': 500,
    'q': 900,
    'k': 20000,
  };
  return values[pieceType.toLowerCase()] || 0;
}

/**
 * Detect if a piece is hanging (attacked and insufficiently defended)
 */
function detectHangingPieces(
  game: Chess,
  color: Color
): Array<{ square: Square; piece: string; attackers: Square[]; defenders: Square[] }> {
  const hangingPieces: Array<{ square: Square; piece: string; attackers: Square[]; defenders: Square[] }> = [];
  
  const squares = Object.keys(game.board().flat()) as Square[];
  
  for (const square of squares) {
    const piece = game.get(square);
    if (!piece || piece.color !== color) continue;
    
    // Get attackers of this square
    const attackers = game.attackers(square, color === 'w' ? 'b' : 'w');
    if (attackers.length === 0) continue;
    
    // Get defenders of this square
    const defenders = game.attackers(square, color);
    
    // Piece is hanging if more attackers than defenders, or equal attackers/defenders but attacker is lower value
    const isHanging = attackers.length > defenders.length || 
      (attackers.length > 0 && defenders.length === 0);
    
    if (isHanging) {
      hangingPieces.push({
        square,
        piece: piece.type,
        attackers,
        defenders,
      });
    }
  }
  
  return hangingPieces;
}

/**
 * Detect material change between positions
 */
function detectMaterialChange(
  fenBefore: string,
  fenAfter: string
): { gained: string[]; lost: string[]; netChange: number } {
  const gameBefore = new Chess(fenBefore);
  const gameAfter = new Chess(fenAfter);
  
  const countPieces = (game: Chess) => {
    const counts: Record<string, number> = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
    for (const square of Object.keys(game.board().flat()) as Square[]) {
      const piece = game.get(square);
      if (piece) {
        counts[piece.type.toLowerCase()]++;
      }
    }
    return counts;
  };
  
  const before = countPieces(gameBefore);
  const after = countPieces(gameAfter);
  
  const gained: string[] = [];
  const lost: string[] = [];
  let netChange = 0;
  
  for (const [pieceType, count] of Object.entries(before)) {
    const diff = (after[pieceType] || 0) - count;
    if (diff > 0) {
      for (let i = 0; i < diff; i++) {
        gained.push(pieceType.toUpperCase());
      }
      netChange += diff * getPieceValue(pieceType);
    } else if (diff < 0) {
      for (let i = 0; i < Math.abs(diff); i++) {
        lost.push(pieceType.toUpperCase());
      }
      netChange += diff * getPieceValue(pieceType);
    }
  }
  
  return { gained, lost, netChange };
}

/**
 * Main tactical insight analyzer
 */
export function analyzeTacticalInsights(context: TacticalAnalysisContext): ChessInsight[] {
  const insights: ChessInsight[] = [];
  const { 
    fenBefore, 
    fenAfter, 
    playedMoveUci, 
    playedMoveSan, 
    playerColor,
    moveEvaluation,
    engineAnalysisBefore,
    bestMove,
    principalVariation,
  } = context;
  
  const gameBefore = new Chess(fenBefore);
  const gameAfter = new Chess(fenAfter);
  const opponentColor = playerColor === 'w' ? 'b' : 'w';
  
  // 1. Check for checkmate delivered
  if (moveEvaluation.isCheckmate) {
    insights.push({
      id: generateInsightId(),
      category: 'checkmate-delivered',
      title: 'Checkmate Delivered',
      description: `Played ${playedMoveSan} delivering checkmate.`,
      severity: 'critical',
      confidence: 'high',
      source: 'engine',
      evidence: {
        squares: [playedMoveUci.slice(2, 4)],
        evaluationBefore: moveEvaluation.evaluationBefore.value,
        evaluationAfter: moveEvaluation.evaluationAfter.value,
      },
      relatedMove: playedMoveUci,
    });
    return insights; // Game over, no further insights needed
  }
  
  // 2. Check for stalemate
  if (moveEvaluation.isStalemate) {
    insights.push({
      id: generateInsightId(),
      category: 'stalemate-avoided',
      title: 'Stalemate',
      description: `Played ${playedMoveSan} resulting in stalemate.`,
      severity: 'warning',
      confidence: 'high',
      source: 'engine',
      evidence: {
        squares: [playedMoveUci.slice(2, 4)],
      },
      relatedMove: playedMoveUci,
    });
    return insights;
  }
  
  // 3. Missed forced mate
  if (moveEvaluation.missingMate) {
    insights.push({
      id: generateInsightId(),
      category: 'missed-forced-mate',
      title: 'Missed Forced Checkmate',
      description: `The position had a forced checkmate that was not played. Best move was ${bestMove ? uciToSan(gameBefore, bestMove) : 'unknown'}.`,
      severity: 'critical',
      confidence: 'high',
      source: 'engine',
      evidence: {
        squares: bestMove ? [bestMove.slice(2, 4)] : [],
        principalVariation,
        evaluationBefore: moveEvaluation.evaluationBefore.value,
        evaluationAfter: moveEvaluation.evaluationAfter.value,
        evaluationChange: moveEvaluation.evaluationLoss,
      },
      relatedMove: bestMove,
    });
  }
  
  // 4. Allowed opponent forced mate
  if (moveEvaluation.allowingMate) {
    insights.push({
      id: generateInsightId(),
      category: 'allowed-opponent-mate',
      title: 'Allowed Opponent Forced Checkmate',
      description: `The played move allows the opponent a forced checkmate.`,
      severity: 'critical',
      confidence: 'high',
      source: 'engine',
      evidence: {
        squares: [playedMoveUci.slice(2, 4)],
        evaluationBefore: moveEvaluation.evaluationBefore.value,
        evaluationAfter: moveEvaluation.evaluationAfter.value,
        evaluationChange: moveEvaluation.evaluationLoss,
      },
      relatedMove: playedMoveUci,
    });
  }
  
  // 5. Material change detection
  const materialChange = detectMaterialChange(fenBefore, fenAfter);
  
  if (materialChange.lost.length > 0) {
    const lostPieces = materialChange.lost.join(', ');
    const isCapture = playedMoveSan.includes('x');
    
    if (moveEvaluation.evaluationLossCp > 150) {
      insights.push({
        id: generateInsightId(),
        category: 'material-lost',
        title: isCapture ? 'Unfavorable Capture' : 'Material Lost',
        description: `Lost ${lostPieces}. Evaluation dropped by ${moveEvaluation.evaluationLossCp} cp.`,
        severity: materialChange.netChange < -500 ? 'critical' : 'warning',
        confidence: 'high',
        source: 'engine',
        evidence: {
          squares: [playedMoveUci.slice(2, 4)],
          pieces: materialChange.lost,
          materialChange: materialChange.netChange,
          evaluationBefore: moveEvaluation.evaluationBefore.value,
          evaluationAfter: moveEvaluation.evaluationAfter.value,
          evaluationChange: moveEvaluation.evaluationLoss,
          capturedPiece: isCapture ? materialChange.lost[0] : undefined,
          capturedSquare: playedMoveUci.slice(2, 4),
        },
        relatedMove: playedMoveUci,
      });
    }
  }
  
  if (materialChange.gained.length > 0) {
    const gainedPieces = materialChange.gained.join(', ');
    insights.push({
      id: generateInsightId(),
      category: 'material-gained',
      title: 'Material Gained',
      description: `Gained ${gainedPieces}. Evaluation improved by ${Math.abs(moveEvaluation.evaluationLossCp)} cp.`,
      severity: 'info',
      confidence: 'high',
      source: 'engine',
      evidence: {
        squares: [playedMoveUci.slice(2, 4)],
        pieces: materialChange.gained,
        materialChange: materialChange.netChange,
        evaluationBefore: moveEvaluation.evaluationBefore.value,
        evaluationAfter: moveEvaluation.evaluationAfter.value,
        evaluationChange: moveEvaluation.evaluationLoss,
      },
      relatedMove: playedMoveUci,
    });
  }
  
  // 6. Missed winning capture (significant evaluation loss with material available)
  if (!moveEvaluation.missingMate && moveEvaluation.evaluationLossCp > 100 && !moveEvaluation.allowingMate) {
    // Check if best move was a capture
    if (bestMove) {
      const bestMoveSan = uciToSan(gameBefore, bestMove);
      if (bestMoveSan.includes('x') && bestMove !== playedMoveUci) {
        insights.push({
          id: generateInsightId(),
          category: 'missed-winning-capture',
          title: 'Missed Winning Capture',
          description: `Missed ${bestMoveSan} which wins material.`,
          severity: 'warning',
          confidence: 'medium',
          source: 'engine',
          evidence: {
            squares: [bestMove.slice(2, 4)],
            principalVariation,
            evaluationBefore: moveEvaluation.evaluationBefore.value,
            evaluationAfter: moveEvaluation.evaluationAfter.value,
            evaluationChange: moveEvaluation.evaluationLoss,
          },
          relatedMove: bestMove,
        });
      }
    }
  }
  
  // 7. Piece left en prise (hanging)
  if (engineAnalysisBefore && engineAnalysisBefore.cp !== null) {
    const hangingPieces = detectHangingPieces(gameAfter, playerColor);
    
    // Check if the played move caused a piece to become hanging
    const pieceMovedTo = playedMoveUci.slice(2, 4) as Square;
    
    for (const hanging of hangingPieces) {
      // Only report if it's not the piece that just moved (or if the moved piece is now hanging)
      if (hanging.square !== pieceMovedTo || gameAfter.get(pieceMovedTo)?.type !== hanging.piece) {
        insights.push({
          id: generateInsightId(),
          category: 'piece-left-en-prise',
          title: 'Piece Left En Prise',
          description: `${getPieceName(hanging.piece.toUpperCase())} on ${hanging.square} is attacked and insufficiently defended.`,
          severity: 'warning',
          confidence: 'medium',
          source: 'board_analysis',
          evidence: {
            squares: [hanging.square, ...hanging.attackers],
            pieces: [hanging.piece.toUpperCase()],
          },
          relatedMove: playedMoveUci,
        });
      }
    }
  }
  
  // 8. King safety - check if king is exposed to attack
  const playerKingSquare = gameAfter.board().flat().find((p) => p && p.type === 'k' && p.color === playerColor);
  if (playerKingSquare) {
    // Find the square name for the king
    const squares = Object.keys(gameAfter.board().flat()) as Square[];
    const kingSquare = squares.find(sq => gameAfter.get(sq) === playerKingSquare);
    
    if (kingSquare) {
      const kingAttackers = gameAfter.attackers(kingSquare, opponentColor);
      
      if (kingAttackers.length > 0) {
        // Check if this is a new threat (king wasn't attacked before)
        const prevKingSquare = gameBefore.board().flat().find((p) => p && p.type === 'k' && p.color === playerColor);
        if (prevKingSquare) {
          const prevSquares = Object.keys(gameBefore.board().flat()) as Square[];
          const prevKingSquareIdx = prevSquares.find(sq => gameBefore.get(sq) === prevKingSquare);
          if (prevKingSquareIdx) {
            const prevKingAttackers = gameBefore.attackers(prevKingSquareIdx, opponentColor);
            
            if (kingAttackers.length > prevKingAttackers.length) {
              insights.push({
                id: generateInsightId(),
                category: 'king-exposed',
                title: 'King Exposed to Attack',
                description: `The king on ${kingSquare} is now under attack from ${kingAttackers.length} piece(s).`,
                severity: 'critical',
                confidence: 'high',
                source: 'board_analysis',
                evidence: {
                  squares: [kingSquare, ...kingAttackers],
                  pieces: ['K'],
                },
                relatedMove: playedMoveUci,
              });
            }
          }
        }
      }
    }
  }
  
  // 9. Tactical threat created (move creates a new attack)
  const playedMove = gameAfter.history({ verbose: true }).slice(-1)[0];
  if (playedMove && playedMove.flags.includes('c')) {
    // Capture move
    insights.push({
      id: generateInsightId(),
      category: 'important-piece-captured',
      title: 'Important Piece Captured',
      description: `Played ${playedMoveSan}, capturing ${getPieceName(playedMove.captured?.toUpperCase() || 'piece')}.`,
      severity: 'info',
      confidence: 'high',
      source: 'engine',
      evidence: {
        squares: [playedMove.to],
        pieces: [playedMove.captured?.toUpperCase() || ''],
        evaluationBefore: moveEvaluation.evaluationBefore.value,
        evaluationAfter: moveEvaluation.evaluationAfter.value,
      },
      relatedMove: playedMoveUci,
    });
  }
  
  // 10. Check delivered
  if (gameAfter.isCheck()) {
    const isNewCheck = !gameBefore.isCheck();
    if (isNewCheck) {
      insights.push({
        id: generateInsightId(),
        category: 'check-delivered',
        title: 'Check Delivered',
        description: `Played ${playedMoveSan} delivering check.`,
        severity: 'info',
        confidence: 'high',
        source: 'engine',
        evidence: {
          squares: [playedMoveUci.slice(2, 4)],
        },
        relatedMove: playedMoveUci,
      });
    }
  }
  
  // 11. Forced tactical sequence (deep PV with significant evaluation swings)
  if (principalVariation && principalVariation.length >= 3 && moveEvaluation.evaluationLossCp > 50) {
    insights.push({
      id: generateInsightId(),
      category: 'forced-tactical-sequence',
      title: 'Forced Tactical Sequence',
      description: `Engine sees a forcing sequence: ${principalVariation.slice(0, 4).join(' ')}.`,
      severity: moveEvaluation.evaluationLossCp > 200 ? 'critical' : 'warning',
      confidence: 'medium',
      source: 'engine',
      evidence: {
        principalVariation: principalVariation.slice(0, 6),
        evaluationBefore: moveEvaluation.evaluationBefore.value,
        evaluationAfter: moveEvaluation.evaluationAfter.value,
        evaluationChange: moveEvaluation.evaluationLoss,
      },
      relatedMove: bestMove,
    });
  }
  
  // 12. Draw transition (won to draw, or draw to lost)
  if (moveEvaluation.isDraw && !gameBefore.isDraw()) {
    insights.push({
      id: generateInsightId(),
      category: 'draw-transition',
      title: 'Position Became Drawn',
      description: `The played move transitions the position to a draw.`,
      severity: moveEvaluation.evaluationBefore.value > 0 ? 'warning' : 'info',
      confidence: 'high',
      source: 'engine',
      evidence: {
        evaluationBefore: moveEvaluation.evaluationBefore.value,
        evaluationAfter: moveEvaluation.evaluationAfter.value,
      },
      relatedMove: playedMoveUci,
    });
  }
  
  // Sort insights by severity (critical > warning > info) and confidence
  const severityOrder = { critical: 0, warning: 1, info: 2 };
  const confidenceOrder = { high: 0, medium: 1, low: 2 };
  
  insights.sort((a, b) => {
    if (severityOrder[a.severity] !== severityOrder[b.severity]) {
      return severityOrder[a.severity] - severityOrder[b.severity];
    }
    return confidenceOrder[a.confidence] - confidenceOrder[b.confidence];
  });
  
  // Limit to top 5 insights to avoid overwhelming
  return insights.slice(0, 5);
}

/**
 * Helper to get tactical insights for a move evaluation
 */
export function getTacticalInsightsForMove(
  context: TacticalAnalysisContext
): ChessInsight[] {
  return analyzeTacticalInsights(context);
}

/**
 * Get CSS class for insight severity
 */
export function getInsightSeverityClass(severity: InsightSeverity): string {
  const classes: Record<InsightSeverity, string> = {
    info: 'insight-info',
    warning: 'insight-warning',
    critical: 'insight-critical',
  };
  return classes[severity];
}

/**
 * Get human-readable label for insight category
 */
export function getInsightCategoryLabel(category: InsightCategory): string {
  const labels: Record<InsightCategory, string> = {
    'missed-winning-capture': 'Missed Winning Capture',
    'missed-forced-mate': 'Missed Forced Mate',
    'allowed-opponent-mate': 'Allowed Opponent Mate',
    'missed-tactical-opportunity': 'Missed Tactical Opportunity',
    'tactical-threat-created': 'Tactical Threat Created',
    'tactical-threat-missed': 'Tactical Threat Missed',
    'piece-left-en-prise': 'Piece Left En Prise',
    'piece-insufficiently-defended': 'Piece Insufficiently Defended',
    'king-exposed': 'King Exposed',
    'material-gained': 'Material Gained',
    'material-lost': 'Material Lost',
    'important-piece-captured': 'Important Piece Captured',
    'forced-tactical-sequence': 'Forced Tactical Sequence',
    'check-delivered': 'Check Delivered',
    'checkmate-delivered': 'Checkmate Delivered',
    'stalemate-avoided': 'Stalemate Avoided',
    'draw-transition': 'Draw Transition',
  };
  return labels[category];
}