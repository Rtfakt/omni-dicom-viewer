jest.mock('@ohif/app', () => ({
  history: {
    push: jest.fn(),
    replace: jest.fn(),
    location: { pathname: '/', search: '' },
  },
}));

jest.mock('./utils/registerNaturalizedDatasetForLocalWadouri', () => ({
  registerNaturalizedDatasetsForLocalWadouri: jest.fn(),
}));

jest.mock('./utils/registerStoredInstanceImageId', () => ({
  registerStoredInstanceImageIds: jest.fn(),
}));

jest.mock('./DicomTagBrowser/DicomTagBrowser', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('./CustomizableContextMenu', () => ({
  ContextMenuController: class ContextMenuController {},
}));

jest.mock('./utils/layerConfigurationUtils', () => ({
  configureViewportForLayerAddition: jest.fn(),
  configureViewportForLayerRemoval: jest.fn(),
  canAddDisplaySetToViewport: jest.fn(),
  DERIVED_OVERLAY_MODALITIES: [],
}));

jest.mock('./utils/promptSaveReport', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('./Panels/requestDisplaySetCreationForStudy', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('./utils/loadLocalDicomFiles', () => ({
  buildLocalViewerPath: jest.fn(),
  filesFromDataTransfer: jest.fn(),
  filesToStudies: jest.fn(),
  pickLocalDicomFiles: jest.fn(),
}));

import commandsModule from './commandsModule';

function createServices() {
  const displaySets = [{ displaySetInstanceUID: 'rcc' }, { displaySetInstanceUID: 'lcc' }];
  const hangingProtocolService = {
    getState: jest.fn(() => ({
      protocolId: '@ohif/hpMammo',
      stageIndex: 0,
      activeStudyUID: '1.2.3',
    })),
    getActiveProtocol: jest.fn(() => ({ protocol: null, stageIndex: 0, activeStudy: null })),
    getStageIndex: jest.fn((_protocolId, { stageId }) => {
      if (stageId === 'ml') {
        return 2;
      }
      if (stageId === 'cc') {
        return 1;
      }
      if (stageId === 'cc-ml') {
        return 0;
      }
      return 0;
    }),
    setActiveStudyUID: jest.fn(() => false),
    run: jest.fn(),
    setProtocol: jest.fn(),
  };

  return {
    hangingProtocolService,
    servicesManager: {
      services: {
        customizationService: {},
        measurementService: {},
        hangingProtocolService,
        uiNotificationService: { show: jest.fn() },
        viewportGridService: {
          getState: () => ({
            activeViewportId: 'default',
            layout: { numRows: 2, numCols: 2 },
            viewports: new Map(),
          }),
        },
        displaySetService: {
          getActiveDisplaySets: () => displaySets,
        },
        multiMonitorService: {},
      },
    },
  };
}

describe('setHangingProtocol mammo stages', () => {
  test('CC, ML and four-view reset still opens the requested stage', () => {
    const { servicesManager, hangingProtocolService } = createServices();
    const { actions } = commandsModule({
      servicesManager,
      commandsManager: { run: jest.fn() },
      extensionManager: {},
    } as any);

    actions.setHangingProtocol({
      protocolId: '@ohif/hpMammo',
      stageId: 'cc',
      reset: true,
    });
    actions.setHangingProtocol({
      protocolId: '@ohif/hpMammo',
      stageId: 'ml',
      reset: true,
    });
    actions.setHangingProtocol({
      protocolId: '@ohif/hpMammo',
      stageId: 'cc-ml',
      reset: true,
    });

    expect(hangingProtocolService.run).toHaveBeenNthCalledWith(
      1,
      {
        displaySets: expect.any(Array),
        activeStudy: undefined,
      },
      '@ohif/hpMammo',
      { stageId: 'cc', stageIndex: 1 }
    );
    expect(hangingProtocolService.run).toHaveBeenNthCalledWith(
      2,
      {
        displaySets: expect.any(Array),
        activeStudy: undefined,
      },
      '@ohif/hpMammo',
      { stageId: 'ml', stageIndex: 2 }
    );
    expect(hangingProtocolService.run).toHaveBeenNthCalledWith(
      3,
      {
        displaySets: expect.any(Array),
        activeStudy: undefined,
      },
      '@ohif/hpMammo',
      { stageId: 'cc-ml', stageIndex: 0 }
    );
    expect(hangingProtocolService.setProtocol).not.toHaveBeenCalled();
  });
});
