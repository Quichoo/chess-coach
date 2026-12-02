/**
 * Coaching response validation utilities
 * Validates Eve's JSON responses before storing in state
 */

import type { CoachingResponse } from './coachingContext';

const asString = (value: unknown): string =>
  typeof value === "string" ? value : "";

export interface ValidationResult {
  valid: boolean;
  error?: string;
  data?: CoachingResponse;
}

/**
 * Validate coaching response from Eve
 */
export function validateCoachingResponse(data: unknown): ValidationResult {
  // Check if data is an object
  if (!data || typeof data !== 'object') {
    return { valid: false, error: 'Response is not an object' };
  }

  const response = data as Record<string, unknown>;

  // Check required fields
  const requiredFields = ['explanation', 'whyItMatters', 'learningTakeaway', 'confidence'] as const;
  for (const field of requiredFields) {
    if (!(field in response)) {
      return { valid: false, error: `Missing required field: ${field}` };
    }
    if (typeof response[field] !== 'string') {
      return { valid: false, error: `Field ${field} must be a string` };
    }
    if (response[field].trim() === '') {
      return { valid: false, error: `Field ${field} cannot be empty` };
    }
  }

  // Validate confidence
  const validConfidence = ['high', 'medium', 'low'];
  if (!validConfidence.includes(response.confidence as string)) {
    return { valid: false, error: `Invalid confidence value: ${response.confidence}. Must be high, medium, or low` };
  }

  // Validate optional betterMove
  let betterMove = undefined;
  if (response.betterMove !== undefined && response.betterMove !== null) {
    if (typeof response.betterMove !== 'object') {
      return { valid: false, error: 'betterMove must be an object or null' };
    }
    const bm = response.betterMove as Record<string, unknown>;
    if (!bm.moveSan || typeof bm.moveSan !== 'string') {
      return { valid: false, error: 'betterMove.moveSan must be a string' };
    }
    if (!bm.moveUci || typeof bm.moveUci !== 'string') {
      return { valid: false, error: 'betterMove.moveUci must be a string' };
    }
    if (!bm.explanation || typeof bm.explanation !== 'string') {
      return { valid: false, error: 'betterMove.explanation must be a string' };
    }
    betterMove = {
      moveSan: bm.moveSan,
      moveUci: bm.moveUci,
      explanation: bm.explanation,
    };
  }

  // Validate confidence value
  const confidence = response.confidence as 'high' | 'medium' | 'low';

  const validated: CoachingResponse = {
    explanation: asString(response.explanation),
    whyItMatters: asString(response.whyItMatters),
    betterMove,
    learningTakeaway: asString(response.learningTakeaway),
    confidence,
  };

  return { valid: true, data: validated };
}

/**
 * Parse and validate JSON response from Eve
 */
export function parseAndValidateCoachingResponse(jsonText: string): ValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (e) {
    return { valid: false, error: `Invalid JSON: ${e instanceof Error ? e.message : 'Parse error'}` };
  }

  return validateCoachingResponse(parsed);
}

/**
 * Check if an error is a rate limit (429) error
 * Works with EVE's error structure
 */
export function isRateLimitError(error: unknown): boolean {
  if (!error) return false;
  
  // Check for standard HTTP error with status
  if (error instanceof Response) {
    return error.status === 429;
  }
  
  // Check for fetch-like error with status
  if (error && typeof error === 'object' && 'status' in error) {
    return (error as Record<string, unknown>).status === 429;
  }
  
  // Check for error message containing 429
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    return message.includes('429') || message.includes('rate limit') || message.includes('too many requests');
  }
  
  // Check for EVE-specific error structure
  if (error && typeof error === 'object' && 'cause' in error) {
    return isRateLimitError((error as Record<string, unknown>).cause);
  }
  
  return false;
}

/**
 * Extract Retry-After header value in milliseconds
 */
export function getRetryAfterMs(error: unknown): number | null {
  if (!error) return null;
  
  // Check for Response object with headers
  if (error instanceof Response) {
    const retryAfter = error.headers.get('Retry-After');
    if (retryAfter) {
      const seconds = parseInt(retryAfter, 10);
      if (!isNaN(seconds)) return seconds * 1000;
    }
    return null;
  }
  
  // Check for error with headers
  if (error && typeof error === 'object' && 'headers' in error) {
    const headers = (error as Record<string, unknown>).headers;
    if (headers && typeof headers === 'object') {
      const retryAfter = (headers as Record<string, string>)['Retry-After'] || (headers as Record<string, string>)['retry-after'];
      if (retryAfter) {
        const seconds = parseInt(retryAfter, 10);
        if (!isNaN(seconds)) return seconds * 1000;
      }
    }
    return null;
  }
  
  // Check for EVE-specific error with response
  if (error && typeof error === 'object' && 'response' in error) {
    return getRetryAfterMs((error as Record<string, unknown>).response);
  }
  
  return null;
}