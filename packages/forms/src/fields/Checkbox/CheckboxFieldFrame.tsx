import { createStyledHOC, Checkbox as TamaguiCheckbox, style, styled } from 'tamagui';

import { useFieldDescribedBy } from '../../FieldLayout';

/** Hit-target frame. The painted box is CheckboxGlyphBox. */
const CheckboxFieldFrameBase = styled(TamaguiCheckbox, {
  backgroundColor: 'transparent hover:transparent press:transparent focus:transparent focus-visible:transparent',
  borderColor: 'transparent hover:transparent press:transparent focus:transparent focus-visible:transparent',
  borderWidth: 0,
  borderRadius: 0,
  outlineWidth: '0px focus:0px focus-visible:0px',
  // v3 activeStyle is a compiled style piece.
  activeStyle: style({ backgroundColor: 'transparent', borderColor: 'transparent' }),
});

export const CheckboxFieldFrame = createStyledHOC(CheckboxFieldFrameBase, (props, ref) => (
  <CheckboxFieldFrameBase
    aria-describedby={useFieldDescribedBy()}
    {...props}
    ref={ref}
  />
));
