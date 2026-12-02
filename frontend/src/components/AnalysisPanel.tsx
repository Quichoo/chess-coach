import type { ChessAnalysis } from '../hooks/useChessAnalysis';
import type { MoveEvaluationResult } from '../utils/moveClassification';
import type { ChessInsight } from '../utils/tacticalInsightAnalyzer';
import type { CoachingResponse } from '../utils/coachingContext';
import { getClassificationLabel, getClassificationColorClass, formatPlayerEvaluation } from '../utils/moveClassification';
import { getInsightSeverityClass, getInsightCategoryLabel } from '../utils/tacticalInsightAnalyzer';
import './AnalysisPanel.css';

interface AnalysisPanelProps {
  analysis: ChessAnalysis;
  isReady: boolean;
  onAnalyze: (fen: string) => void;
  currentFen: string;
  moveEvaluation?: MoveEvaluationResult | null;
  isEvaluating?: boolean;
  evaluationError?: string | null;
  tacticalInsights?: ChessInsight[] | null;
  isAnalyzing?: boolean;
  analysisError?: string | null;
  coachingResponse?: CoachingResponse | null;
  isCoachingLoading?: boolean;
  coachingError?: string | null;
  onAskCoaching?: (question: string) => void;
  onClearCoaching?: () => void;
}

