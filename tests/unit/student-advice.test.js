import { describe, expect, it } from 'vitest';
import { FEATURE_NAMES } from '../../src/ml/config.js';
import { suggestActions } from '../../src/services/recommendations.js';
import {
  MIDTERM_NOTE,
  PROTOTYPE_NOTE,
  studentActions,
  studentLevel,
  studentNumbers,
  studentReasons,
  studentStatus,
} from '../../src/services/student-advice.js';

const OTHER = { code: 'XX 101', name: 'Another Subject' };
const worse = (feature) => ({ feature, direction: 'worse' });
const better = (feature) => ({ feature, direction: 'better' });
const actionFor = (feature, subject) =>
  studentActions({ riskLevel: 'Average', reasons: [worse(feature)], subject })[0];

describe('studentLevel', () => {
  it.each([
    ['Excellent', 'On track for honors', '1.00–1.50'],
    ['Good', 'Doing well', '1.75–2.25'],
    ['Average', 'Passing, but close to the line', '2.50–3.00'],
    ['At-Risk', 'Needs attention', 'Above 3.00'],
  ])('shows %s students "%s" and the range %s', (riskLevel, label, range) => {
    expect(studentLevel(riskLevel)).toEqual({ label, range });
  });

  it('answers null for a level it does not know, and for no level', () => {
    expect(studentLevel('Gone')).toBeNull();
    expect(studentLevel(null)).toBeNull();
  });
});

describe('studentReasons', () => {
  it('speaks to the student and compares with students who are doing well', () => {
    const [a, b, c] = studentReasons([
      worse('attendance_rate'),
      worse('prelim_grade'),
      better('quiz_avg'),
    ]);
    expect(a.text).toBe(
      'Compared with students who are doing well in CC 316, your attendance is lower.',
    );
    expect(b.text).toBe(
      'Compared with students who are doing well in CC 316, your early-term grade is weaker.',
    );
    expect(c.text).toBe(
      'Compared with students who are doing well in CC 316, your quiz average is higher.',
    );
  });

  it('has a sentence for every input, in both directions, with no numbers in it', () => {
    for (const feature of FEATURE_NAMES) {
      for (const make of [worse, better]) {
        const [reason] = studentReasons([make(feature)]);
        expect(reason.text).toMatch(/^Compared with students who are doing well in CC 316, you/);
        expect(reason.text).toMatch(/\.$/);
        expect(reason.text.replace('CC 316', '')).not.toMatch(
          /\d|%|vote|typical Good student|fail/i,
        );
      }
    }
  });

  it('gives only the input, its direction and the sentence', () => {
    const saved = {
      ...worse('midterm_grade'),
      label: 'Midterm grade',
      value: 4.1,
      reference: 2.05,
      text: 'Adviser wording.',
    };
    expect(studentReasons([saved])).toEqual([
      {
        feature: 'midterm_grade',
        direction: 'worse',
        text: 'Compared with students who are doing well in CC 316, your midterm grade is weaker.',
      },
    ]);
  });

  it('shows at most three, skips inputs it does not know, and names the subject it is given', () => {
    const many = [
      worse('attendance_rate'),
      worse('gone'),
      worse('prelim_grade'),
      worse('quiz_avg'),
      worse('participation'),
    ];
    const reasons = studentReasons(many, { subject: OTHER });
    expect(reasons.map((r) => r.feature)).toEqual(['attendance_rate', 'prelim_grade', 'quiz_avg']);
    for (const r of reasons) expect(r.text).toContain('XX 101');
  });

  it('answers an empty list when there is nothing to say', () => {
    expect(studentReasons([])).toEqual([]);
    expect(studentReasons(undefined)).toEqual([]);
  });
});

