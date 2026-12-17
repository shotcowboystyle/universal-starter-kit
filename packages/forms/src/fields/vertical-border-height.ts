/** Combined height of the top and bottom borders; a blank computed width counts as 0. */
export const verticalBorderHeight = (style: { borderTopWidth: string; borderBottomWidth: string }): number => {
  // oxlint-disable-next-line unicorn/prefer-number-coercion -- computed lengths carry a `px` suffix, which Number() rejects as NaN
  const top = Number.parseFloat(style.borderTopWidth) || 0;
  // oxlint-disable-next-line unicorn/prefer-number-coercion -- same px-suffix parse as the top border
  const bottom = Number.parseFloat(style.borderBottomWidth) || 0;
  return top + bottom;
};
