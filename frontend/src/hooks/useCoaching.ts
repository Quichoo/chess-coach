import { useCallback, useEffect, useRef, useState } from 'react';
import { useEveAgent, type EveMessageData } from 'eve/react';
import {
  type CoachingContext,
  type CoachingResponse,
  type CoachingState,
} from '../utils/coachingContext';
import {
  parseAndValidateCoachingResponse,
  validateCoachingResponse,
  isRateLimitError,
  getRetryAfterMs,
} from '../utils/coachingValidation';

const COACHING_TIMEOUT_MS = 30000;

function getLatestReply(data: EveMessageData) {
  for (let i = data.messages.length - 1; i >= 0; i--) {
    const message = data.messages[i];

    if (message.role !== 'assistant') continue;

    const text = message.parts
      .map((part) => (part.type === 'text' ? part.text : ''))
      .join('')
      .trim();

    if (text) return { id: message.id, text };
  }

  return null;
}

export function useCoaching() {
  const { send, reset, data, status } = useEveAgent();

  const [coachingState, setCoachingState] = useState<CoachingState>({
    currentResponse: null,
    isLoading: false,
    error: null,
    lastContext: null,
  });

  const [inFlight, setInFlight] = useState(false);

  const isSessionBusy =
    status === 'submitted' ||
    status === 'streaming' ||
    status === 'resuming';

  const requestIdRef = useRef(0);
  const pendingRequestRef = useRef<string | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const awaitingReplyRef = useRef(false);
  const previousReplyIdRef = useRef<string | null>(null);
  const expectedRequestIdRef = useRef(0);

  const requestExplanation = useCallback(
    async (context: CoachingContext): Promise<CoachingResponse | null> => {
      if (inFlight || isSessionBusy) {
        return null;
      }

      const contextKey = context.fenBefore + '-' + context.playedMoveUci;

      if (
        pendingRequestRef.current === contextKey &&
        coachingState.currentResponse
      ) {
        return coachingState.currentResponse;
      }

      const thisRequestId = ++requestIdRef.current;
      expectedRequestIdRef.current = thisRequestId;
      pendingRequestRef.current = contextKey;

      setInFlight(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      timeoutRef.current = setTimeout(() => {
        controller.abort();
      }, COACHING_TIMEOUT_MS);

      setCoachingState((prev) => ({
        ...prev,
        isLoading: true,
        error: null,
        lastContext: context,
      }));

      try {
        const payload = {
          event: 'coaching.explanation',
          schemaVersion: 1,
          context,
        };

        previousReplyIdRef.current = getLatestReply(data)?.id ?? null;
        awaitingReplyRef.current = true;

        await send(JSON.stringify(payload), {
          signal: controller.signal,
        });

        return null;
      } catch (error: unknown) {
        awaitingReplyRef.current = false;

        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }

        const isRateLimit = isRateLimitError(error);
        let errorMsg: string;

        if (isRateLimit) {
          const retryAfterMs = getRetryAfterMs(error);

          errorMsg = retryAfterMs
            ? `Rate limited. Please wait ${Math.ceil(retryAfterMs / 1000)} seconds before requesting coaching again.`
            : 'Rate limited. Please wait before requesting coaching again.';
        } else if (
          error instanceof DOMException &&
          error.name === 'AbortError'
        ) {
          errorMsg = `Request timed out after ${COACHING_TIMEOUT_MS / 1000} seconds. Please try again.`;
        } else {
          errorMsg =
            error instanceof Error
              ? error.message
              : 'Coaching request failed';
        }

        setCoachingState((prev) => ({
          ...prev,
          isLoading: false,
          error: errorMsg,
        }));

        return null;
      } finally {
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }

        setInFlight(false);

        if (pendingRequestRef.current === contextKey) {
          pendingRequestRef.current = null;
        }

        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    [send, data, coachingState.currentResponse, isSessionBusy, inFlight],
  );

  const askFollowUp = useCallback(
    async (
      question: string,
      context: CoachingContext,
    ): Promise<boolean> => {
      if (inFlight || isSessionBusy) {
        return false;
      }

      setInFlight(true);

      setCoachingState((prev) => ({
        ...prev,
        isLoading: true,
        error: null,
      }));

      const controller = new AbortController();
      abortControllerRef.current = controller;

      timeoutRef.current = setTimeout(() => {
        controller.abort();
      }, COACHING_TIMEOUT_MS);

      try {
        const payload = {
          event: 'coaching.followup',
          schemaVersion: 1,
          question,
          context,
        };

        previousReplyIdRef.current = getLatestReply(data)?.id ?? null;
        awaitingReplyRef.current = true;

        await send(JSON.stringify(payload), {
          signal: controller.signal,
        });

        return true;
      } catch (error: unknown) {
        awaitingReplyRef.current = false;

        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }

        const isRateLimit = isRateLimitError(error);
        let errorMsg: string;

        if (isRateLimit) {
          const retryAfterMs = getRetryAfterMs(error);

          errorMsg = retryAfterMs
            ? `Rate limited. Please wait ${Math.ceil(retryAfterMs / 1000)} seconds before asking a follow-up.`
            : 'Rate limited. Please wait before asking a follow-up.';
        } else if (
          error instanceof DOMException &&
          error.name === 'AbortError'
        ) {
          errorMsg = `Request timed out after ${COACHING_TIMEOUT_MS / 1000} seconds. Please try again.`;
        } else {
          errorMsg =
            error instanceof Error
              ? error.message
              : 'Follow-up request failed';
        }

        setCoachingState((prev) => ({
          ...prev,
          isLoading: false,
          error: errorMsg,
        }));

        return false;
      } finally {
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }

        setInFlight(false);

        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    [send, data, isSessionBusy, inFlight],
  );

  const clearCoaching = useCallback(() => {
    awaitingReplyRef.current = false;

    setCoachingState({
      currentResponse: null,
      isLoading: false,
      error: null,
      lastContext: null,
    });
  }, []);

  const handleCoachingResponse = useCallback((rawResponse: unknown) => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    if (typeof rawResponse === 'string') {
      const validation = parseAndValidateCoachingResponse(rawResponse);

      if (!validation.valid || !validation.data) {
        setCoachingState((prev) => ({
          ...prev,
          isLoading: false,
          error: 'Invalid coaching response: ' + validation.error,
        }));
        return;
      }

      const data = validation.data;

      setCoachingState((prev) => ({
        ...prev,
        currentResponse: {
          ...data,
          context: prev.lastContext,
        },
        isLoading: false,
        error: null,
      }));

      return;
    }

    if (typeof rawResponse === 'object' && rawResponse !== null) {
      const validation = validateCoachingResponse(
        rawResponse as Record<string, unknown>,
      );

      if (!validation.valid || !validation.data) {
        setCoachingState((prev) => ({
          ...prev,
          isLoading: false,
          error: 'Invalid coaching response: ' + validation.error,
        }));
        return;
      }

      const data = validation.data;

      setCoachingState((prev) => ({
        ...prev,
        currentResponse: {
          ...data,
          context: prev.lastContext,
        },
        isLoading: false,
        error: null,
      }));

      return;
    }

    setCoachingState((prev) => ({
      ...prev,
      isLoading: false,
      error: 'Invalid response format from coaching service',
    }));
  }, []);

  // Pass the agent's finished reply to the response handler.
  useEffect(() => {
    if (!awaitingReplyRef.current || isSessionBusy) return;

    if (status === 'error') {
      awaitingReplyRef.current = false;
      setCoachingState((prev) => ({
        ...prev,
        isLoading: false,
        error: 'Coaching request failed',
      }));
      return;
    }

    const reply = getLatestReply(data);

    if (!reply || reply.id === previousReplyIdRef.current) return;

    // Stale response protection: if a new request was started after this one,
    // expectedRequestIdRef will have been incremented. Since we can't pass
    // request IDs through Eve, we rely on the fact that only one request
    // is in-flight at a time, and the check above ensures we don't double-process.
    // The requestIdRef increments on each new request; if a response arrives
    // after a newer request was sent, it would have been processed by the
    // new request's awaitingReplyRef already. This is best-effort without
    // backend request ID support.
    awaitingReplyRef.current = false;

    // Remove a Markdown code fence if the agent wrapped its JSON in one.
    handleCoachingResponse(
      reply.text.replace(/^```(?:json)?\s*|\s*```$/g, ''),
    );
  }, [data, status, isSessionBusy, handleCoachingResponse]);

  const resetCoaching = useCallback(() => {
    awaitingReplyRef.current = false;
    previousReplyIdRef.current = null;
    expectedRequestIdRef.current = 0;

    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    abortControllerRef.current?.abort();
    abortControllerRef.current = null;

    requestIdRef.current++;
    pendingRequestRef.current = null;

    reset();

    setCoachingState({
      currentResponse: null,
      isLoading: false,
      error: null,
      lastContext: null,
    });

    setInFlight(false);
  }, [reset]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }

      abortControllerRef.current?.abort();
    };
  }, []);

  return {
    ...coachingState,
    isReady: !inFlight && !isSessionBusy,
    sessionBusy: isSessionBusy,
    requestExplanation,
    askFollowUp,
    clearCoaching,
    resetCoaching,
    handleCoachingResponse,
  };
}