import viewCode from './viewCode';
import laterality from './laterality';
import mammoViewKey from './mammoViewKey';
import { mammoDisplayArea, mammoFlipHorizontal } from './mammoViewportOptions';

export default function registerHangingProtocolAttributes({ servicesManager }) {
  const { hangingProtocolService } = servicesManager.services;
  hangingProtocolService.addCustomAttribute('ViewCode', 'View Code Designator:Value', viewCode);
  hangingProtocolService.addCustomAttribute('Laterality', 'Laterality of object', laterality);
  hangingProtocolService.addCustomAttribute(
    'MammoViewKey',
    'Mammography laterality and view position',
    mammoViewKey
  );
  hangingProtocolService.addCustomAttribute(
    'mammoDisplayArea',
    'Mammography chest-wall display area',
    mammoDisplayArea
  );
  hangingProtocolService.addCustomAttribute(
    'mammoFlipHorizontal',
    'Mammography chest-wall horizontal flip',
    mammoFlipHorizontal
  );
}
