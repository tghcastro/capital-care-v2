import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../mocks/server';
import { mockApi, renderPage } from './testkit';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-16T12:00:00') });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Transactions page error reference', () => {
  it('EH14 a failed load shows the generic message with the reference', async () => {
    mockApi();
    server.use(
      http.get('/transactions', () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Internal Server Error',
            status: 500,
            detail: 'Something went wrong',
            instance: '/transactions?month=2026-11',
            reference: '3f2b8c1e-5d4a-4b6f-9e21-7c0d8a9b1e44',
          },
          { status: 500 }
        )
      )
    );

    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong (reference: 3f2b8c1e-5d4a-4b6f-9e21-7c0d8a9b1e44)'
    );
  });
});