export default function AnalysisPanel({ 
  analysis, 
  isReady, 
  onAnalyze, 
  currentFen,
  moveEvaluation,
  isEvaluating,
  evaluationError,
  tacticalInsights,
  isAnalyzing,
  analysisError,
  coachingResponse,
  isCoachingLoading,
  coachingError,
  onAskCoaching,
  onClearCoaching,
}: AnalysisPanelProps) {
  const { bestMove, evaluation, mate, depth, pv, isLoading, error } = analysis;

  const formatEngineEvaluation = () => {
    if (mate !== null) {
      const side = mate > 0 ? 'White' : 'Black';
      return `Mate in ${Math.abs(mate)} for ${side}`;
    }
    if (evaluation !== null) {
      const cp = evaluation;
      const pawns = (Math.abs(cp) / 100).toFixed(2);
      const side = cp > 0 ? 'White' : cp < 0 ? 'Black' : 'Equal';
      return `${side} +${pawns} (${cp} cp)`;
    }
    return '—';
  };

  const formatBestMove = () => {
    if (!bestMove) return '—';
    return bestMove;
  };

  const formatPV = () => {
    if (!pv || pv.length === 0) return '—';
    return pv.join(' ');
  };

  // Move evaluation display
  const showMoveEvaluation = moveEvaluation && !isEvaluating && !evaluationError;

  // Tactical insights display
  const showTacticalInsights = tacticalInsights && tacticalInsights.length > 0 && !isAnalyzing && !analysisError;

  // Coaching display
  const showCoaching = coachingResponse && !isCoachingLoading && !coachingError;

  return (
    <div className="analysis-panel">
      <div className="analysis-header">
        <h3>Stockfish Analysis</h3>
        <span className={`analysis-status ${isReady ? 'ready' : 'loading'}`}>
          {isReady ? 'Ready' : 'Loading engine…'}
        </span>
      </div>

      {error && (
        <div className="analysis-error" role="alert">
          {error}
        </div>
      )}

      {evaluationError && (
        <div className="analysis-error" role="alert">
          {evaluationError}
        </div>
      )}

      {analysisError && (
        <div className="analysis-error" role="alert">
          {analysisError}
        </div>
      )}

      {coachingError && (
        <div className="analysis-error" role="alert">
          {coachingError}
        </div>
      )}

      {showMoveEvaluation && (
        <div className="move-evaluation-section">
          <div className="move-evaluation-header">
            <h4>Move Evaluation</h4>
            <span className={`classification-badge ${getClassificationColorClass(moveEvaluation.classification)}`}>
              {getClassificationLabel(moveEvaluation.classification)}
            </span>
          </div>

          <div className="move-evaluation-grid">
            <div className="analysis-item">
              <label>Played Move</label>
              <span className="played-move">{moveEvaluation.playedMove}</span>
            </div>

            <div className="analysis-item">
              <label>Best Move</label>
              <span className="best-move">{moveEvaluation.bestMove || '—'}</span>
            </div>

            <div className="analysis-item">
              <label>Eval Before</label>
              <span>{formatPlayerEvaluation(moveEvaluation.evaluationBefore)}</span>
            </div>

            <div className="analysis-item">
              <label>Eval After</label>
              <span>{formatPlayerEvaluation(moveEvaluation.evaluationAfter)}</span>
            </div>

            <div className="analysis-item">
              <label>Evaluation Loss</label>
              <span className="evaluation-loss">
                {moveEvaluation.evaluationLossCp > 0 ? '+' : ''}{moveEvaluation.evaluationLossCp} cp ({moveEvaluation.evaluationLoss.toFixed(2)} pawns)
              </span>
            </div>

            <div className="analysis-item">
              <label>Depth</label>
              <span>{moveEvaluation.depth > 0 ? moveEvaluation.depth : '—'}</span>
            </div>

            {moveEvaluation.missingMate && (
              <div className="analysis-item mate-warning">
                <label>⚠ Missed forced mate!</label>
                <span>The position had a forced checkmate that was not played.</span>
              </div>
            )}

            {moveEvaluation.allowingMate && (
              <div className="analysis-item mate-warning">
                <label>⚠ Allowed forced mate!</label>
                <span>The move allows the opponent a forced checkmate.</span>
              </div>
            )}

            {moveEvaluation.isCheckmate && (
              <div className="analysis-item checkmate-notice">
                <label>Checkmate!</label>
                <span>This move delivers checkmate.</span>
              </div>
            )}

            {moveEvaluation.isStalemate && (
              <div className="analysis-item stalemate-notice">
                <label>Stalemate</label>
                <span>This move results in stalemate.</span>
              </div>
            )}
          </div>
        </div>
      )}

      {showTacticalInsights && (
        <div className="tactical-insights-section">
          <div className="tactical-insights-header">
            <h4>Tactical Insights</h4>
          </div>
          <div className="tactical-insights-list">
            {tacticalInsights.map((insight) => (
              <div key={insight.id} className={`tactical-insight ${getInsightSeverityClass(insight.severity)}`}>
                <div className="insight-header">
                  <span className="insight-category">{getInsightCategoryLabel(insight.category)}</span>
                  <span className={`insight-severity ${getInsightSeverityClass(insight.severity)}`}>
                    {insight.severity.toUpperCase()}
                  </span>
                  <span className={`insight-confidence ${insight.confidence}`}>
                    {insight.confidence}
                  </span>
                </div>
                <div className="insight-description">
                  {insight.description}
                </div>
                {insight.relatedMove && (
                  <div className="insight-move">
                    <strong>Related move:</strong> {insight.relatedMove}
                  </div>
                )}
                {insight.evidence && insight.evidence.principalVariation && (
                  <div className="insight-variation">
                    <strong>PV:</strong> {insight.evidence.principalVariation.join(' ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {showCoaching && (
        <div className="coaching-section">
          <div className="coaching-header">
            <h4>Coach Explanation</h4>
            {coachingResponse.confidence && (
              <span className={`coaching-confidence ${coachingResponse.confidence}`}>
                {coachingResponse.confidence}
              </span>
            )}
          </div>
          <div className="coaching-content">
            <div className="coaching-item">
              <label>What happened</label>
              <p>{coachingResponse.explanation}</p>
            </div>
            <div className="coaching-item">
              <label>Why it matters</label>
              <p>{coachingResponse.whyItMatters}</p>
            </div>
            {coachingResponse.betterMove && (
              <div className="coaching-item">
                <label>Better move</label>
                <p>{coachingResponse.betterMove.moveSan}: {coachingResponse.betterMove.explanation}</p>
              </div>
            )}
            <div className="coaching-item">
              <label>Learning takeaway</label>
              <p>{coachingResponse.learningTakeaway}</p>
            </div>
          </div>
          <div className="coaching-actions">
            <button
              className="coaching-followup-button"
              onClick={() => {
                const question = prompt('Ask the coach a follow-up question:');
                if (question && onAskCoaching) {
                  onAskCoaching(question);
                }
              }}
              disabled={isCoachingLoading}
            >
              Ask follow-up
            </button>
            <button
              className="coaching-clear-button"
              onClick={onClearCoaching}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {coachingError && (
        <div className="analysis-error" role="alert">
          {coachingError}
        </div>
      )}

      {isCoachingLoading && (
        <div className="coaching-loading">
          <div className="analysis-spinner" aria-label="Coaching in progress" />
          <p>Getting coaching explanation…</p>
        </div>
      )}

      {!showMoveEvaluation && !showTacticalInsights && !showCoaching && !isCoachingLoading && (
        <div className="analysis-empty-state">
          <p>Play a move to see evaluation and tactical insights.</p>
        </div>
      )}

      <div className="analysis-grid">
        <div className="analysis-item">
          <label>Evaluation</label>
          <span>{formatEngineEvaluation()}</span>
        </div>

        <div className="analysis-item">
          <label>Best Move</label>
          <span className="best-move">{formatBestMove()}</span>
        </div>

        <div className="analysis-item">
          <label>Depth</label>
          <span>{depth > 0 ? depth : '—'}</span>
        </div>

        <div className="analysis-item">
          <label>Principal Variation</label>
          <span className="pv">{formatPV()}</span>
        </div>
      </div>

      <div className="analysis-actions">
        <button
          className="analyze-button"
          onClick={() => onAnalyze(currentFen)}
          disabled={isLoading || !isReady}
          aria-busy={isLoading}
        >
          {isLoading ? 'Analyzing…' : 'Analyze Position'}
        </button>
        
        {isLoading && (
          <div className="analysis-spinner" aria-label="Analysis in progress" />
        )}
      </div>

      {!isReady && (
        <p className="analysis-note">
          Initializing Stockfish WASM engine… This may take a few seconds on first load.
        </p>
      )}
    </div>
  );
}