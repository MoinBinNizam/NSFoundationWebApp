import { Types } from 'mongoose';
import { createError } from '../middlewares/error.js';

/** Validate that a string is a well-formed MongoDB ObjectId. */
export function assertValidObjectId(id: unknown, label = 'record ID'): string {
  if (typeof id !== 'string' || !id.trim() || !Types.ObjectId.isValid(id.trim())) {
    throw createError(`Invalid ${label}.`, 400);
  }
  return id.trim();
}

/** Parse and validate a finite strictly positive number (> 0). */
export function assertPositiveNumber(value: unknown, label = 'amount'): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    throw createError(`${label} must be a positive number greater than 0.`, 400);
  }
  return num;
}

/** Parse and validate a finite non-negative number (>= 0). */
export function assertNonNegativeNumber(value: unknown, label = 'amount'): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw createError(`${label} must be a valid non-negative number.`, 400);
  }
  return num;
}

/** Parse and validate an integer within [min, max]. */
export function assertIntegerRange(value: unknown, min: number, max: number, label = 'value'): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw createError(`${label} must be an integer between ${min} and ${max}.`, 400);
  }
  return num;
}

/** Validate a YYYY-MM month string. */
export function assertYearMonth(value: unknown, label = 'month'): string {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value.trim())) {
    throw createError(`${label} must be in YYYY-MM format.`, 400);
  }
  return value.trim();
}
