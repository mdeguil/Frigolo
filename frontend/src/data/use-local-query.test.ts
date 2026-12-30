// Sans `indexedDB`, `liveQuery` ne lance aucune lecture.
import 'fake-indexeddb/auto';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { eraseLocalDatabase, NO_LIMIT, openLocalDatabase } from './local-database';
import { useScreenQuery } from './use-local-query';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const wait = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));

test('charge, puis rend les données', async () => {
  const query = () => Promise.resolve('courses');

  const { result } = renderHook(() => useScreenQuery(query));
  expect(result.current).toEqual({ status: 'loading' });
  await wait(0);

  expect(result.current).toEqual({ status: 'ready', data: 'courses', isOutdated: false });
});

test('sans réponse après 5 s, est en erreur, puis rend ce qui arrive', async () => {
  let answer = (_: string) => {};
  const promise = new Promise<string>((resolve) => {
    answer = resolve;
  });
  const query = () => promise;
  const { result } = renderHook(() => useScreenQuery(query));

  await wait(4_999);
  expect(result.current).toEqual({ status: 'loading' });
  await wait(1);
  expect(result.current).toEqual({ status: 'error' });

  await act(async () => answer('courses'));
  await wait(0);
  expect(result.current).toEqual({ status: 'ready', data: 'courses', isOutdated: false });
});

test('une première lecture en échec est une erreur', async () => {
  const query = () => Promise.reject(new Error('base illisible'));

  const { result } = renderHook(() => useScreenQuery(query));
  await wait(0);

  expect(result.current).toEqual({ status: 'error' });
});

test('garde les données d’avant quand la relecture échoue', async () => {
  vi.useRealTimers();
  const db = openLocalDatabase('ana');
  let fails = false;
  const query = async () => {
    const count = await db.lists.count();
    if (fails) throw new Error('base illisible');
    return count;
  };
  const { result } = renderHook(() => useScreenQuery(query));
  await vi.waitFor(() => expect(result.current.status).toBe('ready'));

  fails = true;
  await act(() => db.lists.add({ id: 'a', name: 'a', createdAt: '', deletedAt: null, version: 0 }));

  // `0` est une vraie réponse, pas une absence.
  await vi.waitFor(() =>
    expect(result.current).toEqual({ status: 'ready', data: 0, isOutdated: true }),
  );
  await eraseLocalDatabase('ana', NO_LIMIT);
});
