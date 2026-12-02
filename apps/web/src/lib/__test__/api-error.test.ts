import { ApiError, createApiClient } from '@capital-care/shared';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '../../mocks/server';

const client = createApiClient({
  baseUrl: '',
  getAccessToken: () => 'test-token',
  refreshAccessToken: () => Promise.resolve(null),
});

async function failure(): Promise<ApiError> {
  try {
    await client.listAccounts();
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('the call did not fail');
}

describe('ApiError', () => {
  it('EH12 a 500 with a reference throws its status, reference and the message with the reference', async () => {
    server.use(
      http.get('/accounts', () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Internal Server Error',
            status: 500,
            detail: 'Something went wrong',
            reference: 'abc-123',
          },
          { status: 500 }
        )
      )
    );

    const error = await failure();

    expect(error.status).toBe(500);
    expect(error.reference).toBe('abc-123');
    expect(error.message).toBe('Something went wrong (reference: abc-123)');
  });

  it('EH13 an error without a reference keeps its detail', async () => {
    server.use(
      http.get('/accounts', () =>
        HttpResponse.json({ type: 'NotFoundError', detail: 'Account not found' }, { status: 404 })
      )
    );

    const error = await failure();

    expect(error.status).toBe(404);
    expect(error.reference).toBeUndefined();
    expect(error.message).toBe('Account not found');
  });

  it('EH13 an error with no detail says Something went wrong', async () => {
    server.use(http.get('/accounts', () => new HttpResponse('upstream down', { status: 502 })));

    const error = await failure();

    expect(error.status).toBe(502);
    expect(error.reference).toBeUndefined();
    expect(error.message).toBe('Something went wrong');
  });
});
