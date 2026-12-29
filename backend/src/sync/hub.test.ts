import { describe, expect, test, vi } from 'vitest';
import { createHub } from './hub.ts';

const change = { id: 'liste', version: 3, memberIds: ['ana'] };

describe('createHub', () => {
  test('prévient chaque appareil des membres, et eux seuls', () => {
    const hub = createHub();
    const [phone, laptop, other] = [vi.fn(), vi.fn(), vi.fn()];
    hub.subscribe('ana', phone);
    hub.subscribe('ana', laptop);
    hub.subscribe('ben', other);

    hub.announce([change]);

    expect(phone.mock.calls).toEqual([[{ id: 'liste', version: 3 }]]);
    expect(laptop.mock.calls).toEqual(phone.mock.calls);
    expect(other).not.toHaveBeenCalled();
  });

  test('ne prévient plus un appareil retiré', () => {
    const hub = createHub();
    const [gone, staying] = [vi.fn(), vi.fn()];
    const leave = hub.subscribe('ana', gone);
    hub.subscribe('ana', staying);

    leave();
    leave();
    hub.announce([change]);

    expect(gone).not.toHaveBeenCalled();
    expect(staying).toHaveBeenCalledOnce();
  });

  test('prévient les autres quand un appareil échoue', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const hub = createHub();
    const next = vi.fn();
    hub.subscribe('ana', () => {
      throw new Error('appareil parti');
    });
    hub.subscribe('ana', next);

    expect(() => hub.announce([change])).not.toThrow();

    expect(next).toHaveBeenCalledOnce();
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  test('signale sa fermeture, même à qui arrive après', () => {
    const hub = createHub();
    const [early, removed, late] = [vi.fn(), vi.fn(), vi.fn()];
    hub.onClose(early);
    hub.onClose(removed)();

    hub.close();
    hub.close();
    hub.onClose(late);

    expect(early).toHaveBeenCalledOnce();
    expect(removed).not.toHaveBeenCalled();
    expect(late).toHaveBeenCalledOnce();
  });
});
