import { describeLastUsed } from './last-used';

// Local times (the phone's time zone), so the test passes in any zone.
const now = new Date(2026, 11, 1, 18, 0).getTime(); // 1 Dec 2026, 18:00

describe('describeLastUsed', () => {
  it('today', () => {
    const at = new Date(2026, 11, 1, 0, 5).getTime();
    expect(describeLastUsed(at, now, 'en')).toEqual({ day: 'today', time: '12:05 AM' });
  });

  it('yesterday, also across a month', () => {
    const at = new Date(2026, 10, 30, 14, 3).getTime();
    expect(describeLastUsed(at, now, 'en')).toEqual({ day: 'yesterday', time: '2:03 PM' });
  });

  it('an older date this year, without the year', () => {
    const at = new Date(2026, 10, 3, 14, 3).getTime();
    expect(describeLastUsed(at, now, 'en')).toEqual({
      day: 'date',
      date: 'Nov 3',
      time: '2:03 PM',
    });
  });

  it('another year, with the year', () => {
    const at = new Date(2025, 11, 31, 9, 0).getTime();
    expect(describeLastUsed(at, now, 'en')).toMatchObject({ day: 'date', date: 'Dec 31, 2025' });
  });

  it('in Hebrew: a 24-hour clock and Hebrew month names', () => {
    const at = new Date(2026, 10, 3, 14, 3).getTime();
    expect(describeLastUsed(at, now, 'he')).toEqual({
      day: 'date',
      date: '3 בנוב׳',
      time: '14:03',
    });
  });
});
