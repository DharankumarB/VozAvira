import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny, z } from 'zod';
import { validationFailed } from '../utils/errors.js';

interface ValidationSchemas {
  params?: ZodTypeAny;
  query?: ZodTypeAny;
  body?: ZodTypeAny;
}

function formatIssues(error: z.ZodError): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.join('.') || '(root)',
    message: issue.message,
  }));
}

/**
 * Validates params/query/body with Zod and stores the parsed (coerced,
 * stripped-to-schema, unknown-key-rejecting where .strict()) values on
 * req.validated. Handlers must read input from there — never raw req.body.
 */
export function validate(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const params = schemas.params ? schemas.params.parse(req.params) : req.params;
      const query = schemas.query ? schemas.query.parse(req.query) : req.query;
      const body = schemas.body ? schemas.body.parse(req.body ?? {}) : req.body;
      req.validated = { params, query, body };
      next();
    } catch (error) {
      next(validationFailed('Request validation failed.', formatIssues(error as z.ZodError)));
    }
  };
}

export function validatedBody<T>(req: Request): T {
  return (req.validated?.body ?? {}) as T;
}

export function validatedQuery<T>(req: Request): T {
  return (req.validated?.query ?? {}) as T;
}

export function validatedParams<T>(req: Request): T {
  return (req.validated?.params ?? {}) as T;
}
