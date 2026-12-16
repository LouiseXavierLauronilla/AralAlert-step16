import { describe, expect, it } from 'vitest';
import { FEATURES, RISK_LEVELS } from '../../src/ml/config.js';
import { generateDataset, toCsv } from '../../scripts/generate-dataset-v1.js';

const rows = generateDataset({ rows: 800, seed: 11 });

function mean(values) {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

describe('generateDataset', () => {
  it('makes the requested number of students plus about 1% duplicate rows', () => {
    expect(rows.length).toBeGreaterThanOrEqual(800);
    expect(rows.length).toBeLessThanOrEqual(816);
  });

  it('is the same every time for the same seed', () => {
    expect(generateDataset({ rows: 50, seed: 5 })).toEqual(generateDataset({ rows: 50, seed: 5 }));
  });

  it('keeps every value inside its allowed range', () => {
    for (const row of rows) {
      for (const f of FEATURES) {
        const v = row[f.name];
        if (v === null) {
          expect(f.optional).toBe(true);
          continue;
        }
        expect(v).toBeGreaterThanOrEqual(f.min);
        expect(v).toBeLessThanOrEqual(f.max);
      }
      expect(RISK_LEVELS).toContain(row.risk_level);
    }
  });

  it('keeps the four classes reasonably balanced', () => {
    for (const level of RISK_LEVELS) {
      const share = rows.filter((r) => r.risk_level === level).length / rows.length;
      expect(share).toBeGreaterThan(0.2);
      expect(share).toBeLessThan(0.3);
    }
  });

  it('leaves the midterm grade blank for some students, as before midterms', () => {
    const missing = rows.filter((r) => r.midterm_grade === null).length / rows.length;
    expect(missing).toBeGreaterThan(0.05);
    expect(missing).toBeLessThan(0.2);
  });

  it('gives At-Risk students lower attendance and weaker prelims than Excellent students', () => {
    const atRisk = rows.filter((r) => r.risk_level === 'At-Risk');
    const excellent = rows.filter((r) => r.risk_level === 'Excellent');
    expect(mean(atRisk.map((r) => r.attendance_rate))).toBeLessThan(
      mean(excellent.map((r) => r.attendance_rate)) - 10,
    );
    expect(mean(atRisk.map((r) => r.prelim_grade))).toBeGreaterThan(
      mean(excellent.map((r) => r.prelim_grade)) + 1,
    );
  });
});

describe('toCsv', () => {
  it('writes a header and leaves missing values empty', () => {
    const csv = toCsv([{ ...rows[0], midterm_grade: null }]);
    const [header, line] = csv.trim().split('\n');
    expect(header).toBe([...FEATURES.map((f) => f.name), 'risk_level'].join(','));
    expect(line.split(',')[3]).toBe('');
  });
});
