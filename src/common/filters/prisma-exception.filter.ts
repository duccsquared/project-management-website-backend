import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

/**
 * `meta.target` is typed loosely by Prisma: it can be a string, or a list of
 * column names (Postgres composite constraints). Rendering it with String()
 * would print '[object Object]' for any non-primitive, so handle arrays here.
 */
function formatConstraintTarget(target: unknown): string {
  if (typeof target === 'string') return target;
  if (Array.isArray(target)) return target.map(String).join(', ');
  return 'unknown field';
}

/**
 * Register once in main.ts:
 *   app.useGlobalFilters(new PrismaExceptionFilter());
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter
  implements ExceptionFilter<Prisma.PrismaClientKnownRequestError>
{
  catch(exception: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();

    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Database error';

    switch (exception.code) {
      case 'P2025': // record to update/delete not found
        status = HttpStatus.NOT_FOUND;
        message = 'Record not found';
        break;
      case 'P2002': // unique constraint
        status = HttpStatus.CONFLICT;
        message = `Unique constraint failed on: ${formatConstraintTarget(exception.meta?.target)}`;
        break;
      case 'P2003': // foreign key constraint
        status = HttpStatus.BAD_REQUEST;
        message = 'Foreign key constraint failed: a referenced record does not exist or is still in use';
        break;
      case 'P2000': // value too long
      case 'P2006': // invalid value
      case 'P2007': // data validation error
        status = HttpStatus.BAD_REQUEST;
        message = 'Invalid value for one of the fields';
        break;
    }

    res.status(status).json({ statusCode: status, message });
  }
}
