import { action } from '@repo/storybook';

import { BoldIcon, ItalicIcon } from './icons';
import { ToolbarButton } from './ToolbarButton';

/** The Bold (active) and Italic pair the toolbar stories share. */
export const BoldItalicButtons = () => (
  <>
    <ToolbarButton
      active
      onPress={() => {
        action('onPress')('Bold');
      }}
      aria-label="Bold">
      <BoldIcon>B</BoldIcon>
    </ToolbarButton>
    <ToolbarButton
      onPress={() => {
        action('onPress')('Italic');
      }}
      aria-label="Italic">
      <ItalicIcon>I</ItalicIcon>
    </ToolbarButton>
  </>
);
