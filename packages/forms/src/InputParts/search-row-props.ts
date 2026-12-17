import { isWeb } from 'tamagui';

import { formCommonColors } from '../shared/color-ramps';

/**
 * Props for the `InputParts.Box` of a search row pinned above a list (Combobox,
 * TreeSelect): a divider-only bottom edge and a ring around the whole row, the
 * magnifier included, because search is text entry.
 */
export const searchRowBoxProps = {
  borderWidth: 0,
  borderBottomWidth: 1,
  borderBottomColor: formCommonColors.divider,
  borderRadius: 0,
  // oxlint-disable-next-line sonarjs/no-undefined-assignment -- undefined (not null) clears the inherited elevation when spread over the input frame
  elevation: undefined,
  ...(isWeb ? { className: 'mp-composite-ring' } : undefined),
};