describe('studentActions', () => {
  it.each([
    [
      'attendance_rate',
      'Try to attend every CC 316 class. If something keeps you away, tell your adviser.',
    ],
    [
      'prelim_grade',
      'Review the topics from the early weeks of the term and ask for a catch-up session.',
    ],
    ['midterm_grade', 'Review the topics from the midterm exam and ask for a catch-up session.'],
    ['quiz_avg', 'Practice more quiz questions on the topics you missed.'],
    [
      'activity_avg',
      'Check for CC 316 activities you have not submitted and agree on a date with your adviser.',
    ],
    ['study_hours_week', 'Plan a weekly study schedule for CC 316.'],
    ['prev_gwa', 'Talk to your adviser if you need extra support.'],
    ['participation', 'Join class discussions and check in with your instructor.'],
  ])('has a student version of the %s rule', (feature, text) => {
    expect(actionFor(feature)).toEqual({ feature, text });
  });

  it('starts an At-Risk student with a talk to the adviser, then one item per worse reason', () => {
    const items = studentActions({
      riskLevel: 'At-Risk',
      reasons: [worse('prelim_grade'), worse('attendance_rate'), worse('quiz_avg')],
    });
    expect(items).toHaveLength(3);
    expect(items[0]).toEqual({
      feature: null,
      text: 'Talk to your adviser this week and agree on a plan together.',
    });
    expect(items.slice(1).map((i) => i.feature)).toEqual(['prelim_grade', 'attendance_rate']);
  });

  it('keeps going when an Average student has nothing that stands out', () => {
    const [item] = studentActions({ riskLevel: 'Average', reasons: [] });
    expect(item).toEqual({
      feature: null,
      text: 'Nothing stands out yet. Keep checking your CC 316 results each week.',
    });
  });

  it.each(['Excellent', 'Good'])('tells a %s student to keep it up', (riskLevel) => {
    expect(studentActions({ riskLevel, reasons: [better('quiz_avg')] })).toEqual([
      { feature: null, text: 'Keep it up, and keep checking each week.' },
    ]);
  });

  it('ignores strengths and does not repeat an item', () => {
    const items = studentActions({
      riskLevel: 'Average',
      reasons: [better('attendance_rate'), worse('quiz_avg'), worse('quiz_avg')],
    });
    expect(items.map((i) => i.feature)).toEqual(['quiz_avg']);
  });

  it('names the subject it is given', () => {
    expect(actionFor('study_hours_week', OTHER).text).toBe(
      'Plan a weekly study schedule for XX 101.',
    );
  });

  it('suggests for the same inputs as the adviser version, so the two never drift apart', () => {
    for (const riskLevel of ['At-Risk', 'Average', 'Good']) {
      const reasons = FEATURE_NAMES.map(worse);
      expect(studentActions({ riskLevel, reasons }).map((i) => i.feature)).toEqual(
        suggestActions({ riskLevel, reasons }).map((a) => a.feature),
      );
    }
  });

  it('gives 1 to 3 short items and never the words "likely to fail"', () => {
    for (const riskLevel of ['Excellent', 'Good', 'Average', 'At-Risk']) {
      for (const reasons of [[], FEATURE_NAMES.map(worse), FEATURE_NAMES.map(better)]) {
        const items = studentActions({ riskLevel, reasons });
        expect(items.length).toBeGreaterThanOrEqual(1);
        expect(items.length).toBeLessThanOrEqual(3);
        for (const i of items) expect(i.text).not.toMatch(/fail|%|vote/i);
      }
    }
  });
});

describe('studentNumbers', () => {
  it('shows attendance, prelim, midterm, quiz and activity, and nothing else', () => {
    expect(
      studentNumbers({
        attendance_rate: '62.5',
        study_hours_week: 4,
        prelim_grade: 3.25,
        midterm_grade: null,
        quiz_avg: 61,
        activity_avg: 70,
        prev_gwa: 3,
        participation: 4,
      }),
    ).toEqual([
      { feature: 'attendance_rate', label: 'Attendance', value: 62.5, unit: '%' },
      { feature: 'prelim_grade', label: 'Early-term grade', value: 3.25, unit: '' },
      { feature: 'midterm_grade', label: 'Midterm grade', value: null, unit: '' },
      { feature: 'quiz_avg', label: 'Quiz average', value: 61, unit: '%' },
      { feature: 'activity_avg', label: 'Activity average', value: 70, unit: '%' },
    ]);
  });

  it('answers null for every number when there is no record', () => {
    for (const n of studentNumbers(undefined)) expect(n.value).toBeNull();
  });
});

describe('studentStatus', () => {
  it('keeps only the student fields, even when the saved reason has adviser numbers', () => {
    const payload = studentStatus({
      riskLevel: 'At-Risk',
      topFactors: [
        {
          feature: 'attendance_rate',
          direction: 'worse',
          value: 40,
          reference: 90,
          text: 'Attendance is 40%, worse than the 90% of a typical Good student.',
        },
      ],
      record: {
        attendance_rate: 40,
        prelim_grade: 4,
        midterm_grade: 3,
        quiz_avg: 50,
        activity_avg: 55,
      },
    });

    expect(payload.level).toEqual({ label: 'Needs attention', range: 'Above 3.00' });
    expect(payload.reasons).toEqual([
      {
        feature: 'attendance_rate',
        direction: 'worse',
        text: 'Compared with students who are doing well in CC 316, your attendance is lower.',
      },
    ]);
    expect(payload.note).toBe(PROTOTYPE_NOTE);
    expect(payload.midtermNote).toBeNull();
    expect(payload.term).toBeNull();
    expect(payload.scoredAt).toBeNull();
    expect(payload).not.toHaveProperty('probabilities');
    expect(JSON.stringify(payload)).not.toMatch(/40%|90%|typical Good student|likely to fail/i);
  });

  it('passes through the term and the scored date for the student page heading', () => {
    const payload = studentStatus({
      riskLevel: 'Good',
      topFactors: [],
      record: {},
      term: { schoolYear: '2026-2027', semester: '1st' },
      scoredAt: '2026-12-16T04:00:00.000Z',
    });
    expect(payload.term).toEqual({ schoolYear: '2026-2027', semester: '1st' });
    expect(payload.scoredAt).toBe('2026-12-16T04:00:00.000Z');
  });

  it('adds the midterm note when that grade is not in yet', () => {
    const payload = studentStatus({
      riskLevel: 'Average',
      topFactors: [],
      record: {
        attendance_rate: 80,
        prelim_grade: 2.5,
        midterm_grade: null,
        quiz_avg: 70,
        activity_avg: 75,
      },
    });
    expect(payload.midtermNote).toBe(MIDTERM_NOTE);
  });
});
