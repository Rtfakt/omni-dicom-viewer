import { Enums, Types } from '@cornerstonejs/core';
import { LegacyViewportBackend } from './LegacyViewportBackend';

/**
 * Regression tests for the legacy position presentation.
 *
 * Rotation and flips are view-level state that the user sets with the rotate/flip
 * toolbar buttons. They used to be dropped from the captured presentation, so any
 * path that closed and re-mounted a stack (leaving and reopening the image, dragging
 * another series in, a layout change) recreated it from the hanging protocol defaults
 * — i.e. the image came back upside down / rotated back.
 */

const VIEWPORT_ID = 'viewport-1';

function makeStackViewport(overrides: Record<string, jest.Mock | unknown> = {}) {
  return {
    id: VIEWPORT_ID,
    getViewReference: jest.fn().mockReturnValue({ FrameOfReferenceUID: 'for-1', sliceIndex: 0 }),
    getViewPresentation: jest.fn().mockReturnValue({
      rotation: 90,
      pan: [0.1, 0.2],
      zoom: 1.5,
      flipHorizontal: true,
      flipVertical: true,
    }),
    setStack: jest.fn().mockResolvedValue(undefined),
    setProperties: jest.fn(),
    setDisplayArea: jest.fn(),
    setViewPresentation: jest.fn(),
    getCamera: jest.fn().mockReturnValue({ flipHorizontal: false, flipVertical: false }),
    setCamera: jest.fn(),
    render: jest.fn(),
    ...overrides,
  };
}

function makeViewportInfo(viewportType: Enums.ViewportType = Enums.ViewportType.STACK) {
  return { getViewportType: jest.fn().mockReturnValue(viewportType) };
}

function makeService() {
  return {
    setPresentations: jest.fn(),
    _addOverlayRepresentations: jest.fn().mockResolvedValue(undefined),
    _setStackViewport: jest.fn(),
    _setVolumeViewport: jest.fn(),
    _setEcgViewport: jest.fn(),
    _setOtherViewport: jest.fn(),
    _trackViewportDisplaySets: jest.fn(),
  };
}

