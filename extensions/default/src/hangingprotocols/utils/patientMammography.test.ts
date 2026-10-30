import { selectPatientMammography } from './patientMammography';

function study(uid: string, patientId: string, name: string) {
  return {
    StudyInstanceUID: uid,
    PatientID: patientId,
    PatientName: name,
    series: [
      {
        instances: [{ PatientID: patientId, PatientName: name, Modality: 'MG' }],
      },
    ],
  };
}

function displaySet(
  uid: string,
  studyUid: string,
  patientId: string,
  name: string,
  modality = 'MG'
) {
  return {
    displaySetInstanceUID: uid,
    StudyInstanceUID: studyUid,
    Modality: modality,
    numImageFrames: 1,
    images: [{ PatientID: patientId, PatientName: name, Modality: modality }],
  };
}

describe('selectPatientMammography', () => {
  const patientA = study('1.2.a', 'A-1', 'Иванова^Анна');
  const patientAPrior = study('1.2.a.prior', 'A-1', 'Иванова^Анна');
  const patientB = study('1.2.b', 'B-2', 'Петрова^Мария');

  const displaySets = [
    displaySet('a-rcc', '1.2.a', 'A-1', 'Иванова^Анна'),
    displaySet('a-lcc', '1.2.a', 'A-1', 'Иванова^Анна'),
    displaySet('a-ct', '1.2.a', 'A-1', 'Иванова^Анна', 'CT'),
    displaySet('a-prior', '1.2.a.prior', 'A-1', 'Иванова^Анна'),
    displaySet('b-rcc', '1.2.b', 'B-2', 'Петрова^Мария'),
    displaySet('b-lcc', '1.2.b', 'B-2', 'Петрова^Мария'),
  ];

  test('opens only the clicked patient mammography and keeps that study first', () => {
    const selection = selectPatientMammography({
      studyInstanceUID: '1.2.a',
      studies: [patientB, patientAPrior, patientA],
      displaySets,
    });

    expect(selection.studies.map(item => item.StudyInstanceUID)).toEqual(['1.2.a', '1.2.a.prior']);
    expect(selection.displaySets.map(item => item.displaySetInstanceUID)).toEqual([
      'a-rcc',
      'a-lcc',
      'a-prior',
    ]);
  });

  test('does not include another patient when their study is listed first', () => {
    const selection = selectPatientMammography({
      studyInstanceUID: '1.2.b',
      studies: [patientA, patientB],
      displaySets,
    });

    expect(selection.studies.map(item => item.StudyInstanceUID)).toEqual(['1.2.b']);
    expect(selection.displaySets.map(item => item.displaySetInstanceUID)).toEqual([
      'b-rcc',
      'b-lcc',
    ]);
  });

  test('same name with a different patient id stays a different patient', () => {
    const sameName = study('1.2.c', 'C-3', 'Иванова^Анна');
    const selection = selectPatientMammography({
      studyInstanceUID: '1.2.a',
      studies: [patientA, sameName],
      displaySets: [
        displaySet('a-rcc', '1.2.a', 'A-1', 'Иванова^Анна'),
        displaySet('c-rcc', '1.2.c', 'C-3', 'Иванова^Анна'),
      ],
    });

    expect(selection.displaySets.map(item => item.displaySetInstanceUID)).toEqual(['a-rcc']);
  });

  test('groups studies that have no patient id by name', () => {
    const unnamed = study('1.2.d', '', 'Сидорова^Ольга');
    const unnamedPrior = study('1.2.d.prior', '', 'Сидорова^Ольга');
    const other = study('1.2.e', '', 'Козлова^Ева');

    const selection = selectPatientMammography({
      studyInstanceUID: '1.2.d',
      studies: [other, unnamedPrior, unnamed],
      displaySets: [
        displaySet('d-rcc', '1.2.d', '', 'Сидорова^Ольга'),
        displaySet('d-prior', '1.2.d.prior', '', 'Сидорова^Ольга'),
        displaySet('e-rcc', '1.2.e', '', 'Козлова^Ева'),
      ],
    });

    expect(selection.studies.map(item => item.StudyInstanceUID)).toEqual(['1.2.d', '1.2.d.prior']);
  });

  test('uses the study patient when the image itself has no patient tags', () => {
    const selection = selectPatientMammography({
      studyInstanceUID: '1.2.a',
      studies: [patientA, patientB],
      displaySets: [
        {
          displaySetInstanceUID: 'a-bare',
          StudyInstanceUID: '1.2.a',
          Modality: 'MG',
          numImageFrames: 1,
          images: [{ Modality: 'MG' }],
        },
        displaySet('b-rcc', '1.2.b', 'B-2', 'Петрова^Мария'),
      ],
    });

    expect(selection.displaySets.map(item => item.displaySetInstanceUID)).toEqual(['a-bare']);
  });

  test('drops an image tagged as another patient even inside the clicked study', () => {
    const selection = selectPatientMammography({
      studyInstanceUID: '1.2.a',
      studies: [patientA],
      displaySets: [
        displaySet('a-rcc', '1.2.a', 'A-1', 'Иванова^Анна'),
        displaySet('intruder', '1.2.a', 'B-2', 'Петрова^Мария'),
      ],
    });

    expect(selection.displaySets.map(item => item.displaySetInstanceUID)).toEqual(['a-rcc']);
  });

  test('returns nothing when the patient has no mammography', () => {
    const selection = selectPatientMammography({
      studyInstanceUID: '1.2.a',
      studies: [patientA],
      displaySets: [displaySet('a-ct', '1.2.a', 'A-1', 'Иванова^Анна', 'CT')],
    });

    expect(selection.studies).toEqual([]);
    expect(selection.displaySets).toEqual([]);
  });
});
