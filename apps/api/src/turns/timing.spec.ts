import { readTiming, TurnTiming } from './timing.js';

/** A clock that only moves when told to. */
function fakeClock() {
  let now = 1_000;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

describe('TurnTiming', () => {
  it('times the sandbox, the first token and the whole turn', () => {
    const clock = fakeClock();
    const timing = new TurnTiming(undefined, clock.now);

    clock.advance(1_200);
    timing.sandboxReady();
    clock.advance(3_000);
    timing.firstToken();
    clock.advance(500);
    timing.firstToken(); // only the first one counts
    clock.advance(4_500);

    expect(timing.summary()).toEqual({
      sandboxReadyMs: 1_200,
      firstTokenMs: 4_200,
      totalMs: 9_200,
    });
  });

  it('adds a turn continued after a question to the time before it', () => {
    const clock = fakeClock();
    // The reply worked for 8 s until its question. However long the user
    // took to answer, the next turn starts from there.
    const before = {
      sandboxReadyMs: 1_200,
      firstTokenMs: 4_200,
      totalMs: 8_000,
    };
    const timing = new TurnTiming(before, clock.now);

    clock.advance(100);
    timing.sandboxReady();
    clock.advance(900);
    timing.firstToken();
    clock.advance(2_000);

    expect(timing.summary()).toEqual({
      sandboxReadyMs: 1_200,
      firstTokenMs: 4_200,
      totalMs: 11_000,
    });
  });
});

describe('readTiming', () => {
  it('reads the timing from a reply’s metadata', () => {
    expect(readTiming({ model: 'm', timing: { totalMs: 5 } })).toEqual({
      totalMs: 5,
    });
    expect(readTiming({ model: 'm' })).toBeUndefined();
    expect(readTiming({ timing: { totalMs: '5' } })).toBeUndefined();
    expect(readTiming(null)).toBeUndefined();
    expect(readTiming(undefined)).toBeUndefined();
  });
});