describe('LegacyViewportBackend', () => {
  describe('getPositionPresentation', () => {
    it('captures rotation and both flips, so a re-mount keeps them', () => {
      const backend = new LegacyViewportBackend(makeService() as never);
      const viewport = makeStackViewport();

      const presentation = backend.getPositionPresentation(
        viewport as unknown as Types.IViewport,
        makeViewportInfo() as never,
        VIEWPORT_ID
      );

      // The selector must ask for the orientation state explicitly — the cornerstone
      // default only applies when the argument is omitted entirely.
      expect(viewport.getViewPresentation).toHaveBeenCalledWith(
        expect.objectContaining({
          rotation: true,
          flipHorizontal: true,
          flipVertical: true,
          pan: true,
          zoom: true,
        })
      );

      expect(presentation.viewPresentation).toEqual(
        expect.objectContaining({
          rotation: 90,
          flipHorizontal: true,
          flipVertical: true,
        })
      );
    });

    it('still excludes displayArea from the position presentation', () => {
      const backend = new LegacyViewportBackend(makeService() as never);
      const viewport = makeStackViewport();

      backend.getPositionPresentation(
        viewport as unknown as Types.IViewport,
        makeViewportInfo() as never,
        VIEWPORT_ID
      );

      const selector = viewport.getViewPresentation.mock.calls[0][0];
      expect(selector.displayArea).not.toBe(true);
    });
  });

  describe('mountStack', () => {
    it('restores the persisted presentation after the hanging protocol view options', async () => {
      const service = makeService();
      const backend = new LegacyViewportBackend(service as never);
      const viewport = makeStackViewport();
      const presentations = {
        positionPresentation: {
          viewportType: Enums.ViewportType.STACK,
          viewReference: { FrameOfReferenceUID: 'for-1', sliceIndex: 0 },
          viewPresentation: { rotation: 90, flipHorizontal: true, flipVertical: true },
          viewportId: VIEWPORT_ID,
        },
      };

      await backend.mountStack(viewport as unknown as Types.IStackViewport, {
        displaySetInstanceUIDs: ['ds-1'],
        imageIds: ['image-1'],
        initialImageIndex: 0,
        properties: {},
        rotation: 0,
        flipHorizontal: true,
        presentations,
        viewportInfo: makeViewportInfo() as never,
      });

      // A hanging-protocol flip must be applied before the stored presentation is
      // restored, otherwise a `flipHorizontal: true` option would win over the user
      // having flipped it back off — and, symmetrically, the restore would be applied
      // and then overwritten by the option.
      const flipOrder = viewport.setCamera.mock.invocationCallOrder[0];
      const presentationOrder = service.setPresentations.mock.invocationCallOrder[0];
      expect(flipOrder).toBeLessThan(presentationOrder);
    });

    it('applies the stacked presentation after the display area as well', async () => {
      const service = makeService();
      const backend = new LegacyViewportBackend(service as never);
      const viewport = makeStackViewport();

      await backend.mountStack(viewport as unknown as Types.IStackViewport, {
        displaySetInstanceUIDs: ['ds-1'],
        imageIds: ['image-1'],
        initialImageIndex: 0,
        properties: {},
        displayArea: { storeAsInitialCamera: true, imageArea: [1, 1] },
        presentations: { positionPresentation: undefined },
        viewportInfo: makeViewportInfo() as never,
      });

      expect(viewport.setDisplayArea).toHaveBeenCalled();
      expect(viewport.setDisplayArea.mock.invocationCallOrder[0]).toBeLessThan(
        service.setPresentations.mock.invocationCallOrder[0]
      );
    });
  });

  describe('setPositionPresentation', () => {
    const positionPresentation = (viewPresentation: Record<string, unknown>) => ({
      positionPresentation: {
        viewportType: Enums.ViewportType.STACK,
        viewReference: undefined,
        viewPresentation,
        viewportId: VIEWPORT_ID,
      },
    });

    it('turns a flip ON when the stored state says flipped', () => {
      const backend = new LegacyViewportBackend(makeService() as never);
      const viewport = makeStackViewport({
        getCamera: jest.fn().mockReturnValue({ flipHorizontal: false, flipVertical: false }),
      });

      backend.setPositionPresentation(
        viewport as unknown as Types.IViewport,
        positionPresentation({ flipHorizontal: true, flipVertical: true }).positionPresentation
      );

      expect(viewport.setCamera).toHaveBeenCalledWith({
        flipHorizontal: true,
        flipVertical: true,
      });
    });

    it('turns a flip OFF when the stored state says unflipped', () => {
      // Cornerstone's own setViewPresentation can only ever flip ON (its flip()
      // toggles), so restoring `false` over an HP-flipped viewport needs the
      // explicit setCamera path — otherwise the image stays mirrored forever.
      const backend = new LegacyViewportBackend(makeService() as never);
      const viewport = makeStackViewport({
        getCamera: jest.fn().mockReturnValue({ flipHorizontal: true, flipVertical: true }),
      });

      backend.setPositionPresentation(
        viewport as unknown as Types.IViewport,
        positionPresentation({ flipHorizontal: false, flipVertical: false }).positionPresentation
      );

      expect(viewport.setCamera).toHaveBeenCalledWith({
        flipHorizontal: false,
        flipVertical: false,
      });
    });

    it('does not touch flips that already match', () => {
      const backend = new LegacyViewportBackend(makeService() as never);
      const viewport = makeStackViewport({
        getCamera: jest.fn().mockReturnValue({ flipHorizontal: true, flipVertical: false }),
      });

      backend.setPositionPresentation(
        viewport as unknown as Types.IViewport,
        positionPresentation({ flipHorizontal: true, flipVertical: false }).positionPresentation
      );

      expect(viewport.setCamera).not.toHaveBeenCalled();
    });

    it('keeps flips out of the values handed to setViewPresentation', () => {
      // setViewPresentation must not see the flip keys at all: its one-way handling
      // would otherwise re-toggle a flip we just corrected with setCamera.
      const backend = new LegacyViewportBackend(makeService() as never);
      const viewport = makeStackViewport({
        getCamera: jest.fn().mockReturnValue({ flipHorizontal: false, flipVertical: false }),
      });

      backend.setPositionPresentation(
        viewport as unknown as Types.IViewport,
        positionPresentation({ rotation: 90, zoom: 2, flipHorizontal: true }).positionPresentation
      );

      const passed = viewport.setViewPresentation.mock.calls[0][0];
      expect(passed).toEqual({ rotation: 90, zoom: 2 });
      expect(passed).not.toHaveProperty('flipHorizontal');
    });
  });
});
