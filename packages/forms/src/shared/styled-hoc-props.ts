import type { GetProps, TamaguiComponent } from 'tamagui';

/**
 * Props of a `createStyledHOC(Frame, render)` render function that adds its own
 * props: what v2's `Frame.styleable<Extra>(render)` typed. Annotating the
 * render's props with this lets createStyledHOC infer `Extra`.
 */
export type StyledHOCProps<Frame extends TamaguiComponent, Extra extends object> = Omit<GetProps<Frame>, keyof Extra> &
  Extra;
