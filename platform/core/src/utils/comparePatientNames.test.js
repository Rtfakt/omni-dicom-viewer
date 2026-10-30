import { comparePatientNames, compareStudiesByPatientName } from './comparePatientNames';

describe('comparePatientNames', () => {
  it('sorts Russian surnames alphabetically, with Ё next to Е', () => {
    const names = ['ЯКОВЛЕВА', 'АБРАМОВА', 'МЕЛИХОВА', 'ЁЛКИНА', 'ИВАНОВА', 'Васильева'];

    expect([...names].sort(comparePatientNames)).toEqual([
      'АБРАМОВА',
      'Васильева',
      'ЁЛКИНА',
      'ИВАНОВА',
      'МЕЛИХОВА',
      'ЯКОВЛЕВА',
    ]);
  });

  it('ignores case and puts blank names last', () => {
    expect(comparePatientNames('мелихова', 'МЕЛИХОВА')).toBe(0);
    expect(comparePatientNames('', 'АБРАМОВА')).toBeGreaterThan(0);
    expect(comparePatientNames('АБРАМОВА', '')).toBeLessThan(0);
  });
});

describe('compareStudiesByPatientName', () => {
  it('orders studies by name and keeps the newer study first for one patient', () => {
    const studies = [
      { patientName: 'МЕЛИХОВА, ТАМАРА', date: 'Jan-01-2020' },
      { patientName: 'АБРАМОВА, АННА', date: 'Jan-01-2019' },
      { patientName: 'МЕЛИХОВА, ТАМАРА', date: 'Mar-01-2024' },
    ];

    expect([...studies].sort(compareStudiesByPatientName).map(study => study.date)).toEqual([
      'Jan-01-2019',
      'Mar-01-2024',
      'Jan-01-2020',
    ]);
  });
});
