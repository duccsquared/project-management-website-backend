import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map } from 'rxjs';

/**
 * Removes `password` from every response, however deeply it is nested
 * (`/users`, `?include=owner`, `?include=members.user`, ...).
 */
export function stripPasswords(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripPasswords);
  // Dates and other class instances are passed through untouched.
  if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'password')
      .map(([key, child]) => [key, stripPasswords(child)]),
  );
}

@Injectable()
export class HidePasswordInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(map(stripPasswords));
  }
}
