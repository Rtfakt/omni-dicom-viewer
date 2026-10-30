import { selectPatientNewestStudy } from './selectPatientStudy';

function study(
  uid: string,
  patientId: string,
  name: string,
  studyDate = '',
  studyTime = ''
) {
  return {
    StudyInstanceUID: uid,
    PatientID: patientId,
    PatientName: name,
    StudyDate: studyDate,
    StudyTime: studyTime,
    series: [
      {
        instances: [{ PatientID: patientId, PatientName: name }],
      },
    ],
  };
}

function displaySet(
  uid: string,
  studyUid: string,
  patientId: string,
  name: string,
  seriesNumber = 1,
  numImageFrames = 1
) {
  return {
    displaySetInstanceUID: uid,
    StudyInstanceUID: studyUid,
    SeriesNumber: seriesNumber,
    numImageFrames,
    images: [{ PatientID: patientId, PatientName: name }],
  };
}

describe('selectPatientNewestStudy', () => {
  const newest = study('1.2.a', 'A-1', 'Иванова^Анна', '20240301', '090000');
  const older = study('1.2.a.prior', 'A-1', 'Иванова^Анна', '20200101', '080000');
  const otherPatient = study('1.2.b', 'B-2', 'Петрова^Мария', '20240401', '100000');

  const displaySets = [
    displaySet('a-2', '1.2.a', 'A-1', 'Иванова^Анна', 2),
    displaySet('a-1', '1.2.a', 'A-1', 'Иванова^Анна', 1),
    displaySet('a-prior', '1.2.a.prior', 'A-1', 'Иванова^Анна', 1),
    displaySet('b-1', '1.2.b', 'B-2', 'Петрова^Мария', 1),
  ];

  test('opens the newest study of the clicked patient and its first image series', () => {
    const selection = selectPatientNewestStudy({
      studyInstanceUID: '1.2.a.prior',
      studies: [otherPatient, older, newest],
      displaySets,
    });

    expect(selection.studies.map(item => item.StudyInstanceUID)).toEqual(['1.2.a']);
    expect(selection.displaySets.map(item => item.displaySetInstanceUID)).toEqual(['a-1']);
  });

  test('does not include another patient even when their study is newer', () => {
    const selection = selectPatientNewestStudy({
      studyInstanceUID: '1.2.a',
      studies: [otherPatient, newest, older],
      displaySets,
    });

    expect(selection.studies.map(item => item.StudyInstanceUID)).toEqual(['1.2.a']);
    expect(selection.displaySets.map(item => item.displaySetInstanceUID)).toEqual(['a-1']);
  });

  test('uses StudyTime when StudyDate is the same', () => {
    const morning = study('1.2.morning', 'A-1', 'Иванова^Анна', '20240301', '080000');
    const evening = study('1.2.evening', 'A-1', 'Иванова^Анна', '20240301', '180000');

    const selection = selectPatientNewestStudy({
      studyInstanceUID: '1.2.morning',
      studies: [morning, evening],
      displaySets: [
        displaySet('m', '1.2.morning', 'A-1', 'Иванова^Анна'),
        displaySet('e', '1.2.evening', 'A-1', 'Иванова^Анна'),
      ],
    });

    expect(selection.studies.map(item => item.StudyInstanceUID)).toEqual(['1.2.evening']);
  });

  test('places studies without a date after dated ones', () => {
    const dated = study('1.2.dated', 'A-1', 'Иванова^Анна', '20150101');
    const undated = study('1.2.undated', 'A-1', 'Иванова^Анна');

    const selection = selectPatientNewestStudy({
      studyInstanceUID: '1.2.undated',
      studies: [undated, dated],
      displaySets: [
        displaySet('u', '1.2.undated', 'A-1', 'Иванова^Анна'),
        displaySet('d', '1.2.dated', 'A-1', 'Иванова^Анна'),
      ],
    });

    expect(selection.studies.map(item => item.StudyInstanceUID)).toEqual(['1.2.dated']);
  });
});
